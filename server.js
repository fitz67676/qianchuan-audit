const express = require('express');
const fs = require('fs');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;

// 优先从环境变量读取，方便云端部署
const configFile = JSON.parse(fs.readFileSync(path.join(__dirname, 'config.json'), 'utf8'));
const config = {
  deepseekApiKey: process.env.DEEPSEEK_API_KEY || configFile.deepseekApiKey,
  deepseekUrl: process.env.DEEPSEEK_URL || configFile.deepseekUrl,
  model: process.env.DEEPSEEK_MODEL || configFile.model,
  rules: configFile.rules,
  cosmeticsRules: configFile.cosmeticsRules || '',
  foodRules: configFile.foodRules || '',
  clothingRules: configFile.clothingRules || '',
  cases: configFile.cases
};

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// 防止未捕获异常导致进程退出
process.on('uncaughtException', err => console.error('未捕获异常:', err.message));
process.on('unhandledRejection', reason => console.error('未捕获Promise拒绝:', reason?.message || reason));

// 拼接审核 Prompt
function buildPrompt(industry, script) {
  const indRules = {
    '美妆': config.cosmeticsRules || '',
    '食品': config.foodRules || '',
    '服饰': config.clothingRules || '',
    '其他': ''
  };
  const specificRules = indRules[industry] || '';

  const nl = '\n';
  const casesText = config.cases.map((c, i) =>
    (i + 1) + '. 【' + c.title + '】脚本：' + c.script + '，违规点：' + c.violations.join('、') + '，结果：' + c.result
  ).join(nl);

  const systemPrompt = (
    '你是一名专业且严格的广告审核专家。你熟悉以下《通用广告合规条款》、行业特定审核细则和《过往拒审案例》，请基于这些规则对用户提交的广告脚本进行合规审核。\n\n' +
    '## 通用广告合规条款\n' + config.rules + '\n\n' +
    '## 行业特定审核细则（' + industry + '行业）\n' + specificRules + '\n\n' +
    '## 过往拒审案例\n' + casesText + '\n\n' +
    '## 审核要求\n' +
    '1. 请严格根据上述通用规则、行业细则和案例精神进行审核\n' +
    '2. 对脚本中每一处可能的违规点进行标注\n' +
    '3. 给出总体风险等级：高 / 中 / 低 / 无\n' +
    '4. 如果脚本完全合规，overall_risk 返回"无"，risks 返回空数组\n\n' +
    '## 输出格式\n' +
    '你必须输出严格的 JSON 格式，不要包含其他文字或 markdown 包裹，格式如下：\n' +
    '{\n' +
    '  "overall_risk": "高|中|低|无",\n' +
    '  "risks": [\n' +
    '    {\n' +
    '      "excerpt": "原文中违规部分的摘录",\n' +
    '      "risk_type": "违规类型（如绝对化用语、虚假宣传、医疗功效宣传等）",\n' +
    '      "reason": "具体违规原因及违反的规则编号",\n' +
    '      "suggestion": "修改建议"\n' +
    '    }\n' +
    '  ]\n' +
    '}'
  );

  const userMessage = '请审核以下' + industry + '行业的广告脚本：\n\n' + script;

  return { systemPrompt, userMessage };
}

// 调用 DeepSeek API
async function callDeepSeek(systemPrompt, userMessage) {
  if (!config.deepseekApiKey || config.deepseekApiKey === '你的key') {
    throw new Error('请先在 config.json 中配置 deepseekApiKey');
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 30000);

  try {
    const headers = {
      'Content-Type': 'application/json',
      'Authorization': 'Bearer ' + config.deepseekApiKey
    };
    const body = {
      model: config.model,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userMessage }
      ],
      response_format: { type: 'json_object' },
      temperature: 0.1,
      max_tokens: 4096
    };

    const res = await fetch(config.deepseekUrl, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal: controller.signal
    });

    if (!res.ok) {
      throw new Error('API 返回状态码 ' + res.status);
    }

    const data = await res.json();
    const content = data.choices?.[0]?.message?.content;
    if (!content) {
      throw new Error('API 返回内容为空');
    }
    try { return JSON.parse(content); } catch (e) {
      throw new Error('AI 返回格式异常，请重试');
    }
  } catch (err) {
    if (err.name === 'AbortError') {
      throw new Error('API 请求超时');
    }
    throw err;
  } finally {
    clearTimeout(timeout);
  }
}

// 预审接口
app.post('/audit', async (req, res) => {
  const { industry, script } = req.body;

  if (!script || !script.trim()) {
    return res.json({ success: false, error: '请输入脚本内容' });
  }

  try {
    const { systemPrompt, userMessage } = buildPrompt(industry || '其他', script);
    const result = await callDeepSeek(systemPrompt, userMessage);
    res.json({ success: true, data: result });
  } catch (err) {
    console.error('审核出错:', err.message);
    const msg = err.message.includes('配置') ? '请先在 config.json 中配置 DeepSeek API Key' :
                err.message.includes('超时') ? 'AI 请求超时，请稍后重试' :
                err.message.includes('状态码') ? 'AI 服务异常，请检查 API Key 或稍后重试' :
                '审核暂不可用，请稍后重试';
    res.json({ success: false, error: msg });
  }
});

app.listen(PORT, '0.0.0.0', () => {
  const os = require('os');
  const ifaces = os.networkInterfaces();
  let addr = 'localhost';
  Object.keys(ifaces).some(name =>
    ifaces[name].some(iface => {
      if (iface.family === 'IPv4' && !iface.internal) {
        addr = iface.address;
        return true;
      }
    })
  );
  console.log('千川脚本预审助手已启动：');
  console.log('  本机: http://localhost:' + PORT);
  console.log('  局域网: http://' + addr + ':' + PORT);
});
