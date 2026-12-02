// 作业三 · 与课程大模型代理通信（index.html 与 eval.html 共用）
// 请求 → LAB/api/hw3/chat，服务器用老师的 key 调 DeepSeek 并记日志（项目码 / 版本 / 对话编号 / 提示词版本）。
// 这里做三件事：带上人设+检索到的知识卡、把错误翻译成人话、让用户能中途停止。

function newSession() {
  return 's' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
}

// 把服务端/网络的错误转成「用户能据此行动」的提示（人因原则：别只报错，要给出下一步）
function explainError(msg, status) {
  const m = String(msg || '');
  if (m.indexOf('项目码') >= 0) return m + '　→ 打开 config.js，把 PROJECT 改成你自己的 6 位项目码。';
  if (m.indexOf('额度') >= 0) return m + '　→ 每个项目每天 200 次，北京时间 0 点清零；今天可以先少跑几题。';
  if (m.indexOf('频繁') >= 0 || m.indexOf('分钟') >= 0) return m + '　→ 等一分钟再发；测试台跑全部题时会自动放慢。';
  if (m.indexOf('超时') >= 0) return m + '　→ 点「重试」；如果反复超时，把 config.js 里的 MAX_TOKENS 调小。';
  if (m.indexOf('提示词') >= 0 || m.indexOf('太长') >= 0) return m + '　→ 系统提示词超过 40000 字，精简 agent.js 里的知识卡。';
  if (m.indexOf('连不上') >= 0) return m + '　→ 检查网络，或确认 config.js 里 LAB 地址没写错。';
  return m || ('请求失败（HTTP ' + status + '）');
}

// messages: [{role:'user'|'assistant', content:'...'}]，最后一条是用户的提问
async function askAgent(messages, opt) {
  const o = opt || {};
  const C = window.CONFIG;
  const keep = messages.slice(-(C.KEEP_TURNS * 2 + 1));
  const lastUser = (keep.filter((m) => m.role === 'user').pop() || {}).content || '';

  // 超时保护：默认 60 秒。用户点「停止」时会 abort，走同一个 catch。
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort('timeout'), o.timeout || 60000);
  if (o.signal) o.signal.addEventListener('abort', () => ctrl.abort('user'));

  let res;
  try {
    res = await fetch(C.LAB + '/api/hw3/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        project: C.PROJECT,
        system: window.buildSystem(lastUser),   // 人设 + 命中的知识卡 + 深挖技能
        messages: keep,
        session: o.session || '',
        version: o.version || C.VERSION,
        temperature: C.TEMPERATURE,
        max_tokens: C.MAX_TOKENS
      }),
      signal: ctrl.signal
    });
  } catch (e) {
    clearTimeout(timer);
    if (ctrl.signal.reason === 'user') throw new Error('已停止这次回答。');
    if (ctrl.signal.reason === 'timeout') throw new Error('等太久了（超过 60 秒），已自动停止。　→ 点「重试」再来一次。');
    throw new Error('连不上服务器：请检查网络（' + e.message + '）');
  }
  clearTimeout(timer);

  let r;
  try { r = await res.json(); } catch (e) {
    throw new Error('服务器返回格式错误（HTTP ' + res.status + '）。　→ 稍后重试。');
  }
  if (!r.ok) throw new Error(explainError(r.msg, res.status));
  return r; // { ok, reply, log_id, latency_ms, usage, quota:{calls_left, tokens_left} }
}

// 给一条回答打标签（测试台用；标签会同步到课程服务器，老师能核对每题原始回答）
async function labelLog(logId, label, note) {
  const C = window.CONFIG;
  const res = await fetch(C.LAB + '/api/hw3/label', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ project: C.PROJECT, log_id: logId, label: label, note: note || '' })
  });
  return res.json();
}

// 安全渲染：先转义，再处理 **粗体**、`代码`、换行。模型输出里的 HTML 一律当文本。
function escHtml(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function renderReply(text) {
  return escHtml(text)
    .replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\n/g, '<br>');
}

window.askAgent = askAgent;
window.labelLog = labelLog;
window.renderReply = renderReply;
window.escHtml = escHtml;
window.newSession = newSession;
