/* 自动看课真实扩展回归：node test/autowatch-regression.mjs
 * 依赖本机 Microsoft Edge（可用 EDGE_PATH 指定），不访问外网，仅本机 127.0.0.1 静态服务。
 * 场景 1：iframe 任务点——已完成视频应跳过；5 秒视频以 2× 静音播放到结束；随后 iframe 文档依次点「下一页」到最后一页；面板/模块状态最终 done。
 * 场景 2：播放中可以点同一按钮停止，iframe 内视频被暂停、不会继续完成。
 * 场景 3：顶层内联视频无需 iframe 也能自动播放到结束。
 * 场景 4：空视频 iframe 空闲超时后标记失败，结果为 failed（不谎报完成），也不自动跳下一节。
 * 场景 5：任务卡片位于第二层内容 iframe（嵌套两层的视频）：顶层向下发现→中间层转发→播放器播放完成；aria-label「任务点未完成」与字符串 isPassed:"false" 不得误判完成。
 * 场景 6：打开页面时未完成视频已停在结尾（ended=true 但本次未播放）——应先从头重播到结束，不能立即报完成。
 */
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

const VIDEO = path.join(__dirname, 'fixtures', 'tiny-video.mp4');
const server = http.createServer((req, res) => {
  const u = new URL(req.url || '/', 'http://127.0.0.1');
  const urlPath = decodeURIComponent(u.pathname);
  if (urlPath === '/tiny-video.mp4') {
    if (!fs.existsSync(VIDEO)) { res.writeHead(404); res.end('not found'); return; }
    const stat = fs.statSync(VIDEO);
    const total = stat.size;
    const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
    if (range) {
      const start = range[1] === '' ? 0 : Number(range[1]);
      const end = range[2] === '' ? total - 1 : Math.min(total - 1, Number(range[2]));
      if (start > end || start >= total) { res.writeHead(416, { 'Content-Range': `bytes */${total}` }); res.end(); return; }
      res.writeHead(206, {
        'Content-Type': 'video/mp4', 'Content-Length': end - start + 1,
        'Content-Range': `bytes ${start}-${end}/${total}`, 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-store',
      });
      fs.createReadStream(VIDEO, { start, end }).pipe(res);
      return;
    }
    res.writeHead(200, { 'Content-Type': 'video/mp4', 'Content-Length': total, 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-store' });
    fs.createReadStream(VIDEO).pipe(res);
    return;
  }
  if (!/^\/autowatch-[a-z-]+\.html$/.test(urlPath)) { res.writeHead(404); res.end('not found'); return; }
  const file = path.join(__dirname, path.basename(urlPath));
  if (!fs.existsSync(file)) { res.writeHead(404); res.end('not found'); return; }
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(fs.readFileSync(file));
});
await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
const httpPort = server.address().port;

const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'cq-autowatch-regression-'));
const proc = spawn(EDGE, [
  '--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`,
  '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--mute-audio', '--window-size=1400,1000',
  '--autoplay-policy=no-user-gesture-required',
  '--disable-site-isolation-trials', '--disable-features=IsolateOrigins,site-per-process',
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
    } catch { /* browser not ready */ }
  }
  if (!wsUrl) throw new Error('无法获取 Edge 的 CDP 页面目标');

  ws = new WebSocket(wsUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let seq = 0;
  const pending = new Map();
  const contexts = new Map();
  const browserLogs = [];
  ws.onmessage = ev => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
    else if (m.method === 'Runtime.executionContextCreated') contexts.set(m.params.context.id, m.params.context);
    else if (m.method === 'Runtime.executionContextDestroyed') contexts.delete(m.params.executionContextId);
    else if (m.method === 'Runtime.executionContextsCleared') contexts.clear();
    else if (m.method === 'Runtime.exceptionThrown') browserLogs.push('exception: ' + JSON.stringify(m.params.exceptionDetails).slice(0, 500));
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
  const waitFor = async (fn, ms = 12000, step = 200) => {
    const start = Date.now();
    let last;
    while (Date.now() - start < ms) {
      try { last = await fn(); if (last && last.ok) return last; } catch { /* page/context switching */ }
      await sleep(step);
    }
    return last || { ok: false };
  };

  await send('Page.enable');
  await send('Runtime.enable');

  const TOP_EXPR = search => `(() => { try { return window.top === window && typeof CQ === 'object' && !!CQ.autoWatch && typeof CQ.autoWatch.start === 'function' && document.readyState === 'complete' && location.search === ${JSON.stringify(search)}; } catch (e) { return false; } })()`;
  const CHILD_EXPR = name => `(() => { try { return window.top !== window && typeof CQ === 'object' && !!CQ.autoWatch && location.search === ${JSON.stringify('?name=' + name)}; } catch (e) { return false; } })()`;

  async function locate(search, childNames) {
    let top = null; const kids = {};
    for (let i = 0; i < 100; i++) {
      for (const c of Array.from(contexts.values())) {
        try {
          if (!top && await evaluate(TOP_EXPR(search), c.id)) { top = c.id; continue; }
          if (!top) continue;
          for (const n of childNames) if (!kids[n] && await evaluate(CHILD_EXPR(n), c.id)) kids[n] = c.id;
        } catch { /* context may be gone */ }
      }
      if (top && childNames.every(n => kids[n])) break;
      await sleep(200);
    }
    if (!top || !childNames.every(n => kids[n])) {
      const info = Array.from(contexts.values()).map(c => ({ origin: c.origin, name: c.name }));
      throw new Error(`未找到扩展隔离上下文 top=${top} kids=${JSON.stringify(kids)} :: ${JSON.stringify(info).slice(0, 1400)}`);
    }
    return { top, kids };
  }
  let lastTop = null;
  async function goto(pathAndSearch, childNames, readyExpr, keepIntent = false) {
    contexts.clear();
    if (!keepIntent && lastTop) {
      // 用例之间默认复位“开课意图”，避免上一场景完成后的自动续跑影响下一场景的初始状态
      try { await evaluate(`chrome.runtime.sendMessage({ type: CQ.MSG.AUTO_INTENT_SET, armed: false }).then(r => !!r)`, lastTop); } catch { /* context gone */ }
    }
    await send('Page.navigate', { url: `http://mooc1.chaoxing.com:${httpPort}${pathAndSearch}` });
    const found = await locate(pathAndSearch.slice(pathAndSearch.indexOf('?')), childNames);
    lastTop = found.top;
    return found;
  }
  const cfgBase = {
    masterEnabled: true, autoWatch: true, autoWatchSpeed: 2, autoWatchDoc: true, autoWatchNext: false,
    smartShow: true, unlockPaste: false, autoDetect: true, autoAnswer: false, previewFirst: true,
    enableCache: false, verifyAnswers: false, includeImages: false, autoSubmit: false, autoNext: false,
    blockHint: false, blockedSites: [], provider: 'openai', baseUrl: 'https://api.deepseek.com/v1', apiKey: '',
    model: 'deepseek-chat', temperature: 0.2, maxTokens: 2048, timeoutMs: 30000, batchSize: 5,
    requestDelayMs: 800, minConfidence: 0,
  };
  const setCfg = (top, patch) => evaluate(`(async () => { await chrome.storage.local.set({ cqConfig: ${JSON.stringify({ ...cfgBase, ...patch })} }); return true; })()`, top);
  const panelExpr = `JSON.stringify((() => {
    const h = document.getElementById('cq-ai-panel-host');
    if (!h || !h.shadowRoot) return { mounted: false };
    const sh = h.shadowRoot; const b = sh.querySelector('[data-auto]'); const t = sh.querySelector('[data-autotext]');
    return { mounted: true, btn: b ? b.textContent.trim() : '', running: b ? b.classList.contains('running') : false, text: t ? t.textContent.trim() : '' };
  })())`;
  const getPanel = async top => JSON.parse(await evaluate(panelExpr, top));
  const clickAuto = top => evaluate(`(() => { const h = document.getElementById('cq-ai-panel-host'); if (!h || !h.shadowRoot) return false; const b = h.shadowRoot.querySelector('[data-cmd="autowatch"]'); if (!b) return false; b.click(); return true; })()`, top);
  const getStatus = async top => JSON.parse(await evaluate(`JSON.stringify(CQ.autoWatch.status())`, top));

  /* -------------------- 场景 1：iframe 视频 + iframe 文档 + 跳过已完成 -------------------- */
  let { top, kids } = await goto('/autowatch-top.html?run=full', ['done', 'video', 'doc']);
  ok('顶层及 3 个 iframe 均注入自动看课模块', !!top && !!kids.done && !!kids.video && !!kids.doc);
  const offResult = JSON.parse(await evaluate(`CQ.autoWatch.start().then(r => JSON.stringify(r))`, top));
  ok('默认关闭 autoWatch 时 start() 拒绝启动并返回 auto-off', offResult && offResult.ok === false && offResult.reason === 'auto-off', JSON.stringify(offResult).slice(0, 300));
  await setCfg(top, { autoWatch: true, autoWatchSpeed: 2 });
  await sleep(500);
  const taskList = JSON.parse(await evaluate(`JSON.stringify(CQ.autoWatch.taskList())`, top));
  ok('任务发现只列出 2 个待完成项，已完成视频被跳过', taskList.length === 2 && taskList[0].kind === 'video' && taskList[1].kind === 'doc' && taskList.every(t => !t.local), JSON.stringify(taskList).slice(0, 700));
  const p0 = await new Promise(async resolve => {
    let last;
    for (let i = 0; i < 40; i++) { last = await getPanel(top); if (last.mounted) break; await sleep(250); }
    resolve(last || { mounted: false });
  });
  ok('答题悬浮窗已挂载并显示「▶ 自动看课」按钮', p0.mounted === true && p0.btn === '▶ 自动看课' && p0.text === '自动看课未开始' && p0.running === false, JSON.stringify(p0));
  const clicked = await clickAuto(top);
  ok('点击悬浮窗「▶ 自动看课」已派发', clicked === true);
  // 运行中修改设置页倍速：应立即作用于当前视频，并由心跳保持到播放结束
  let midRate = 0;
  for (let i = 0; i < 50; i++) {
    const vr = JSON.parse(await evaluate(`JSON.stringify((() => { const v = document.querySelector('video'); return v ? { rate: v.playbackRate, paused: v.paused, ended: v.ended } : null; })())`, kids.video));
    if (vr && vr.rate > 0.01 && !vr.paused && !vr.ended) {
      await setCfg(top, { autoWatchSpeed: 1.5 });
      for (let j = 0; j < 20; j++) {
        await sleep(80);
        const vr2 = JSON.parse(await evaluate(`JSON.stringify((() => { const v = document.querySelector('video'); return v ? { rate: v.playbackRate, ended: v.ended } : null; })())`, kids.video));
        if (vr2 && Math.abs(vr2.rate - 1.5) < 0.01 && !vr2.ended) { midRate = vr2.rate; break; }
      }
      break;
    }
    await sleep(60);
  }
  ok('运行中改设置页倍速为 1.5×：无需重启，当前 iframe 视频的 playbackRate 立即变为 1.5', Math.abs(midRate - 1.5) < 0.01, String(midRate));
  const history = [];
  let finalSt = null;
  for (let i = 0; i < 120; i++) {
    await sleep(120);
    let st; try { st = await getStatus(top); } catch { continue; }
    history.push({ active: st.active, status: st.status, finished: st.finished, total: st.total, current: st.current, kind: st.kind, message: st.message });
    finalSt = st;
    if (st.status === 'done') break;
  }
  const sawActive = history.some(s => s.active && s.total === 2);
  ok('自动看课进入运行状态，进度面板显示 2 个任务', sawActive, JSON.stringify(history.slice(0, 8)).slice(0, 1200));
  ok('自动看课最终状态 done，2/2 任务均完成', finalSt && finalSt.status === 'done' && finalSt.active === false && finalSt.finished === 2 && finalSt.total === 2 && finalSt.tasks && finalSt.tasks.every(t => t.done && !t.failed), JSON.stringify(finalSt).slice(0, 1200));

  const videoStateExpr = `JSON.stringify((() => { const v = document.querySelector('video'); if (!v) return { missing: true }; return { events: JSON.parse(v.dataset.testEvents || '[]'), paused: v.paused, ended: v.ended, rate: v.playbackRate, muted: v.muted, ct: v.currentTime, dur: v.duration }; })())`;
  let vState = JSON.parse(await evaluate(videoStateExpr, kids.video));
  for (let i = 0; i < 15 && !(vState.events || []).some(e => e.name === 'ended'); i++) { await sleep(100); vState = JSON.parse(await evaluate(videoStateExpr, kids.video)); }
  const playEv = (vState.events || []).filter(e => e.name === 'playing' || e.name === 'play');
  ok('iframe 视频自动静音播放：启动时 2×，运行中改为 1.5× 后保持到结束', playEv.length > 0 && playEv.every(e => e.muted === true) && Math.abs(playEv[0].rate - 2) < 0.01 && Math.abs(midRate - 1.5) < 0.01 && Math.abs(vState.rate - 1.5) < 0.01 && vState.muted === true, JSON.stringify(vState).slice(0, 1200));
  ok('iframe 视频自然播放到结束（ended=true，有 ended 事件）', vState.ended === true && (vState.events || []).some(e => e.name === 'ended'), JSON.stringify(vState).slice(-700));
  const doneState = JSON.parse(await evaluate(`JSON.stringify({ events: JSON.parse((document.querySelector('video') && document.querySelector('video').dataset.testEvents) || '[]') })`, kids.done));
  ok('已完成的视频 iframe 未被触发自动播放（无 play/playing 事件）', (doneState.events || []).every(e => e.name !== 'play' && e.name !== 'playing'), JSON.stringify(doneState).slice(0, 500));

  const docState = JSON.parse(await evaluate(`JSON.stringify((() => { const a = document.querySelector('.page.active'); return { log: JSON.parse(document.body.dataset.testLog || '[]'), page: a ? Number(a.dataset.page) : 0, btnDisabled: document.getElementById('prevNextFocusNext').classList.contains('disabled') }; })())`, kids.doc));
  ok('iframe 文档自动点「下一页」从第 1 页到第 3 页并在最后一页停止', (docState.log || []).length === 2 && docState.log[0].page === 2 && docState.log[1].page === 3 && docState.page === 3 && docState.btnDisabled === true, JSON.stringify(docState).slice(0, 700));

  const pFinal = await new Promise(async resolve => {
    let last;
    for (let i = 0; i < 25; i++) { last = await getPanel(top); if (/已完成/.test(last.text || '') && !last.running) break; await sleep(200); }
    resolve(last || { mounted: false });
  });
  ok('完成后悬浮窗恢复「▶ 自动看课」并显示完成提示', pFinal.btn === '▶ 自动看课' && pFinal.running === false && /本页自动看课已完成/.test(pFinal.text || ''), JSON.stringify(pFinal));

  /* -------------------- 场景 2：播放中停止 -------------------- */
  ({ top, kids } = await goto('/autowatch-top.html?run=stop', ['done', 'video', 'doc']));
  await setCfg(top, { autoWatch: true, autoWatchSpeed: 1 });
  await sleep(500);
  for (let i = 0; i < 40; i++) { const p = await getPanel(top); if (p.mounted) break; await sleep(200); }
  ok('停止场景：点击自动看课启动', await clickAuto(top) === true);
  const playing = await waitFor(async () => {
    const s = JSON.parse(await evaluate(videoStateExpr, kids.video));
    return { ok: (s.events || []).some(e => e.name === 'playing') && s.paused === false, s };
  }, 8000, 120);
  ok('停止场景：iframe 视频开始播放', playing.ok === true, JSON.stringify(playing.s || {}).slice(0, 500));
  ok('停止场景：再次点击悬浮窗按钮（■ 停止看课）', await clickAuto(top) === true);
  let pStopped = null, vStopped = null;
  for (let i = 0; i < 30; i++) {
    await sleep(150);
    pStopped = await getPanel(top);
    vStopped = JSON.parse(await evaluate(videoStateExpr, kids.video));
    if (/已暂停自动看课/.test(pStopped.text || '') && vStopped.paused === true) break;
  }
  ok('停止后悬浮窗恢复按钮并显示「已暂停自动看课」', pStopped.btn === '▶ 自动看课' && pStopped.running === false && /已暂停自动看课/.test(pStopped.text || ''), JSON.stringify(pStopped));
  ok('停止后 iframe 视频被暂停且尚未播完', vStopped.paused === true && vStopped.ended === false && vStopped.ct < 4.5, JSON.stringify(vStopped).slice(0, 700));
  await sleep(1500);
  const afterStop = JSON.parse(await evaluate(videoStateExpr, kids.video));
  const stAfter = await getStatus(top);
  ok('停止后 1.5 秒内不会继续播放或误报完成', afterStop.paused === true && afterStop.ended === false && stAfter.status !== 'done', JSON.stringify({ afterStop, stAfter }).slice(0, 500));
  const intentAfterStop = JSON.parse(await evaluate(`chrome.runtime.sendMessage({ type: CQ.MSG.AUTO_INTENT_GET }).then(r => JSON.stringify(r))`, top));
  ok('手动点「停止看课」后当前标签页的开课意图已清除，后续换页不会误自动开始', intentAfterStop && intentAfterStop.ok === true && intentAfterStop.armed === false, JSON.stringify(intentAfterStop));

  /* -------------------- 场景 3：顶层内联视频 -------------------- */
  ({ top, kids } = await goto('/autowatch-inline.html?run=inline', []));
  await setCfg(top, { autoWatch: true, autoWatchSpeed: 2 });
  await sleep(500);
  for (let i = 0; i < 40; i++) { const p = await getPanel(top); if (p.mounted) break; await sleep(200); }
  const inlineTasks = JSON.parse(await evaluate(`JSON.stringify(CQ.autoWatch.taskList())`, top));
  ok('顶层内联视频被识别为本地视频任务', inlineTasks.length === 1 && inlineTasks[0].kind === 'video' && inlineTasks[0].local === true, JSON.stringify(inlineTasks).slice(0, 500));
  ok('内联视频场景：点击启动', await clickAuto(top) === true);
  let inlineSt = null;
  for (let i = 0; i < 100; i++) { await sleep(120); try { inlineSt = await getStatus(top); } catch {} if (inlineSt && inlineSt.status === 'done') break; }
  const inlineV = JSON.parse(await evaluate(videoStateExpr, top));
  ok('顶层内联视频自动静音 2× 播放到结束并完成任务', inlineSt && inlineSt.status === 'done' && inlineSt.finished === 1 && inlineSt.total === 1 && inlineV.ended === true && (inlineV.events || []).some(e => e.name === 'playing' && e.muted === true && Math.abs(e.rate - 2) < 0.01), JSON.stringify({ inlineSt, inlineV: { paused: inlineV.paused, ended: inlineV.ended, rate: inlineV.rate, muted: inlineV.muted, ev: inlineV.events.slice(0, 12) } }).slice(0, 1500));

  /* -------------------- 场景 4：视频 iframe 无媒体，空闲超时应跳过而不是卡死 -------------------- */
  ({ top, kids } = await goto('/autowatch-timeout.html?run=timeout', ['empty']));
  await setCfg(top, { autoWatch: true, autoWatchSpeed: 2, autoWatchIdleMs: 2000 });
  await sleep(500);
  for (let i = 0; i < 40; i++) { const p = await getPanel(top); if (p.mounted) break; await sleep(200); }
  ok('超时场景：点击启动', await clickAuto(top) === true);
  let timeoutSt = null;
  for (let i = 0; i < 120; i++) { await sleep(120); try { timeoutSt = await getStatus(top); } catch {} if (timeoutSt && timeoutSt.status === 'done') break; }
  const timeoutTask = timeoutSt && timeoutSt.tasks && timeoutSt.tasks[0];
  ok('空视频 iframe 在空闲超时后标记失败并结束，不卡住队列', timeoutSt && timeoutSt.status === 'failed' && timeoutSt.active === false && timeoutSt.total === 1 && timeoutSt.finished === 0 && timeoutSt.failed === 1 && timeoutTask && timeoutTask.failed === true && timeoutTask.done === true && timeoutTask.state === '处理失败', JSON.stringify(timeoutSt).slice(0, 1200));
  let timeoutPanel = null;
  for (let i = 0; i < 20; i++) { timeoutPanel = await getPanel(top); if (/未完成/.test(timeoutPanel.text || '')) break; await sleep(150); }
  ok('失败时悬浮窗不再显示已完成，而是提示自动看课未完成', timeoutPanel && timeoutPanel.btn === '▶ 自动看课' && timeoutPanel.running === false && /未完成/.test(timeoutPanel.text || '') && !/已完成/.test(timeoutPanel.text || ''), JSON.stringify(timeoutPanel));

  /* -------------------- 场景 5：真实站点的两层 iframe 嵌套 + 否定状态文字 -------------------- */
  ({ top, kids } = await goto('/autowatch-nested.html?run=nested', ['mid', 'nplayer']));
  ok('嵌套场景：顶层、内容中间帧、播放器帧均注入自动看课模块', !!top && !!kids.mid && !!kids.nplayer);
  await setCfg(top, { autoWatch: true, autoWatchSpeed: 2 });
  await sleep(500);
  for (let i = 0; i < 40; i++) { const p = await getPanel(top); if (p.mounted) break; await sleep(200); }
  ok('嵌套场景：点击自动看课启动', await clickAuto(top) === true);
  let nestedSt = null, nestedHistory = [];
  for (let i = 0; i < 180; i++) {
    await sleep(120);
    try { nestedSt = await getStatus(top); } catch { continue; }
    nestedHistory.push({ active: nestedSt.active, status: nestedSt.status, total: nestedSt.total, finished: nestedSt.finished, msg: nestedSt.message });
    if (nestedSt && nestedSt.status === 'done') break;
  }
  const nestedV = JSON.parse(await evaluate(videoStateExpr, kids.nplayer));
  const nestedPlay = (nestedV.events || []).filter(e => e.name === 'playing' || e.name === 'play');
  ok('嵌套场景：发现中间帧里的未完成任务（总共 1 个，不把未完成误判为完成）', nestedSt && nestedSt.total === 1 && nestedSt.status === 'done' && nestedSt.finished === 1 && nestedSt.failed === 0 && nestedSt.tasks && nestedSt.tasks[0].kind === 'video', JSON.stringify({ nestedSt, early: nestedHistory.slice(0, 4) }).slice(0, 1500));
  ok('嵌套场景：中间帧把播放指令转发给播放器帧，视频静音 2× 播放到结束', nestedPlay.length > 0 && nestedPlay.every(e => e.muted === true && Math.abs(e.rate - 2) < 0.01) && nestedV.ended === true && (nestedV.events || []).some(e => e.name === 'ended'), JSON.stringify(nestedV).slice(-900));
  let nestedPanel = null;
  for (let i = 0; i < 25; i++) { nestedPanel = await getPanel(top); if (/已完成/.test(nestedPanel.text || '') && !nestedPanel.running) break; await sleep(150); }
  ok('嵌套场景：顶层悬浮窗显示本页自动看课已完成 1/1', nestedPanel && nestedPanel.running === false && /已完成（1\/1）/.test(nestedPanel.text || ''), JSON.stringify(nestedPanel));

  /* -------------------- 场景 6：进入页面时视频就停在结尾（不能一上来报完成） -------------------- */
  ({ top, kids } = await goto('/autowatch-ended.html?run=ended', []));
  let endedPre = await waitFor(async () => { const s = JSON.parse(await evaluate(videoStateExpr, top)); return { ok: s.ended === true, s }; }, 7000, 150);
  const preVideo = endedPre.s || { events: [] };
  ok('初始样本已停在结尾，且此刻没有任何 play/playing 事件', endedPre.ok === true && (preVideo.events || []).every(e => e.name !== 'play' && e.name !== 'playing'), JSON.stringify(preVideo).slice(0, 900));
  await setCfg(top, { autoWatch: true, autoWatchSpeed: 2 });
  await sleep(500);
  for (let i = 0; i < 40; i++) { const p = await getPanel(top); if (p.mounted) break; await sleep(200); }
  ok('结尾场景：点击自动看课启动', await clickAuto(top) === true);
  let endedSt = null, sawReplay = false, endedHistory = [];
  for (let i = 0; i < 190; i++) {
    await sleep(120);
    try { endedSt = await getStatus(top); } catch { continue; }
    if (/从头重播/.test(endedSt.message || '')) sawReplay = true;
    endedHistory.push({ active: endedSt.active, status: endedSt.status, finished: endedSt.finished, msg: endedSt.message });
    if (endedSt && (endedSt.status === 'done' || endedSt.status === 'failed')) break;
  }
  const endedPost = JSON.parse(await evaluate(videoStateExpr, top));
  const preLastAt = Math.max(0, ...(preVideo.events || []).map(e => Number(e.at) || 0));
  const postPlaying = (endedPost.events || []).filter(e => e.name === 'playing' && e.at > preLastAt + 1);
  const rewound = (endedPost.events || []).some(e => e.name === 'seeking' && e.at > preLastAt + 1 && e.currentTime === 0);
  ok('停在结尾的未完成任务：检测到本次并未播放→从头重播→2× 播放到结束→1/1 完成', rewound && endedSt && endedSt.status === 'done' && endedSt.finished === 1 && endedSt.total === 1 && endedPost.ended === true && postPlaying.length > 0 && postPlaying.every(e => e.muted === true && Math.abs(e.rate - 2) < 0.01), JSON.stringify({ rewound, endedSt, events: (endedPost.events || []).slice(-8) }).slice(0, 1800));

  /* -------------------- 场景 7：顶层自身是分页文档阅读器；正文出现「任务点未完成」不得提前报完成 -------------------- */
  let docTop = (await goto('/autowatch-doc.html?run=topdoc', [])).top;
  await setCfg(docTop, { autoWatch: true, autoWatchDoc: true, autoWatchSpeed: 2 });
  await sleep(500);
  for (let i = 0; i < 40; i++) { const p = await getPanel(docTop); if (p.mounted) break; await sleep(200); }
  ok('顶层文档场景：点击自动看课启动', await clickAuto(docTop) === true);
  let topDocSt = null, topDocSeenEarly = false;
  for (let i = 0; i < 110; i++) {
    await sleep(150);
    try { topDocSt = await getStatus(docTop); } catch { continue; }
    const pageNow = JSON.parse(await evaluate(`JSON.stringify((() => { const a = document.querySelector('.page.active'); return a ? Number(a.dataset.page) : 0; })())`, docTop));
    if (topDocSt && (topDocSt.status === 'done' || topDocSt.status === 'failed') && pageNow < 3) topDocSeenEarly = true;
    if (topDocSt && (topDocSt.status === 'done' || topDocSt.status === 'failed')) break;
  }
  const topDocPage = JSON.parse(await evaluate(`JSON.stringify((() => { const a = document.querySelector('.page.active'); return a ? Number(a.dataset.page) : 0; })())`, docTop));
  ok('顶层文档：正文有「任务点未完成」时不提前报完成，依次翻到最后一页后才 1/1 成功', topDocSeenEarly === false && topDocPage === 3 && topDocSt && topDocSt.status === 'done' && topDocSt.finished === 1 && topDocSt.total === 1, JSON.stringify({ topDocPage, topDocSeenEarly, topDocSt }).slice(0, 1200));

  /* -------------------- 场景 8：自动看课开着时用户手动换页 → 同标签页重新识别并自动开始 -------------------- */
  const manualNav = await goto('/autowatch-inline.html?run=manual-nav', [], undefined, true);
  let manualSt = null, sawManualActive = false;
  for (let i = 0; i < 150; i++) {
    await sleep(120);
    try { manualSt = await getStatus(manualNav.top); } catch { continue; }
    if (manualSt && manualSt.active) sawManualActive = true;
    if (manualSt && (manualSt.status === 'done' || manualSt.status === 'failed')) break;
  }
  const manualPanel = await getPanel(manualNav.top);
  ok('手动切换页面（未点自动看课按钮）：同标签页保留开课意图，重新检测题目并自动开始直到 1/1 完成', sawManualActive && manualSt && manualSt.status === 'done' && manualSt.finished === 1 && manualSt.total === 1 && /已完成（1\/1）/.test(manualPanel.text || ''), JSON.stringify({ sawManualActive, manualSt, manualPanel }).slice(0, 1400));

  /* -------------------- 场景 9：学习通式的同页内换章（history.pushState + 内容区与任务 iframe 被替换，顶层不刷新） -------------------- */
  // 场景 8 结束时该标签页仍处于已完成、意图保留的状态。模拟用户点左侧目录：
  // 顶层文档/扩展脚本不重新加载，只有 URL、正文 DOM 和任务 iframe 被站点替换成另一节。
  const oldStartedAt = manualSt.startedAt;
  await evaluate(`(() => {
    history.pushState({ run: 'spa2' }, '', '/autowatch-inline.html?run=spa2');
    // 真实站点先改地址，旧章节正文还会停留一段时间，随后 AJAX 才替换成新内容。
    setTimeout(() => {
      document.querySelector('.chapter_item').innerHTML = '<h1 class="chapter_title">新章节：手动从目录切换（SPA）</h1><div class="ans-cc" data-jobid="job-spa2"><span class="ans-job-icon pending">待完成</span><iframe id="frame-spa2" src="/autowatch-video.html?name=spa2" module="video" data="video" title="新章节待完成视频"></iframe></div>';
    }, 1600);
    return location.search;
  })()`, manualNav.top);
  // 地址先变、旧正文还在的这 1.6 秒窗口里：不能重播旧章节任务，应该提示正在等待新章节。
  let waitingSeen = false, staleRestart = false;
  for (let i = 0; i < 12; i++) {
    await sleep(100);
    const st = await getStatus(manualNav.top).catch(() => null);
    const p = await getPanel(manualNav.top).catch(() => null);
    if (st && st.active) staleRestart = true;
    if (p && /等待新章节/.test(p.text || '')) waitingSeen = true;
  }
  ok('换章地址已变但旧正文未替换：不重播旧任务，悬浮窗提示等待新章节', waitingSeen && staleRestart === false, JSON.stringify({ waitingSeen, staleRestart }));
  const spa = await locate('?run=spa2', ['spa2']);
  let spaSt = null, sawSpaActive = false;
  for (let i = 0; i < 170; i++) {
    await sleep(120);
    try { spaSt = await getStatus(spa.top); } catch { continue; }
    if (spaSt && spaSt.startedAt !== oldStartedAt && spaSt.active) sawSpaActive = true;
    if (spaSt && spaSt.startedAt !== oldStartedAt && (spaSt.status === 'done' || spaSt.status === 'failed')) break;
  }
  const spaPanel = await getPanel(spa.top);
  let spaVideo = null; try { spaVideo = JSON.parse(await evaluate(videoStateExpr, spa.kids.spa2)); } catch { /* child may still be loading */ }
  ok('手动在目录换章（顶层不刷新、仅 pushState + DOM 替换）：重新发现新 iframe 任务并自动完成 1/1', sawSpaActive && spaSt && spaSt.startedAt !== oldStartedAt && spaSt.status === 'done' && spaSt.finished === 1 && spaSt.total === 1 && spaVideo && spaVideo.ended === true && /已完成（1\/1）/.test(spaPanel.text || ''), JSON.stringify({ oldStartedAt, sawSpaActive, spaSt, spaVideo, spaPanel }).slice(0, 1800));
} finally {
  try { if (ws) ws.close(); } catch { /* ignore */ }
  try { proc.kill(); } catch { /* ignore */ }
  try { if (proc.pid) spawnSync('taskkill', ['/PID', String(proc.pid), '/T', '/F'], { stdio: 'ignore' }); } catch { /* ignore */ }
  try { server.close(); } catch { /* ignore */ }
  await sleep(500);
  try { fs.rmSync(profile, { recursive: true, force: true }); } catch { /* ignore */ }
}

console.log(failed ? `\n${failed} FAILED` : '\nAUTOWATCH REGRESSION ALL PASS');
process.exit(failed ? 1 : 0);
