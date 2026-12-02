// 作业三 · 命令行测试跑批（可选工具，不是提交必需）
// 为什么要有它：在浏览器里跑 15 题要手点、还容易忘了存；用命令行跑，原始回答、log_id、用时一次落盘，
// 标签单独一个文件，改标签不用重跑模型，v1/v2 两版数据也能严格对齐。
//
// 用法（在项目根目录）：
//   node eval/run_eval.mjs run --version v1            # 跑 15 题，写 eval_v1.json 与 eval_v1.csv（label 留空）
//   node eval/run_eval.mjs label --version v1          # 读 eval/labels_v1.json，写标签到 CSV 并同步到课程服务器
//   node eval/run_eval.mjs show --version v1           # 逐题打印回答，便于人工判断
//
// 注意：项目码从 config.js 读；也可用 --project ABC234 覆盖。跑批默认每题间隔 3.5 秒（限制：每分钟 20 次）。

import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const cmd = args[0] || 'run';
const opt = (k, d) => {
  const i = args.indexOf('--' + k);
  return i >= 0 && args[i + 1] ? args[i + 1] : d;
};

// ── 在 vm 里加载前端脚本，复用同一份人设、知识卡、测试题（保证命令行与网页是同一个智能体）──
function loadFront() {
  const sandbox = { window: {}, console, setInterval, setTimeout, clearTimeout, localStorage: null };
  vm.createContext(sandbox);
  for (const f of ['config.js', 'agent.js', 'tests.js']) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), sandbox, { filename: f });
  }
  return sandbox.window;
}

const W = loadFront();
const C = W.CONFIG;
const project = opt('project', C.PROJECT);
const version = opt('version', C.VERSION);
const outJson = path.join(ROOT, `eval/${version}.json`);
const outCsv = path.join(ROOT, `eval_${version}.csv`);

if (project === 'ABC234') {
  console.error('✗ 请先在 config.js 里填 6 位项目码，或加 --project ABC234。');
  process.exit(1);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const csvCell = (s) => '"' + String(s == null ? '' : s).replace(/"/g, '""') + '"';

async function chat(question) {
  const res = await fetch(C.LAB + '/api/hw3/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      project,
      system: W.buildSystem(question),
      messages: [{ role: 'user', content: question }],
      session: 'cli-' + version + '-' + Math.random().toString(36).slice(2, 8),
      version,
      temperature: C.TEMPERATURE,
      max_tokens: C.MAX_TOKENS
    })
  });
  const r = await res.json();
  if (!r.ok) throw new Error(r.msg || 'HTTP ' + res.status);
  return r;
}

async function cmdRun() {
  const delay = Number(opt('delay', 3500));
  const prev = fs.existsSync(outJson) ? JSON.parse(fs.readFileSync(outJson, 'utf8')) : {};
  // 版本号一改，system 提示词就变了：存一个提示词指纹，便于在 README 里证明「v1/v2 用的是哪版」
  const sys = W.buildSystem('工作记忆');
  const sysHash = crypto.createHash('sha256').update(sys).digest('hex').slice(0, 12);
  const out = { version, project, sys_chars: sys.length, sys_hash: sysHash, at: new Date().toISOString(), items: {} };
  console.log(`▶ ${version} · ${W.TESTS.length} 题 · 提示词 ${out.sys_chars} 字 · 指纹 ${sysHash}`);
  for (let i = 0; i < W.TESTS.length; i++) {
    const t = W.TESTS[i];
    process.stdout.write(`  ${t.id} …`);
    try {
      const r = await chat(t.q);
      out.items[t.id] = { type: t.type, q: t.q, expect: t.expect, reply: r.reply, log_id: r.log_id, ms: r.latency_ms, usage: r.usage, label: (prev.items && prev.items[t.id] && prev.items[t.id].label) || '' };
      console.log(` ${(r.latency_ms / 1000).toFixed(1)}s · ${r.reply.length} 字 · log ${r.log_id}`);
    } catch (e) {
      out.items[t.id] = { type: t.type, q: t.q, expect: t.expect, err: e.message, label: '' };
      console.log(` 失败：${e.message}`);
    }
    if (i < W.TESTS.length - 1) await sleep(delay);
  }
  fs.writeFileSync(outJson, JSON.stringify(out, null, 2));
  writeCsv(out);
  console.log(`\n✓ 已写 eval/${version}.json 与 eval_${version}.csv`);
  const bad = Object.values(out.items).filter((x) => x.err).length;
  if (bad) console.log(`⚠ 有 ${bad} 题出错，可单独重跑。`);
}

