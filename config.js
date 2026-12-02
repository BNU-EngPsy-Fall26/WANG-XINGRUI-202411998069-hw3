// 作业三 · 配置（公开信息，可以提交到 GitHub Pages）
// ⚠ 这里只能放「项目码」。下载密钥、任何 API key 都不能写进前端代码——
//   GitHub Pages 上的源码任何人都能看，key 写进去等于公开。
window.CONFIG = {
  LAB: 'https://attention-lab-production.up.railway.app', // 课程大模型代理
  PROJECT: '7LJUUJ',   // ← 改成你在 /hw3 页面拿到的 6 位项目码
  VERSION: 'v2.1',     // ← 版本标签：v1 测完 → 改提示词 → 改成 'v2' 再测（日志按版本分开）
  TEMPERATURE: 0.3,    // 0–1.5；两版故意都保持 0.3，让 v1→v2 的差异只归因于提示词
  MAX_TOKENS: 1200,    // 单次回答上限（≤ 2000）
  KEEP_TURNS: 6,       // 多轮对话只把最近 6 轮发给模型（记忆窗口）

  // 界面用：课程概念页基址（出处双击直达课件）
  CONCEPT_BASE: 'https://attention-lab-production.up.railway.app/concepts/'
};
