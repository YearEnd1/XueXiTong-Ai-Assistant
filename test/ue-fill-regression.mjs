/* 填空题 UEditor 回填回归测试：node test/ue-fill-regression.mjs
 * 依赖本机 Microsoft Edge（或通过 EDGE_PATH 指定），不联网（仅本机 127.0.0.1 静态服务）。
 * 加载真实扩展，在映射为 mooc1.chaoxing.com 的本地页面 test/ue-fill-regression.html 上：
 *  - 识别 5 道学习通 dowork 结构填空题（.singleQuesId / .Zy_ulTk / .XztiHover1 / UEditor iframe + 隐藏 textarea）
 *  - 前 4 题：内容脚本经 web_accessible_resource 主世界桥调用模拟 UE.getEditor(name).setContent()，sync 后写回隐藏 textarea
 *  - 第 5 题：故意不注册 UE 编辑器，桥失败后应把答案写进可见编辑区 iframe（兜底），而不是只改隐藏 textarea
 *  - clear：前 4 题经 UE API 清空，textarea 也应为空 */
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const edgeCandidates = [
  process.env.EDGE_PATH,
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  '/usr/bin/microsoft-edge',
  '/usr/bin/microsoft-edge-stable',
].filter(Boolean);
const EDGE = edgeCandidates.find(p => fs.existsSync(p));
if (!EDGE) {
  console.error('SKIP: 未找到 Microsoft Edge，可用环境变量 EDGE_PATH 指定 msedge 可执行文件路径。');
  process.exit(2);
}

const FIXTURE = 'ue-fill-regression.html';
const server = http.createServer((req, res) => {
  const urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
  const file = path.join(__dirname, path.basename(urlPath));
  if (!urlPath.endsWith('.html') || !fs.existsSync(file)) { res.writeHead(404); res.end('not found'); return; }
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(fs.readFileSync(file));
});
await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
const httpPort = server.address().port;
const pageUrl = `http://mooc1.chaoxing.com:${httpPort}/${FIXTURE}`;

const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'cq-ue-regression-'));
const proc = spawn(EDGE, [
  '--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`,
  '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--window-size=1280,900',
  `--disable-extensions-except=${root}`, `--load-extension=${root}`,
  '--no-proxy-server', '--host-resolver-rules=MAP mooc1.chaoxing.com 127.0.0.1',
  'about:blank',
], { stdio: 'ignore' });

let ws = null;
let failed = 0;
const ok = (name, cond, extra) => {
  if (cond) console.log('PASS ' + name);
  else { failed++; console.log('FAIL ' + name + (extra ? ' -> ' + extra : '')); }
};

