// 作业三 · 过程指标（准确率之外，v1/v2 还差在哪）
// 只用 eval/<version>.json 里的原始回答，不依赖人工标签，所以两版可比、可复算。
// 指标：
//   chars        正文长度（去掉【出处】之后的部分，按中文字符数算）
//   over300      超过人设承诺的 300 字（语气一节写的规则，v1 自己也没守住）
//   cite_bad     出处行格式不合格（没单独一行 / 多了「出处：」前缀 / 与知识卡出处串不一致）
//   extra_num    回答里出现「知识卡出处串之外」的具体数字区间或年份（幻觉风险位）

import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const versions = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const list = versions.length ? versions : ['v1', 'v2'];

const sb = { window: { CONFIG: { VERSION: 'v1' } }, console };
vm.createContext(sb);
for (const f of ['agent.js', 'tests.js']) vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), sb, { filename: f });
const CARDS = sb.window.CARDS;
const CITES = CARDS.map((c) => c.cite);

function analyse(reply) {
  const s = String(reply || '');
  const m = s.match(/【出处】([\s\S]*)$/);
  const body = m ? s.slice(0, m.index) : s;
  const citeRaw = m ? m[1].trim() : '';
  const chars = body.replace(/\s/g, '').length;

  // 出处行四项检查（前端靠这行渲染可点标签，格式一坏标签里就会带出 ** 和冒号）
  const before = m ? s.slice(0, m.index) : '';
  const ownLine = /\n\s*$/.test(before) || before.trim() === '';   // 单独一行
  const dirty = /\*\*/.test(citeRaw) || /^[:：]/.test(citeRaw) || /^出处[:：]/.test(citeRaw); // 加粗/冒号/重复前缀
  const norm = (t) => String(t).replace(/[\s*:：]/g, '');
  const matched = CITES.some((c) => norm(citeRaw).indexOf(norm(c)) >= 0);  // 与知识卡出处串一致
  const citeBad = !m || !ownLine || dirty || !matched;
  const why = [!m ? '无【出处】' : '', !ownLine ? '不在单独一行' : '', dirty ? '带**或冒号' : '', m && !matched ? '与知识卡不一致' : ''].filter(Boolean).join('/');

  // 卡外数字：四位数年份、两位数的 x–y 区间
  const nums = (s.match(/\b(19|20)\d{2}\b|\d{1,2}\s*[–\-~]\s*\d{1,2}/g) || []);
  const cardText = CARDS.map((c) => c.full + c.cite).join(' ');
  const extra = nums.filter((n) => cardText.replace(/\s/g, '').indexOf(n.replace(/\s/g, '')) < 0);

  return { chars, over300: chars > 300, citeBad, why, extra, citeRaw };
}

const rows = [];
for (const v of list) {
  const f = path.join(ROOT, `eval/${v}.json`);
  if (!fs.existsSync(f)) { console.log(`（跳过 ${v}：没有 eval/${v}.json）`); continue; }
  const d = JSON.parse(fs.readFileSync(f, 'utf8'));
  const items = Object.entries(d.items);
  const a = items.map(([id, it]) => Object.assign({ id, type: it.type }, analyse(it.reply)));
  const n = a.length;
  const kn = a.filter((x) => x.type === 'knowledge');            // 出处格式只在知识题上算：拒答题不必给出处
  rows.push({
    version: v,
    n,
    avg: Math.round(a.reduce((s, x) => s + x.chars, 0) / n),
    max: Math.max(...a.map((x) => x.chars)),
    over: a.filter((x) => x.over300).length,
    citeBad: kn.filter((x) => x.citeBad).length,
    citeN: kn.length,
    detail: kn.filter((x) => x.citeBad).map((x) => `${x.id}：${x.why}｜原文「${x.citeRaw.slice(0, 34)}」`)
  });
}

for (const r of rows) {
  console.log(`\n${r.version}：${r.n} 题 ｜ 平均 ${r.avg} 字（最长 ${r.max}）｜ 超过 300 字 ${r.over}/${r.n} ｜ 知识题出处格式不合格 ${r.citeBad}/${r.citeN}`);
  r.detail.forEach((d) => console.log('   · ' + d));
}
