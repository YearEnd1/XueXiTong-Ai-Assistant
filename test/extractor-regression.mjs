/* 章节测验识别回归测试：node test/extractor-regression.mjs
 * 依赖本机 Microsoft Edge（或通过 EDGE_PATH 指定路径），不联网。
 * 使用 test/extractor-regression.html 中合成的新版学习通测验 DOM，
 * 覆盖：外层强特征容器标记、无原生 input 的语义选项行、英文/全角括号开头选项、前缀剥离。 */
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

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

const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'cq-extractor-regression-'));
const proc = spawn(EDGE, [
  '--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`,
  '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--window-size=1280,900', 'about:blank',
], { stdio: 'ignore' });

let ws = null;
let failed = 0;
const ok = (name, cond, extra) => {
  if (cond) console.log('PASS ' + name);
  else { failed++; console.log('FAIL ' + name + (extra ? ' -> ' + extra : '')); }
};

try {
  // --remote-debugging-port=0 时，浏览器把实际端口写入 profile/DevToolsActivePort
  const portFile = path.join(profile, 'DevToolsActivePort');
  let wsUrl = '';
  for (let i = 0; i < 100 && !wsUrl; i++) {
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
  ws.onmessage = ev => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
  };
  const send = (method, params = {}) => new Promise((res, rej) => {
    const id = ++seq;
    pending.set(id, res);
    ws.send(JSON.stringify({ id, method, params }));
    setTimeout(() => { if (pending.delete(id)) rej(new Error('CDP 超时: ' + method)); }, 10000);
  });
  const evaluate = async expr => {
    const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
    if (r.result?.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 1200));
    return r.result?.result?.value;
  };

  await send('Page.enable');
  await send('Runtime.enable');
  await send('Emulation.setScriptExecutionDisabled', { value: true });
  await send('Page.navigate', { url: pathToFileURL(path.join(__dirname, 'extractor-regression.html')).href });
  await sleep(1500);
  for (const f of ['common/constants.js', 'common/util.js', 'content/extractor.js']) {
    await evaluate(fs.readFileSync(path.join(root, 'src', f), 'utf8'));
  }
  const raw = await evaluate(`JSON.stringify(CQ.extractor.scan(document).questions.map(q => ({
    index: q.index, type: q.type,
    options: q.options.map(o => ({ key: o.key, label: o.label })),
  })))`);
  const qs = JSON.parse(raw || '[]');

  ok('识别出全部 4 题（无漏题/无重复）', qs.length === 4, 'got ' + qs.length);
  ok('题型判断正确', qs.map(q => q.type).join(',') === 'multiple,multiple,single,judge', qs.map(q => q.type).join(','));
  ok('各题选项数量正确', qs.map(q => q.options.length).join(',') === '5,5,4,2', qs.map(q => q.options.length).join(','));
  ok('各题选项键完整', qs.map(q => q.options.map(o => o.key).join('')).join('|') === 'ABCDE|ABCDE|ABCD|AB',
    qs.map(q => q.options.map(o => o.key).join('')).join('|'));

  const expect = [
    ['Unicode字符集兼容ASCII字符集', 'Unicode字符集不包括ASCII字符集中的字符', 'ASCII字符集可以表示中文字符', 'Unicode字符集可以表示全球几乎所有字符', 'ASCII字符集主要用于英文字符的编码'],
    ['图像信息的数字化过程包括采样、量化和编码三个步骤', '图像信息的数字化只能通过RGB颜色模型实现', 'JPEG是一种常见的数字图像文件格式', '图像信息可以被数字化并存储为数字图像文件', '量化决定了图像的颜色深度'],
    ['（10000000）2', '（01000001）2', '（01111111）2', '（11111111）2'],
    ['对', '错'],
  ];
  for (let i = 0; i < expect.length; i++) {
    const got = (qs[i]?.options || []).map(o => o.label);
    ok(`第 ${i + 1} 题选项文本完整且已剥离 "A" 前缀`, JSON.stringify(got) === JSON.stringify(expect[i]), JSON.stringify(got));
  }
  ok('没有选项残留行首字母前缀', qs.every(q => q.options.every(o => !/^[A-H](?:\s|$)/.test(o.label))));
} catch (err) {
  failed++;
  console.error('FAIL 测试执行异常: ' + (err && err.stack || err));
} finally {
  try { ws?.close(); } catch {}
  try { proc.kill(); } catch {}
  if (process.platform === 'win32' && proc.pid) {
    try { spawnSync('taskkill', ['/pid', String(proc.pid), '/T', '/F'], { stdio: 'ignore' }); } catch {}
  }
  await sleep(600);
  try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 8, retryDelay: 200 }); } catch {}
}

if (failed) process.exit(1);
console.log('EXTRACTOR REGRESSION ALL PASS');
process.exit(0);
