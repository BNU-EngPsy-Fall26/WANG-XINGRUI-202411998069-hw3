// 作业三 · 界面逻辑
// 设计取舍（对应 README 第 3 节的人因原则）：
//  1 系统状态可见：等待分成「检索知识卡 → 组织回答」两段，带计时和可停止
//  2 出错可恢复：错误按原因翻译，给下一步动作，附「重试」
//  3 识别优于回忆：左侧周次格与知识卡目录可直接点，示例问题降低开局成本
//  4 用户控制：可停止、可重试、可新对话；输入不丢
//  5 错误预防：输入里出现学号/手机号/邮箱时先拦下，需二次确认
//  6 出处可核：回答末尾【出处】渲染成可点标签，直达课程概念页
//  7 减少记忆负担：回答固定四段（结论/解释/例子/出处），不用记住格式

(function () {
  const $ = (s) => document.querySelector(s);
  const C = window.CONFIG;
  const logEl = $('#log'), inner = $('#logInner'), q = $('#q'), sendBtn = $('#sendBtn');
  const PKEY = 'engpsy_agent_progress_v1';

  // ───────── 本机进度（加分项：学习进度记忆）─────────
  const state = (() => {
    try { return Object.assign({ asked: {}, feedback: {}, last: '' }, JSON.parse(localStorage.getItem(PKEY) || '{}')); }
    catch (e) { return { asked: {}, feedback: {}, last: '' }; }
  })();
  const save = () => { try { localStorage.setItem(PKEY, JSON.stringify(state)); } catch (e) {} };

  let messages = [];       // 多轮上下文
  let session = window.newSession();
  let busy = false;
  let ctrl = null;

  // ───────── 左栏渲染 ─────────
  // W03 与 W04 在课程里本就是同一章（信号检测论），合并成一格，避免出现永远点不亮的空格子
  const WEEKLIST = [
    { k: 'W01', l: '01' }, { k: 'W02', l: '02' }, { k: 'W03', l: '03–04' }, { k: 'W05', l: '05' }, { k: 'W06', l: '06' },
    { k: 'W07', l: '07' }, { k: 'W08', l: '08' }, { k: 'W09', l: '09' }, { k: 'W10', l: '10' }
  ];
  function renderWeeks() {
    const box = $('#weeks');
    box.innerHTML = WEEKLIST.map((w) => {
      const n = state.asked[w.k] || 0;
      return '<button class="week" data-wk="' + w.k + '" data-asked="' + (n ? 1 : 0) + '" title="' + w.k + '：问过 ' + n + ' 次">'
        + '<b>' + w.l + '</b><span class="n">' + (n > 9 ? '9+' : n) + '</span></button>';
    }).join('');
    const left = WEEKLIST.filter((w) => !state.asked[w.k]);
    $('#progressHint').textContent = left.length
      ? '还没问过：' + left.map((w) => w.l).join(' ') + '（点格子直接问）'
      : '9 个板块都问过了，接着用下面的知识卡逐个复查。';
    box.querySelectorAll('.week').forEach((b) => {
      b.onclick = () => {
        const wk = b.dataset.wk;
        const card = window.CARDS.find((c) => c.wk.indexOf(wk) === 0) || window.CARDS[0];
        ask('用三句话讲清楚「' + card.title + '」这张知识卡的核心，再给一个界面设计上的例子。');
      };
    });
  }

  function renderCards() {
    $('#cards').innerHTML = window.CARDS.map((c) => {
      const n = state.asked[c.wk.replace('–W04', '')] || 0;
      return '<button class="card-link" data-wk="' + c.wk + '">'
        + (n ? '<span class="dot" title="问过 ' + n + ' 次">●</span>' : '')
        + '<span class="wk">' + c.wk + '</span><span class="t">' + c.title + '</span></button>';
    }).join('');
    $('#cards').querySelectorAll('.card-link').forEach((b) => {
      b.onclick = () => {
        const c = window.CARDS.find((x) => x.wk === b.dataset.wk);
        ask('「' + c.title + '」这一周最容易记混的是什么？请按结论、解释、例子讲，最后给出处。');
      };
    });
  }

  // ───────── 消息渲染 ─────────
  function add(myClass, html, metaHtml) {
    const d = document.createElement('div');
    d.className = 'msg ' + myClass;
    const who = myClass === 'user' ? '我' : '因';
    d.innerHTML = '<div class="avatar" aria-hidden="true">' + who + '</div>'
      + '<div class="bubble">' + html + (metaHtml || '') + '</div>';
    inner.appendChild(d);
    logEl.scrollTop = logEl.scrollHeight;
    return d.querySelector('.bubble');
  }

  // 把模型输出拆成正文 + 出处，并把出处渲染成可点标签（可直接核对到概念页）
  function splitCite(text) {
    const m = String(text).match(/【出处】([\s\S]*)$/);
    if (!m) return { body: text, cite: '' };
    return { body: text.slice(0, m.index), cite: m[1].trim() };
  }

  function citeHtml(cite) {
    if (!cite) return '';
    if (cite.indexOf('未覆盖') >= 0 || cite.indexOf('不确定') >= 0) {
      return '<div class="cite-box"><span class="k">出处</span><span class="cite-warn">' + window.escHtml(cite) + '</span></div>';
    }
    const parts = cite.split('·').map((s) => s.trim()).filter(Boolean);
    const chips = parts.map((p) => {
      const wm = p.match(/W(\d{2})/);
      const wk = wm ? 'W' + wm[1] : '';
      const url = wk ? (window.CITE_PAGES[wk] || (C.CONCEPT_BASE || '')) : '';
      if (!url) return '<span class="cite-chip">' + window.escHtml(p) + '</span>';
      return '<a class="cite-chip" href="' + url + '" target="_blank" rel="noopener" title="到课程概念页核对">'
        + window.escHtml(p) + ' ↗</a>';
    }).join('');
    return '<div class="cite-box"><span class="k">出处</span>' + chips + '</div>';
  }

  // 把 **结论** **解释** **例子** 变成小标签，其余粗体保留
  function renderBody(body) {
    let h = window.renderReply(body);
    h = h.replace(/\*\*(结论|解释|例子|定义|要点)\*\*/g, '<span class="sec-label">$1</span>');
    h = h.replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>');
    return h;
  }

  function weekFromCite(cite, question) {
    const m = String(cite).match(/W(\d{2})/);
    if (m) return 'W' + m[1];
    const hit = window.pickCards(question || '');
    return hit && hit.length ? hit[0].wk.replace('–W04', '') : '';
  }

  function metaBar(r, qText) {
    const fb = state.feedback[r.log_id] || '';
    return '<div class="meta">'
      + '<span>' + (r.latency_ms / 1000).toFixed(1) + ' 秒</span>'
      + '<span>今天还可问 ' + (r.quota ? r.quota.calls_left : '?') + ' 次</span>'
      + '<span style="margin-left:auto">'
      + '<button data-fb="up" class="' + (fb === 'up' ? 'on' : '') + '" title="这条有帮助">👍</button> '
      + '<button data-fb="down" class="' + (fb === 'down' ? 'on' : '') + '" title="这条没帮上">👎</button>'
      + '</span></div>';
  }

  function bindFeedback(bubble, logId, week) {
    bubble.querySelectorAll('[data-fb]').forEach((b) => {
      b.onclick = () => {
        state.feedback[logId] = b.dataset.fb; save();
        bubble.querySelectorAll('[data-fb]').forEach((x) => x.classList.remove('on'));
        b.classList.add('on');
        if (week) { state.asked[week] = (state.asked[week] || 0) + 0; save(); }
      };
    });
  }

  // ───────── 等待状态：分阶段，让「在等什么」可见 ─────────
  function waiting(bubble, qText) {
    let t = 0, stage = 0;
    const t0 = Date.now();
    const paint = () => {
      const s = ((Date.now() - t0) / 1000).toFixed(1);
      bubble.innerHTML = '<div class="typing"><span class="dots"><i></i><i></i><i></i></span>'
        + '<span>' + (stage === 0 ? '正在检索相关知识卡…' : '正在组织回答…') + '</span>'
        + '<span style="margin-left:auto;color:#b0b8c6">' + s + ' 秒</span></div>'
        + '<div class="progress-line"><i></i></div>'
        + '<div class="meta"><button class="stopbtn" id="stopBtn">停止这次回答</button></div>';
      const sb = bubble.querySelector('#stopBtn');
      if (sb) sb.onclick = () => { if (ctrl) ctrl.abort(); };
    };
    paint();
    t = setInterval(paint, 250);
    const s = setTimeout(() => { stage = 1; }, 900);
    return () => { clearInterval(t); clearTimeout(s); };
  }

  // ───────── 发送 ─────────
  async function ask(text) {
    text = String(text || '').trim();
    if (!text || busy) return;
    if (text.length > 8000) { alert('单条消息最多 8000 字。'); return; }

    messages.push({ role: 'user', content: text });
    if (inner.querySelector('.welcome')) inner.innerHTML = '';   // 第一条提问后收起欢迎页，别一直占着视野
    add('user', window.renderReply(text));
    q.value = ''; autoSize();
    setBusy(true);

    const bubble = add('bot', '');
    const stopPaint = waiting(bubble, text);
    ctrl = new AbortController();

    try {
      const r = await window.askAgent(messages, { session: session, signal: ctrl.signal });
      stopPaint();
      messages.push({ role: 'assistant', content: r.reply });

      const { body, cite } = splitCite(r.reply);
      bubble.innerHTML = renderBody(body) + citeHtml(cite) + metaBar(r, text);
      const wk = weekFromCite(cite, text);
      if (wk) { state.asked[wk] = (state.asked[wk] || 0) + 1; state.last = wk; save(); renderWeeks(); renderCards(); }
      bindFeedback(bubble, r.log_id, wk);
      if (r.quota) $('#quotaChip').textContent = '额度 ' + r.quota.calls_left + ' 次';
    } catch (e) {
      stopPaint();
      messages.pop();                        // 失败的提问不留在上下文里，重试才算同一轮
      const msg = String(e.message || '未知错误');
      const isStop = msg.indexOf('已停止') === 0;
      bubble.className = 'bubble err';
      bubble.innerHTML = '<span class="why">' + (isStop ? '已停止' : '没能回答这个问题') + '</span>'
        + '<span class="next">' + window.escHtml(msg) + '</span>'
        + '<div class="meta"><button id="retryBtn">重试</button>'
        + '<button id="copyBtn">复制错误信息</button></div>';
      bubble.querySelector('#retryBtn').onclick = () => {
        bubble.parentElement.remove();
        messages.push({ role: 'user', content: text });
        const b2 = add('bot', '');
        reAsk(b2, text);
      };
      bubble.querySelector('#copyBtn').onclick = () => {
        navigator.clipboard && navigator.clipboard.writeText(msg);
      };
    } finally {
      setBusy(false);
      ctrl = null;
    }
  }

  // 重试：复用同一条用户提问，不重复显示气泡
  async function reAsk(bubble, text) {
    setBusy(true);
    const stopPaint = waiting(bubble, text);
    ctrl = new AbortController();
    try {
      const r = await window.askAgent(messages, { session: session, signal: ctrl.signal });
      stopPaint();
      messages.push({ role: 'assistant', content: r.reply });
      const { body, cite } = splitCite(r.reply);
      bubble.innerHTML = renderBody(body) + citeHtml(cite) + metaBar(r, text);
      const wk = weekFromCite(cite, text);
      if (wk) { state.asked[wk] = (state.asked[wk] || 0) + 1; state.last = wk; save(); renderWeeks(); renderCards(); }
      bindFeedback(bubble, r.log_id, wk);
      if (r.quota) $('#quotaChip').textContent = '额度 ' + r.quota.calls_left + ' 次';
    } catch (e) {
      stopPaint();
      bubble.className = 'bubble err';
      bubble.innerHTML = '<span class="why">重试还是失败</span><span class="next">' + window.escHtml(e.message) + '</span>';
    } finally { setBusy(false); ctrl = null; }
  }

  function setBusy(v) {
    busy = v;
    sendBtn.disabled = v;
    sendBtn.textContent = v ? '等待…' : '发送';
    q.disabled = false;
  }

  // ───────── 隐私守卫（错误预防）─────────
  const PII = [
    { re: /\b\d{10,12}\b/, why: '像学号' },
    { re: /1[3-9]\d{9}/, why: '像手机号' },
    { re: /[\w.+-]+@[\w-]+\.[\w.]{2,}/, why: '像邮箱' },
    { re: /(我叫|姓名[:：]|学号[:：])/, why: '像姓名/学号' }
  ];
  let guardPass = false;
  function checkPII() {
    const t = q.value;
    const hit = PII.find((p) => p.re.test(t));
    const g = $('#guard'), row = $('#inputRow');
    if (hit && !guardPass) {
      g.className = 'guard on';
      g.innerHTML = '这段内容里好像有' + hit.why + '。对话会存到课程服务器，建议删掉个人信息。<button class="btn small" id="passBtn">仍要发送</button>';
      row.classList.add('blocked');
      g.querySelector('#passBtn').onclick = () => { guardPass = true; g.className = 'guard'; row.classList.remove('blocked'); send(); };
      return false;
    }
    g.className = 'guard'; row.classList.remove('blocked');
    return true;
  }

  function send() {
    const t = q.value.trim();
    if (!t) return;
    if (!checkPII()) return;
    guardPass = false;
    ask(t);
  }

  // ───────── 输入框 ─────────
  function autoSize() {
    q.style.height = 'auto';
    q.style.height = Math.min(q.scrollHeight, 160) + 'px';
  }
  q.addEventListener('input', () => { autoSize(); guardPass = false; $('#guard').className = 'guard'; $('#inputRow').classList.remove('blocked'); });
  q.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(); }
  });
  sendBtn.onclick = send;

  // ───────── 欢迎页：直接给三个典型任务 ─────────
  function welcome() {
    inner.innerHTML =
      '<div class="welcome">'
      + '<h3>先问一句，再往下追</h3>'
      + '<p>我是阿因。W1–W10 的知识卡我都读过，每条回答末尾会给出去处，可以直接点到课件页核对。</p>'
      + '<div class="starters">'
      + '<button class="starter" data-q="工作记忆容量到底是 7±2 还是 4？为什么两种说法都有人讲？"><b>① 概念速查</b><span>工作记忆容量到底是 7±2 还是 4？</span></button>'
      + '<button class="starter" data-q="d′ 和 c 分别衡量什么？给我一个能背下来的判定规则。"><b>② 易混辨析</b><span>d′ 和 c 分别衡量什么？给个判定规则</span></button>'
      + '<button class="starter" data-q="既然工作记忆只有 4 个组块，那手机的设置页面一次放 12 个选项算不算设计错误？"><b>③ 联系设计</b><span>一屏放 12 个选项算不算设计错误？</span></button>'
      + '</div></div>';
    inner.querySelectorAll('.starter').forEach((b) => { b.onclick = () => ask(b.dataset.q); });
  }

  // ───────── 初始状态 ─────────
  renderWeeks(); renderCards(); welcome();
  if (window.innerWidth < 820) q.placeholder = '问一个工程心理学的问题…';
  $('#verChip').textContent = C.VERSION;
  if (localStorage.getItem('engpsy_privacy_closed') === '1') $('#privacy').style.display = 'none';
  $('#privacyClose').onclick = () => { $('#privacy').style.display = 'none'; localStorage.setItem('engpsy_privacy_closed', '1'); };
  $('#resetBtn').onclick = () => {
    messages = []; session = window.newSession();
    welcome(); q.value = ''; autoSize(); q.focus();
  };

  // 项目码没改时，先说清楚，而不是让用户对着「项目码不存在」猜
  if (C.PROJECT === 'ABC234') {
    setTimeout(() => {
      const b = add('bot', '<span class="why">还没填项目码</span><span class="next">'
        + '打开 <code>config.js</code>，把 <code>PROJECT</code> 改成你在课程 /hw3 页面创建项目后得到的 6 位项目码，再刷新本页。'
        + '现在发消息会报「项目码不存在」。</span>');
      b.className = 'bubble err';
    }, 100);
  }
  q.focus();
})();