try {
  const portFile = path.join(profile, 'DevToolsActivePort');
  let wsUrl = '';
  for (let i = 0; i < 120 && !wsUrl; i++) {
    await sleep(250);
    try {
      const port = fs.readFileSync(portFile, 'utf8').split(/\r?\n/)[0].trim();
      if (!port) continue;
      const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
      const page = list.find(x => x.type === 'page');
      if (page) wsUrl = page.webSocketDebuggerUrl;
    } catch { /* 浏览器尚未就绪 */ }
  }
  if (!wsUrl) throw new Error('无法获取 Edge 的 CDP 页面目标');

  ws = new WebSocket(wsUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let seq = 0;
  const pending = new Map();
  const contexts = new Map();
  ws.onmessage = ev => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
    else if (m.method === 'Runtime.executionContextCreated') contexts.set(m.params.context.id, m.params.context);
    else if (m.method === 'Runtime.executionContextDestroyed') contexts.delete(m.params.executionContextId);
    else if (m.method === 'Runtime.executionContextsCleared') contexts.clear();
  };
  const send = (method, params = {}) => new Promise((res, rej) => {
    const id = ++seq;
    pending.set(id, res);
    ws.send(JSON.stringify({ id, method, params }));
    setTimeout(() => { if (pending.delete(id)) rej(new Error('CDP 超时: ' + method)); }, 15000);
  });
  const evaluate = async (expression, contextId) => {
    const params = { expression, returnByValue: true, awaitPromise: true };
    if (contextId) params.contextId = contextId;
    const r = await send('Runtime.evaluate', params);
    if (r.error) throw new Error(r.error.message || JSON.stringify(r.error));
    if (r.result?.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 1500));
    return r.result?.result?.value;
  };

  await send('Page.enable');
  await send('Runtime.enable');
  await send('Page.navigate', { url: pageUrl });
  // 等待文档加载 + 内容脚本（隔离世界）就绪
  let csContextId = null;
  for (let i = 0; i < 80 && !csContextId; i++) {
    await sleep(250);
    for (const c of Array.from(contexts.values())) {
      try {
        const t = await evaluate(`typeof CQ !== 'undefined' && typeof CQ.filler === 'object' && typeof CQ.extractor === 'object' && window.top === window ? document.readyState + ':' + typeof CQ.filler.apply : ''`, c.id);
        if (t === 'complete:function') { csContextId = c.id; break; }
      } catch { /* 上下文可能已销毁或不含扩展脚本 */ }
    }
  }
  if (!csContextId) {
    const info = Array.from(contexts.values()).map(c => ({ id: c.id, origin: c.origin, name: c.name, aux: c.auxData }));
    throw new Error('未找到扩展内容脚本的隔离执行上下文: ' + JSON.stringify(info));
  }
  ok('测试页以 mooc1.chaoxing.com 加载并注入了扩展内容脚本', true);

  const csExpr = `(async () => {
    const scan = CQ.extractor.scan(document);
    const answers = ['0.10001101', '0.E8E', '0.064', '0.010011', '0.54'];
    const map = new Map();
    scan.questions.forEach((q, i) => map.set(q.index, { answer: [answers[i]], confidence: 0.99 }));
    const res = await CQ.filler.apply(scan.questions, map, { minConfidence: 0 });
    return JSON.stringify({
      count: scan.questions.length,
      types: scan.questions.map(q => q.type),
      blanks: scan.questions.map(q => q.blanks),
      texts: scan.questions.map(q => (q.els.texts || []).map(t => t.tagName + ':' + t.id)),
      applied: res.applied.map(x => x.index), failed: res.failed.map(x => x.index), skipped: res.skipped.length,
      bridgeReady: document.documentElement.getAttribute('data-cq-ue-main') === '1'
    });
  })()`;
  const applyOut = JSON.parse(await evaluate(csExpr, csContextId));
  ok('识别出全部 5 道填空题且每题为 fill/单空', applyOut.count === 5 && applyOut.types.every(t => t === 'fill') && applyOut.blanks.every(n => n === 1), JSON.stringify(applyOut));
  ok('通过真实扩展主世界桥完成回填：5 题全部 applied、0 failed/skipped，桥就绪', applyOut.applied.length === 5 && applyOut.failed.length === 0 && applyOut.skipped === 0 && applyOut.bridgeReady === true, JSON.stringify(applyOut));

  const inspectExpr = `JSON.stringify((() => {
    const names = ['answerEditor9900011', 'answerEditor9900021', 'answerEditor9900031', 'answerEditor9900041'];
    const ue = names.map(n => { const ed = window.UE && window.UE.getEditor(n); return ed ? { content: ed.getContent(), setCalls: ed.setCalls, syncCalls: ed.syncCalls, ta: (document.getElementById(n) || {}).value || '' } : null; });
    const frames = Array.from(document.querySelectorAll('.XztiHover1 iframe')).map(f => { try { return f.contentDocument && f.contentDocument.body ? f.contentDocument.body.textContent : null; } catch (e) { return 'ERR:' + e.message; } });
    const tas = Array.from(document.querySelectorAll('.XztiHover1 textarea')).map(t => t.value);
    return { ue, frames, tas, dataMain: document.documentElement.getAttribute('data-cq-ue-main') };
  })())`;
  const after = JSON.parse(await evaluate(inspectExpr));
  const want = ['0.10001101', '0.E8E', '0.064', '0.010011'];
  ok('页面主世界：已注入外链 ue-fill-main.js 并标记 data-cq-ue-main=1', after.dataMain === '1');
  ok('前 4 题经 window.UE.getEditor(name).setContent 写入且 sync 回textarea',
    want.every((v, i) => after.ue[i] && after.ue[i].content === v && after.ue[i].setCalls === 1 && after.ue[i].syncCalls === 1 && after.ue[i].ta === v),
    JSON.stringify(after.ue));
  ok('第 5 题 UE 未注册 → 兜底写入可见编辑区 iframe，且同步隐藏 textarea', after.frames[4] === '0.54' && after.tas[4] === '0.54', JSON.stringify({ frame5: after.frames[4], ta5: after.tas[4] }));

  const clearOut = JSON.parse(await evaluate(`(async () => {
    const scan = CQ.extractor.scan(document);
    await CQ.filler.clear(scan.questions);
    return JSON.stringify({ ok: true });
  })()`, csContextId));
  await sleep(400);
  const afterClear = JSON.parse(await evaluate(inspectExpr));
  ok('clear：前 4 题经 UE API 清空，同步后的 textarea 为空', afterClear.ue.slice(0, 4).every(x => x && x.content === '' && x.ta === '') && clearOut.ok === true, JSON.stringify(afterClear.ue));
  ok('clear：第 5 题兜底编辑区 iframe 与隐藏 textarea 也被清空', afterClear.frames[4] === '' && afterClear.tas[4] === '', JSON.stringify({ frame5: afterClear.frames[4], ta5: afterClear.tas[4] }));
} catch (err) {
  failed++;
  console.error('FAIL 测试执行异常: ' + (err && err.stack || err));
} finally {
  try { ws?.close(); } catch {}
  try { proc.kill(); } catch {}
  if (process.platform === 'win32' && proc.pid) {
    try { spawnSync('taskkill', ['/pid', String(proc.pid), '/T', '/F'], { stdio: 'ignore' }); } catch {}
  }
  try { server.close(); } catch {}
  await sleep(600);
  try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 8, retryDelay: 200 }); } catch {}
}

if (failed) process.exit(1);
console.log('UE FILL REGRESSION ALL PASS');
process.exit(0);
