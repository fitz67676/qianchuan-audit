// 字数统计
document.getElementById('script').addEventListener('input', function () {
  document.getElementById('char-count').textContent = this.value.length;
});

// 预审
async function startAudit() {
  const industry = document.getElementById('industry').value;
  const script = document.getElementById('script').value.trim();
  const btn = document.getElementById('submit-btn');

  if (!script) {
    showError('请输入脚本内容');
    return;
  }

  btn.disabled = true;
  btn.textContent = '审核中...';

  document.getElementById('input-section').style.display = 'none';
  document.getElementById('result-section').style.display = 'none';
  document.getElementById('loading').style.display = 'block';
  hideError();

  try {
    const res = await fetch('/audit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ industry, script })
    });
    const json = await res.json();

    if (!json.success) {
      showError(json.error || '审核暂不可用，请稍后重试');
      document.getElementById('input-section').style.display = 'block';
    } else {
      renderResult(json.data);
    }
  } catch (err) {
    showError('审核暂不可用，请稍后重试');
    document.getElementById('input-section').style.display = 'block';
  }

  document.getElementById('loading').style.display = 'none';
  btn.disabled = false;
  btn.textContent = '开始预审';
}

// 渲染审核结果
function renderResult(data) {
  const section = document.getElementById('result-section');
  const badge = document.getElementById('risk-badge');
  const body = document.getElementById('result-body');

  section.style.display = 'block';

  const riskMap = {
    '高': { label: '高风险', cls: 'high' },
    '中': { label: '中风险', cls: 'medium' },
    '低': { label: '低风险', cls: 'low' },
    '无': { label: '无风险', cls: 'none' }
  };

  const level = riskMap[data.overall_risk] || riskMap['无'];
  badge.textContent = level.label;
  badge.className = 'risk-badge ' + level.cls;

  if (!data.risks || data.risks.length === 0) {
    body.innerHTML = `
      <div class="no-risk">
        <div class="no-risk-icon">
          <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/>
            <polyline points="22 4 12 14.01 9 11.01"/>
          </svg>
        </div>
        <p>未发现明显违规点</p>
      </div>
    `;
    return;
  }

  body.innerHTML = data.risks.map(item => `
    <div class="risk-card">
      <div class="risk-type">${escapeHtml(item.risk_type)}</div>
      <div class="risk-item">
        <div class="risk-item-label">原文摘录</div>
        <div class="risk-item-content excerpt">${escapeHtml(item.excerpt)}</div>
      </div>
      <div class="risk-item">
        <div class="risk-item-label">违规原因</div>
        <div class="risk-item-content">${escapeHtml(item.reason)}</div>
      </div>
      <div class="risk-item">
        <div class="risk-item-label">修改建议</div>
        <div class="risk-item-content suggestion">${escapeHtml(item.suggestion)}</div>
      </div>
    </div>
  `).join('');
}

// 重置页面
function resetPage() {
  document.getElementById('result-section').style.display = 'none';
  document.getElementById('input-section').style.display = 'block';
  document.getElementById('script').value = '';
  document.getElementById('char-count').textContent = '0';
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

// 显示错误
function showError(msg) {
  const toast = document.getElementById('error-toast');
  toast.textContent = msg;
  toast.style.display = 'block';
  setTimeout(() => { toast.style.display = 'none'; }, 4000);
}

function hideError() {
  document.getElementById('error-toast').style.display = 'none';
}

function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}
