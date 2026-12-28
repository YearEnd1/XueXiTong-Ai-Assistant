/* DOM 识别基准：node test/benchmark.mjs [--json out.json]
 * 纯本机 headless Edge + 合成大 DOM；不使用扩展、不访问外网。
 * 输出 noiseScan / mixedScan / mixedDetect 的中位数（毫秒）与提取题数。 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const EDGE = [process.env.EDGE_PATH, 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe'].filter(Boolean).find(p => fs.existsSync(p));
if (!EDGE) { console.error('SKIP: Microsoft Edge not found'); process.exit(2); }

function makeNoise(n) {
  let s = '<main id="app">';
  for (let i = 0; i < n; i++) {
    s += `<section class="noise-card"><div class="hd"><span>课程公告</span><b>第 ${i} 讲</b></div><div class="bd"><p>这是一段普通的课程介绍文字，用于模拟真实网课页面中的导航、公告、目录与说明区域，不包含任何题目信息。</p><ul><li>要点一：课程目标与安排</li><li>要点二：课堂讨论与资料</li><li>要点三：课后练习与总结</li></ul><div class="row"><span>学习人数</span><em>${100 + i}</em><i>icon</i></div></div></section>`;
  }
  return s + '</main>';
}
function makeQuestions(n) {
  const types = ['单选题', '多选题', '判断题', '填空题', '简答题'];
  let s = '';
  for (let i = 0; i < n; i++) {
    const t = types[i % types.length];
    const opts = t === '单选题' || t === '多选题'
      ? '<div class="Zy_ulTop"><span class="num_option" data="A">A</span><span class="num_option" data="B">B</span><span class="num_option" data="C">C</span><span class="num_option" data="D">D</span></div><ul class="Zy_ulTop"><li><label>A、第一条选项内容</label></li><li><label>B、第二条选项内容</label></li><li><label>C、第三条选项内容</label></li><li><label>D、第四条选项内容</label></li></ul>'
      : (t === '判断题' ? '<div class="Zy_ulTop"><span class="num_option" data="对">对</span><span class="num_option" data="错">错</span></div>' : (t === '填空题' ? '<div class="blank"><input type="text"></div>' : '<textarea class="answer-input"></textarea>'));
    s += `<div class="TiMu" data-id="q${i}"><div class="Zy_TItle"><span class="fl">${i + 1}.【${t}】</span><div class="clearfix">请回答第 ${i + 1} 个问题的题干内容？</div></div>${opts}</div>`;
  }
  return s;
}
const noiseHtml = '<!doctype html><html><head><meta charset="utf-8"><title>bench noise</title></head><body>' + makeNoise(1600) + '<script src="/constants.js"></script><script src="/util.js"></script><script src="/extractor.js"></script></body></html>';
const mixedHtml = '<!doctype html><html><head><meta charset="utf-8"><title>bench mixed</title></head><body>' + makeNoise(1600) + makeQuestions(12) + '<script src="/constants.js"></script><script src="/util.js"></script><script src="/extractor.js"></script></body></html>';

const files = { '/constants.js': path.join(root, 'src/common/constants.js'), '/util.js': path.join(root, 'src/common/util.js'), '/extractor.js': path.join(root, 'src/content/extractor.js') };
const server = http.createServer((req, res) => {
  const p = new URL(req.url, 'http://127.0.0.1').pathname;
  if (p === '/noise.html') { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); res.end(noiseHtml); return; }
  if (p === '/mixed.html') { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); res.end(mixedHtml); return; }
  if (files[p]) { res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' }); res.end(fs.readFileSync(files[p])); return; }
  res.writeHead(404); res.end('not found');
});
await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
const port = server.address().port;
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'cq-benchmark-'));
const proc = spawn(EDGE, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--no-proxy-server', '--window-size=1366,900', 'about:blank'], { stdio: 'ignore' });
let ws = null;
try {
  const portFile = path.join(profile, 'DevToolsActivePort');
  let wsUrl = '';
  for (let i = 0; i < 120 && !wsUrl; i++) {
    await sleep(250);
    try { const p = fs.readFileSync(portFile, 'utf8').split(/\r?\n/)[0].trim(); if (!p) continue; const list = await (await fetch(`http://127.0.0.1:${p}/json/list`)).json(); const page = list.find(x => x.type === 'page'); if (page) wsUrl = page.webSocketDebuggerUrl; } catch (e) { /* not ready */ }
  }
  if (!wsUrl) throw new Error('DevTools WebSocket not found');
  ws = new WebSocket(wsUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  let seq = 0; const pending = new Map();
  ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result); } };
  const call = (method, params = {}) => new Promise((resolve, reject) => { const id = ++seq; pending.set(id, { resolve, reject }); ws.send(JSON.stringify({ id, method, params })); });
  const evaluate = async expr => { const r = await call('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; };
  await call('Page.enable'); await call('Runtime.enable');
  const waitReady = async () => { for (let i = 0; i < 100; i++) { await sleep(100); try { if (await evaluate('document.readyState === "complete" && !!(window.CQ && CQ.extractor)')) return; } catch (e) { /* not ready */ } } throw new Error('page not ready'); };
  const measure = async (url) => {
    await call('Page.navigate', { url: `http://127.0.0.1:${port}${url}` });
    await waitReady();
    return await evaluate(`(() => {
      const time = fn => { const t = performance.now(); fn(); return performance.now() - t; };
      const med = arr => { const a = arr.slice().sort((x,y)=>x-y); return a[Math.floor(a.length/2)]; };
      CQ.extractor.invalidate(document); CQ.extractor.scan(document);
      const scan = []; for (let i=0;i<7;i++) scan.push(time(()=>{ CQ.extractor.invalidate(document); CQ.extractor.scan(document); }));
      const r = CQ.extractor.scan(document);
      const hitStart = performance.now(); for (let i=0;i<1000;i++) CQ.extractor.scan(document); const cachedScanUs = (performance.now()-hitStart)*1000/1000;
      const probe = {};
      for (const [k, sel] of [['containers', CQ.CONTAINER_SELECTORS.join(',')], ['choice', 'input[type=radio],input[type=checkbox]'], ['texts', 'textarea,input[type=text],input:not([type]),iframe.edui-body-frame,.edui-container,[contenteditable="true"],.edui-container']]) { const t = performance.now(); const n = document.querySelectorAll(sel).length; for (let i=0;i<9;i++) document.querySelectorAll(sel); probe[k + 'Ms'] = (performance.now() - t) / 10; probe[k + 'N'] = n; }
      { const t = performance.now(); const bodyText = document.body.textContent || ''; probe.bodyTextLen = bodyText.length; probe.bodyTextMs = performance.now() - t; }
      { const tokens = ['TiMu','questionLi','Zy_TItle','queBox','Question','question-item','questionContent','queContent','examQue','questionDetail','subject','singleQuesId']; const t = performance.now(); let n = 0; for (let r = 0; r < 10; r++) { n = 0; for (const token of tokens) { const list = document.getElementsByClassName(token); n += list.length; } } probe.byClassMs = (performance.now() - t) / 10; probe.byClassN = n; }
      { const t = performance.now(); let n = 0; for (let r = 0; r < 10; r++) { n = 0; const divs = document.getElementsByTagName('div'); for (let i = 0; i < divs.length; i++) { const el = divs[i]; const cls = el.getAttribute('class') || ''; if (cls.includes('TiMu') || cls.includes('questionLi')) n++; const id = el.id || ''; if (id.startsWith('question') || id.startsWith('ques')) n++; } } probe.divScanMs = (performance.now() - t) / 10; probe.divScanN = n; }
      { const t = performance.now(); let n = 0; for (let r = 0; r < 10; r++) n = document.querySelectorAll('[data-questionid]').length; probe.attrMs = (performance.now() - t) / 10; probe.attrN = n; }
      return { nodes: document.querySelectorAll('*').length, questions: r.questions.length, types: r.questions.map(q=>q.type), scanMs: scan, scanMedianMs: med(scan), cachedScanUs, probe, memory: performance.memory ? Math.round(performance.memory.usedJSHeapSize/1048576) : null };
    })()`);
  };
  const out = { edge: EDGE, node: process.version, at: new Date().toISOString(), noise: await measure('/noise.html'), mixed: await measure('/mixed.html') };
  const detect = await evaluate(`(() => { const a=[]; for (let i=0;i<3;i++){ CQ.extractor.invalidate(document); const t=performance.now(); CQ.extractor.detectPage(document); a.push(performance.now()-t); } const s=a.slice().sort((x,y)=>x-y); return { detectMs:a, detectMedianMs:s[1] }; })()`);
  Object.assign(out.mixed, detect);
  const jsonIndex = process.argv.indexOf('--json');
  if (jsonIndex >= 0 && process.argv[jsonIndex + 1]) fs.writeFileSync(process.argv[jsonIndex + 1], JSON.stringify(out, null, 2));
  console.log(JSON.stringify(out, null, 2));
} finally {
  try { ws && ws.close(); } catch (e) { /* ignore */ }
  try { proc.kill(); } catch (e) { /* ignore */ }
  await sleep(500);
  try { fs.rmSync(profile, { recursive: true, force: true }); } catch (e) { /* ignore */ }
  server.close();
}