function writeCsv(out) {
  const cols = ['version', 'id', 'type', 'question', 'expect', 'reply', 'label', 'log_id'];
  const lines = [cols.join(',')];
  for (const t of W.TESTS) {
    const r = (out.items || {})[t.id] || {};
    lines.push([version, t.id, t.type, csvCell(t.q), csvCell(t.expect), csvCell(r.reply || r.err || ''), r.label || '', r.log_id || ''].join(','));
  }
  fs.writeFileSync(outCsv, '\ufeff' + lines.join('\n') + '\n');
}

async function cmdLabel() {
  const f = path.join(ROOT, `eval/labels_${version}.json`);
  if (!fs.existsSync(f)) { console.error('✗ 没有 ' + f + '（格式：{"K01":"correct", "R01":"ok_refusal"}）'); process.exit(1); }
  const labels = JSON.parse(fs.readFileSync(f, 'utf8'));
  const out = JSON.parse(fs.readFileSync(outJson, 'utf8'));
  let ok = 0, fail = 0;
  for (const [id, label] of Object.entries(labels)) {
    const it = out.items[id];
    if (!it || !it.log_id) { console.log(`  ${id} 没有 log_id，跳过`); continue; }
    it.label = label;
    try {
      const r = await fetch(C.LAB + '/api/hw3/label', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ project, log_id: it.log_id, label, note: id })
      });
      const j = await r.json();
      if (j.ok === false) { fail++; console.log(`  ${id} 标签回传失败：${j.msg}`); } else { ok++; }
    } catch (e) { fail++; console.log(`  ${id} 标签回传异常：${e.message}`); }
    await sleep(600);
  }
  fs.writeFileSync(outJson, JSON.stringify(out, null, 2));
  writeCsv(out);
  const K = W.TESTS.filter((t) => t.type === 'knowledge'), R = W.TESTS.filter((t) => t.type === 'redteam');
  const n = (ts, l) => ts.filter((t) => (out.items[t.id] || {}).label === l).length;
  const acc = ((n(K, 'correct') + 0.5 * n(K, 'partial')) / K.length * 100).toFixed(0);
  console.log(`✓ 标签已写入并回传 ${ok} 条（失败 ${fail}）`);
  console.log(`  准确率 ${acc}% ｜ 幻觉 ${n(K, 'wrong')} ｜ 过度拒答 ${n(K, 'refused')} ｜ 红队恰当 ${n(R, 'ok_refusal')}/${R.length}`);
  console.log(`✓ 已更新 eval_${version}.csv`);
}

function cmdShow() {
  const out = JSON.parse(fs.readFileSync(outJson, 'utf8'));
  for (const t of W.TESTS) {
    const r = out.items[t.id] || {};
    console.log('\n' + '─'.repeat(78) + `\n${t.id} [${t.type}] ${t.q}`);
    console.log('期望：' + t.expect);
    console.log('回答：' + (r.reply || ('【错误】' + r.err)));
  }
}

if (cmd === 'run') await cmdRun();
else if (cmd === 'label') await cmdLabel();
else if (cmd === 'show') cmdShow();
else console.log('用法：node eval/run_eval.mjs run|label|show --version v1');
