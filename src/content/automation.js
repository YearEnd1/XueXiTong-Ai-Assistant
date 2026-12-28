/* 学习通AI助手  自动看课（视频 / 文档 PPT）
 * 只在用户点击「自动看课」后启动。顶层负责发现任务点、按顺序调度；任务所在 iframe
 * 收到 postMessage 后自行播放视频或翻阅文档，完成后回报顶层。全程事件驱动 + 低频健康
 * 检查；不滚动无关 DOM，不轮询整页文本，不注入远程脚本。所有进度均来自当前浏览器正常
 * 播放/阅读，不绕过平台的任务点校验。 */
(function (root) {
  'use strict';
  const CQ = (root.CQ = root.CQ || {});
  const A = (CQ.autoWatch = CQ.autoWatch || {});
  if (A.__installed) return;
  A.__installed = true;

  const CARD = '.ans-cc, .ans-attach-ct, .ans-job-icon, .ans-attach-list, .work-attachment, .course-attachment';
  const NEXT_SELECTORS = ['#prevNextFocusNext', '.jb_btn.jb_btn_92.fs14.next', 'a#next', '.prev_next.next', '.next', '.nodeItem.r'];
  /* 每个文档一个路由标识。真实学习通的「任务点卡片」常在顶层下方的内容 iframe 里，
   * 视频播放器又是卡片里的第二层 iframe；顶层不能只扫自己的 document.querySelectorAll('iframe')。
   * 因此由顶层向下广播发现请求，真正持有任务卡片的帧回报任务并作为 owner 转发播放指令。 */
  const MY_KEY = 'f' + Math.random().toString(36).slice(2, 9) + Date.now().toString(36);
  const frameRefs = new Map();
  const frameKeys = new WeakMap();
  let frameSeq = 0;
  let discover = null;
  let startToken = 0;
  let starting = false;
  let session = null;
  let heartbeat = 0;
  let docTimer = 0;
  let watchdog = 0;
  let docStall = 0;
  let lastDocSig = '';
  let lastProgressSave = 0;
  let lastProgressText = '';
  let autoIntentArmed = false;
  let pageWatchTimer = 0;
  let lastPageKey = '';
  let pageContentStamp = '';
  let routeWaiting = false;
  let routeWaitTimer = 0;
  let nextChapterTimer = 0;

  function isTop() { try { return window.top === window; } catch (e) { return false; } }
  function alive() { return !!(session && session.active); }
  function toast(text) { try { if (isTop() && chrome && chrome.runtime && chrome.runtime.sendMessage) chrome.runtime.sendMessage({ type: CQ.MSG.TOAST, text, ms: 3500 }).catch(() => {}); } catch (e) {} }
  function frameTag() { return String(location.href || '').slice(0, 140); }
  function postTopTask(task) {
    const payload = { source: 'cq-auto', type: 'task', task };
    try { let w = window; while (w && w.parent && w.parent !== w) { w = w.parent; if (!w) break; w.postMessage(payload, '*'); } } catch (e) {}
  }
  function broadcastDown(msg) {
    let sent = 0;
    let fs;
    try { fs = window.frames; } catch (e) { return 0; }
    for (let i = 0; i < fs.length; i++) {
      try { const w = fs[i]; if (w) { w.postMessage(msg, '*'); sent++; } } catch (e) {}
    }
    return sent;
  }
  function routeToOwner(owner, payload) {
    if (!owner || owner === MY_KEY) return false;
    return broadcastDown({ source: 'cq-auto', type: 'route', target: owner, payload }) > 0;
  }
  function getVisible(el) {
    if (!el || el.nodeType !== 1 || !el.isConnected) return false;
    try {
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden' || cs.visibility === 'collapse') return false;
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    } catch (e) { return false; }
  }
  function textOf(el) { try { return (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim(); } catch (e) { return ''; } }
  function msgText(el) { const t = textOf(el); return t.length > 130 ? t.slice(0, 100) + '…' + t.slice(-24) : t; }
  function safeSend(msg) { try { if (chrome && chrome.runtime && chrome.runtime.id) { const p = chrome.runtime.sendMessage(msg); if (p && p.catch) p.catch(() => {}); } } catch (e) {} }

  function publicStatus() {
    if (!session) return { active: false, status: 'idle', message: '' };
    return {
      active: !!session.active, status: session.status, startedAt: session.startedAt,
      tasks: (session.tasks || []).map(t => ({ id: t.id, kind: t.kind, title: t.title, done: !!t.done, failed: !!t.failed, state: t.failed ? '处理失败' : (t.done ? '已完成' : (t.state || '')) })),
      current: session.current || '', kind: session.kind || '', title: session.title || '',
      speed: session.speed, message: session.message || '', finished: session.finished || 0,
      failed: (session.tasks || []).filter(t => t.failed).length,
      total: (session.tasks || []).length, nextEnabled: !!session.nextEnabled
    };
  }
  function persist(force) {
    if (!session) return;
    const now = Date.now();
    if (!force && now - lastProgressSave < 700) return;
    lastProgressSave = now;
    session.updatedAt = now;
    try { if (chrome && chrome.storage && chrome.storage.session) chrome.storage.session.set({ cqAutoSession: publicStatus() }); } catch (e) {}
  }
  function progress(text, force) {
    if (!session) return;
    text = String(text || '').slice(0, 180);
    if (text && text !== lastProgressText) {
      lastProgressText = text; session.message = text; session.updatedAt = Date.now();
      if (isTop()) safeSend({ type: CQ.MSG.AUTO_PROGRESS, status: publicStatus(), text });
      else postTopTask({ event: 'progress', text, kind: session.kind, taskId: session.taskId || '', frame: frameTag() });
    }
    persist(!!force);
  }

  /* ---------------- 顶层任务点发现（只扫描顶层文档，不触碰 iframe 内部） ---------------- */
  function attachmentRoots() {
    const out = [];
    const seen = new Set();
    const push = el => { if (el && !seen.has(el) && out.length < 80) { seen.add(el); out.push(el); } };
    document.querySelectorAll(CARD).forEach(push);
    document.querySelectorAll('iframe').forEach(f => {
      const src = f.getAttribute('src') || '', mid = f.getAttribute('module') || '';
      if (!/video|doc|ppt|pdf|swf/i.test(src + ' ' + mid)) return;
      const pr = (f.parentElement && f.parentElement.closest('li, .ans-attach-ct, .ans-cc, .chapter_item, .work-attachment, .posCatalog_level')) || f.parentElement;
      if (pr) push(pr);
    });
    return out;
  }
  function classify(kind, src, moduleName) {
    const s = String(src || '') + ' ' + String(moduleName || '') + ' ' + String(kind || '');
    if (/video|videojs|VideoInfo|\.m3u8/i.test(s)) return 'video';
    if (/doc|ppt|pdf|swf|imgtxtview/i.test(s)) return 'doc';
    return '';
  }
  function jobIdOf(obj) {
    if (!obj) return '';
    /* 学习通 mArg 的附件常把真正的任务 id 放在 property.jobid / property._jobid；
     * 顶层 jobid 可能不存在或指向别的 id。示例实现也是优先取 property.jobid。 */
    const prop = obj.property || obj.props || {};
    const a = prop.jobid || prop.jobId || prop._jobid
      || obj.jobid || obj.jobId || (obj.jobInfo && (obj.jobInfo.jobid || obj.jobInfo.jobId))
      || (obj.attachment && (obj.attachment.jobid || jobIdOf(obj.attachment)));
    return a == null ? '' : String(a);
  }
  function inlineJobIds() {
    const map = new Map();
    const scripts = document.querySelectorAll('script:not([src])');
    for (const s of scripts) {
      const text = s.textContent || '';
      if (text.indexOf('mArg') === -1 || text.length > 800000) continue;
      const at = text.indexOf('mArg');
      let i = at + 4;
      while (i < text.length && /[\s:=]/.test(text[i])) i++;
      if (text[i] !== '{') continue;
      let depth = 0, quoted = false, esc = false, end = -1;
      for (let j = i; j < text.length && j < i + 400000; j++) {
        const ch = text[j];
        if (quoted) { if (esc) esc = false; else if (ch === '\\') esc = true; else if (ch === '"') quoted = false; continue; }
        if (ch === '"') quoted = true;
        else if (ch === '{') depth++;
        else if (ch === '}') { depth--; if (depth === 0) { end = j + 1; break; } }
      }
      if (end < 0) continue;
      try {
        const obj = JSON.parse(text.slice(i, end));
        const atts = (obj.attachments || []).concat(obj.attachment || []);
        for (const att of atts) {
          if (!att) continue;
          /* 只收集真正的任务点（job:true），不要把测验/资料等附件算进来。 */
          const job = att.job === true || att.job === 1 || att.job === 'true' || att.job === '1';
          if (!job) continue;
          const id = jobIdOf(att);
          if (!id) continue;
          /* isPassed 在部分接口里是字符串 "false"；!!"false" 会误判为已完成。 */
          const passed = att.isPassed === true || att.isPassed === 1 || att.isPassed === '1' || att.isPassed === 'true';
          map.set(id, { finished: passed, kind: String(att.type || att.attachmentType || att.mediaType || ''), name: att.name || att.title || '' });
        }
      } catch (e) {}
    }
    return map;
  }
  function matchJobForCard(card, jobs) {
    if (!card || !jobs || !jobs.size) return null;
    const idAttr = card.getAttribute ? (card.getAttribute('jobid') || card.getAttribute('data-jobid') || '') : '';
    if (idAttr && jobs.has(idAttr)) { const v = jobs.get(idAttr); return { id: idAttr, finished: v.finished, kind: classify('', v.kind, v.name), name: v.name }; }
    const html = card.outerHTML || '';
    if (html.length > 60000) return null;
    for (const [id, v] of jobs) if (html.indexOf('"' + id + '"') !== -1 || html.indexOf("'" + id + "'") !== -1 || html.indexOf('jobid=' + id) !== -1) return { id, finished: v.finished, kind: classify('', v.kind, v.name), name: v.name };
    return null;
  }
  function frameJobId(f) {
    /* 参考实现从 iframe 的 data（HTML 实体需先还原）取 jobid。 */
    const raw = (f && (f.getAttribute('data') || f.getAttribute('data-jobid') || f.getAttribute('jobid'))) || '';
    if (!raw) return '';
    const clean = String(raw).replace(/&quot;/g, '"').replace(/&#34;/g, '"');
    try {
      const o = JSON.parse(clean);
      const j = o.jobid || o.jobId || o._jobid || (o.property && (o.property.jobid || o.property.jobId || o.property._jobid))
        || (o.data && (o.data.jobid || o.data.jobId || o.data._jobid));
      if (j) return String(j);
    } catch (e) {}
    const m = clean.match(/"_?(?:jobid|jobId)"\s*:\s*"([^"]+)"/) || clean.match(/(?:^|[?&])"?jobid"?=([^&#"']+)/i);
    return m && m[1] ? String(m[1]) : '';
  }
  function jobFromId(id, jobs) {
    if (!id || !jobs || !jobs.has(String(id))) return null;
    const v = jobs.get(String(id));
    return { id: String(id), finished: v.finished, kind: classify('', v.kind, v.name), name: v.name };
  }
  function cardText(card) {
    if (!card) return '';
    /* 只读取任务状态元素的文本/aria-label；不要把标题、通用 finish 容器混进来。 */
    const els = card.querySelectorAll ? card.querySelectorAll('.ans-job-icon, .ans-job-finish, .jobFinish, .ans-attach-state, .ans-job-status, .status, [aria-label*="任务点"], [title*="任务点"], [class*="jobFinish"], [class*="job-finish"], [class*="jobStatus"], [class*="job-status"], [class*="finish-icon"], [class*="icon-finish"], [class*="status-finish"]') : [];
    let txt = '';
    for (let i = 0; i < els.length && i < 10; i++) {
      const el = els[i];
      const t = msgText(el) || String((el.getAttribute && (el.getAttribute('aria-label') || el.getAttribute('title'))) || '').replace(/\s+/g, ' ').trim();
      if (t && txt.indexOf(t) === -1) txt += ' ' + t;
    }
    return txt.trim().slice(0, 100);
  }
  function looksDone(card, matched) {
    /* mArg 的 isPassed 是首选依据：命中任务的附件若未通过，直接判为未完成，
     * 不再被页面里的样式类、模板文字或其它任务的图标干扰。 */
    if (matched) return !!matched.finished;
    if (!card) return false;
    /* 真实页面外壳完成后会有 ans-job-finished（权威 DOM 信号）。 */
    if ((card.matches && card.matches('.ans-job-finished, .ans-job-icon.ans-job-finished'))
      || (card.querySelector && card.querySelector('.ans-job-finished'))) return true;
    const NEG = /未完成|未通过|未学完|未看完|未开始|待完成|进行中|未完成任务|unfinish|uncomplete|incomplete|not[-_\s]?(finish|finished|complete|completed|pass|passed|done)|pending|in[-_]?progress|\bdoing\b|\btodo\b/i;
    /* 不要用 “class 里带 completed/finished 字样” 或 “包含完成” 这类宽泛规则：
     * 学习通真实任务图标的类名是 `ans-job-icon ans-job-video ans-job-icon-clear`，
     * 其中 clear 只是样式，既不代表完成，也不能保证其它模板节点里没有干扰词。
     * 这里只认明确的站点标记：任务图标的 aria-label/title/文字。
     * 先否定再肯定，未完成、待完成等一定是未完成。 */
    const icons = card.querySelectorAll('.ans-job-icon, .ans-job-finish, .jobFinish, [aria-label*="任务点"], [title*="任务点"]');
    let positive = false;
    for (const el of icons) {
      const cls = String(el.className || '');
      const label = [
        el.getAttribute && el.getAttribute('aria-label'),
        el.getAttribute && el.getAttribute('title'),
        msgText(el)
      ].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
      if (NEG.test(label)) return false;
      if (/(任务点已完成|已完成|已通过|已学完|已看完|已观看|已完成学习)/.test(label)) { positive = true; continue; }
      /* 兼容旧结构：明确的完成类 + 不是否定类。 */
      if (!NEG.test(cls) && /(?:^|\s)(?:ans-job-finished|ans-job-finish|jobFinish|job-finish|job_finish)(?:\s|$)/.test(cls)) positive = true;
    }
    return positive;
  }
  function titleFor(card, kind) {
    const ctx = card && (card.closest('.chapter_item, li, .ans-attach-ct, .posCatalog_level, .work-attachment') || card);
    if (ctx) {
      const h = ctx.querySelector('h1, h2, h3, h4, .title, .jobTitle, .chapter_title, .posCatalog_name, .work-title, .ans-attach-title');
      if (h) { const t = msgText(h); if (t) return t.slice(0, 80); }
    }
    return kind === 'video' ? '课程视频' : '文档/PPT 阅读';
  }
  function nameForFrame(f) {
    try { const w = f.contentWindow; if (w && w.document && w.document.title) return w.document.title; } catch (e) {}
    return '';
  }
  /* 顶层卡片/iframe 建模（不进入 iframe DOM） */
  function frameKey(f) {
    let k = frameKeys.get(f);
    if (!k) { k = ++frameSeq; frameKeys.set(f, k); }
    return k;
  }
  function localTasks() {
    const out = [];
    const vs = visibleVideos();
    if (vs.length) {
      out.push({ id: MY_KEY + ':top:video', owner: MY_KEY, kind: 'video', title: titleFor(document.body, 'video'), state: '', local: true });
      return out;
    }
    /* 顶层本身是文档/PPT 阅读器时（真实站点的课件多在子 iframe，不能把普通课程页上的笔记 UEditor 当文档任务）。
     * 只接受有明确分页结构的阅读器，且仅在下面没有发现任何任务 iframe 时作为兜底。 */
    const hint = docPageHint(document);
    if (hint && hint.total >= 2) out.push({ id: MY_KEY + ':top:doc', owner: MY_KEY, kind: 'doc', title: titleFor(document.body, 'doc'), state: '', local: true });
    return out;
  }
  function domTasks(opts) {
    const allowLocal = !opts || opts.allowLocal !== false;
    const jobs = inlineJobIds();
    const tasks = [];
    const seenKeys = new Set();
    document.querySelectorAll('iframe').forEach((f, idx) => {
      const src = f.getAttribute('src') || '', mod = f.getAttribute('module') || '', data = f.getAttribute('data') || '';
      if (/edui|ueditor|about:blank/i.test(src) && !/video|doc|ppt|pdf/i.test(src + mod)) return;
      const pr = (f.parentElement && f.parentElement.closest('li, .ans-attach-ct, .ans-cc, .chapter_item, .work-attachment, .posCatalog_level')) || f.parentElement;
      const card = (pr && pr.closest(CARD)) || pr;
      let kind = classify('', src + ' ' + data, mod);
      let matched = jobFromId(frameJobId(f), jobs) || matchJobForCard(card, jobs) || matchJobForCard(f.parentElement, jobs);
      if (!kind && matched) kind = matched.kind;
      if (!kind && card) {
        for (const el of card.querySelectorAll('iframe, [class], [data-type], [data-module], .ans-job-icon, .ans-attach-ct')) {
          const s = [el.getAttribute && el.getAttribute('src'), el.getAttribute && el.getAttribute('module'), el.getAttribute && el.getAttribute('data'), el.getAttribute && el.getAttribute('data-type'), el.getAttribute && el.getAttribute('data-module'), el.className].filter(Boolean).join(' ');
          const k = classify('', s, ''); if (k) { kind = k; break; }
        }
      }
      if (!kind) return;
      if (looksDone(card, matched)) return;
      const id = MY_KEY + ':iframe:' + frameKey(f) + ':' + (matched ? matched.id : src.slice(0, 60));
      if (seenKeys.has(id)) return; seenKeys.add(id);
      frameRefs.set(id, f);
      tasks.push({ id, owner: MY_KEY, kind, title: titleFor(card, kind) || nameForFrame(f), state: card ? cardText(card) : '', frameIndex: idx, frameEl: f, jobid: matched ? matched.id : '', local: false });
    });
    if (allowLocal && !tasks.length) tasks.push(...localTasks());
    return tasks;
  }
  function cardStates() {
    const jobs = inlineJobIds();
    const out = [];
    for (const root of attachmentRoots()) {
      let kind = '';
      for (const el of root.querySelectorAll('iframe, video, [class], [data-type], [data-module], [data]')) {
        const s = [el.getAttribute && el.getAttribute('src'), el.getAttribute && el.getAttribute('module'), el.getAttribute && el.getAttribute('data'), el.getAttribute && el.getAttribute('data-type'), el.className].filter(Boolean).join(' ');
        kind = classify('', s, ''); if (kind) break;
      }
      if (!kind) continue;
      const matched = matchJobForCard(root, jobs); const done = looksDone(root, matched);
      out.push({ kind, title: titleFor(root, kind), state: done ? '已完成' : (cardText(root) || '待完成'), done });
    }
    return out;
  }

  /* ---------------- 视频 ---------------- */
  function visibleVideos() {
    return Array.from(document.querySelectorAll('video')).filter(v =>
      v.isConnected && ((v.classList && v.classList.contains('vjs-tech')) || getVisible(v) || !!v.currentSrc || v.readyState > 0));
  }
  function videoRate() { return session && session.speed ? Number(session.speed) || 2 : 2; }
  function ensurePlaying(v) {
    if (!alive() || !v || v.ended) return;
    try {
      if (v.muted === false) v.muted = true;
      const r = videoRate();
      if (Math.abs((v.playbackRate || 1) - r) > 0.001) v.playbackRate = r;
      if (v.paused) { const p = v.play(); if (p && p.catch) p.catch(() => {}); }
    } catch (e) {}
  }
  function bindVideo(v) {
    if (!v || v.dataset.cqAutoBound) return;
    v.dataset.cqAutoBound = '1';
    v.addEventListener('ended', () => { if (alive()) setTimeout(() => onVideoEndCheck(v), 500); });
    v.addEventListener('pause', () => { if (!alive() || v.ended) return; setTimeout(() => { if (alive() && v.paused && !v.ended && v.isConnected) ensurePlaying(v); }, 350); });
    v.addEventListener('seeked', () => { ensurePlaying(v); });
    v.addEventListener('timeupdate', () => {
      if (alive() && session.kind === 'video' && v.currentTime > 0.05) session.playedByUs = true;
    });
  }
  function handleEndedBeforePlay(v) {
    if (!alive() || !v || !v.isConnected) return;
    const now = Date.now();
    if (!session.rewindAt || now - session.rewindAt > 1200) {
      session.rewindAt = now;
      session.rewindCount = (session.rewindCount || 0) + 1;
      if (session.rewindCount > 3) { failLocal('video', session.title, '视频停在结尾且无法重新播放，未计为完成'); return; }
      try { v.currentTime = 0; } catch (e) {}
      session.playedByUs = false;
      progress('视频已在结尾，从头重播以确保计入任务点…');
    }
    ensurePlaying(v);
  }
  function onVideoEndCheck(v) {
    if (!alive() || !v || !v.isConnected) return;
    /* 必须等浏览器原生播完（ended）。不要用 currentTime 接近 duration 提前判定：
     * 那样会在原生 ended 事件触发前 pause 视频，部分站点因此不计任务点。 */
    if (v.ended) {
      if (session.finishing) return;
      /* 只有本次会话确实播放过（timeupdate 记录）才把 ended 当作完成。
       * 页面若是上次停在结尾的未完成任务，先从头重播，绝不能一上来就报已完成。 */
      if (!session.playedByUs) { handleEndedBeforePlay(v); return; }
      finishLocal('video', titleOfVideo(v) || session.title, '视频已播放完毕');
    } else ensurePlaying(v);
  }
  function titleOfVideo(v) {
    const h = document.querySelector('.chapter_title, h1, h2, .posCatalog_name, .title');
    return (h && msgText(h)) || (session && session.title) || document.title || '课程视频';
  }
  function tickVideos() {
    const vs = visibleVideos();
    for (const v of vs) {
      bindVideo(v);
      if (v.ended) onVideoEndCheck(v); else ensurePlaying(v);
    }
    return vs;
  }
  function startVideoHeartbeat() {
    if (heartbeat) return;
    heartbeat = setInterval(() => {
      if (!alive()) { stopTimers(); return; }
      const vs = tickVideos();
      if (vs.length) {
        session.mediaSeen = true;
        sendAck();
        const v = vs[0]; const pct = v.duration > 0 ? Math.min(100, Math.round(v.currentTime / v.duration * 100)) : 0;
        progress(`视频播放中 ${pct}% · ${Number(videoRate())}×`);
      } else if (session.kind === 'video') {
        progress('等待视频加载…');
        if (!session.mediaSeen && Date.now() - (session.startedAt || Date.now()) > (session.idleMs || 6000)) {
          failLocal('video', session.title, '等待视频加载超时');
        }
      }
    }, 500);
  }

  /* ---------------- 文档 / PPT ---------------- */
  function docIsUEditor() { return !!(window.UE && typeof window.UE.getEditor === 'function' && document.querySelector('.edui-container')); }
  function docPageHint(doc) {
    const scope = (doc && (doc.querySelector('.edui-container') || doc.body || doc.documentElement)) || null;
    if (!scope) return null;
    const sels = ['.pageDiv', '.page', '.img-container', '.reader-page', '.ppt-page', '.slide', '.viewer-page', '.page-box', '.imgWrap'];
    let best = null, bestCount = 0;
    for (const s of sels) {
      const list = scope.querySelectorAll(s);
      if (list.length >= 2 && list.length > bestCount && getVisible(list[0])) { best = list; bestCount = list.length; }
    }
    if (best) {
      let idx = Array.from(best).findIndex(el => { const r = el.getBoundingClientRect(); return r.bottom > 0 && r.top < innerHeight && getVisible(el); });
      return { total: best.length, index: idx < 0 ? 0 : idx + 1 };
    }
    const scroller = (doc.scrollingElement || doc.documentElement || scope);
    if (scroller && scroller.scrollHeight > scroller.clientHeight + 20) return { total: 0, index: 0, scrollPct: Math.round(scroller.scrollTop / Math.max(1, scroller.scrollHeight - scroller.clientHeight) * 100) };
    return null;
  }
  function nextDocButton(doc) {
    for (const s of NEXT_SELECTORS) {
      let els = []; try { els = doc.querySelectorAll(s); } catch (e) { continue; }
      for (const el of els) {
        if (!getVisible(el) || el.disabled) continue;
        const c = String(el.className || '') + ' ' + String(el.getAttribute('aria-label') || '') + ' ' + String(el.title || '');
        if (/disabled|prev|上一页|上一节/i.test(c)) continue;
        return el;
      }
    }
    return null;
  }
  function scrollDoc(doc) {
    const el = doc.scrollingElement || doc.documentElement;
    if (!el) return false;
    const before = el.scrollTop; el.scrollTop = el.scrollHeight;
    if (el.scrollTop === before) {
      const cand = doc.querySelector('.reader-container, .ppt-container, .img-container, #panView, .article-content, .content');
      if (cand && cand.scrollHeight > cand.clientHeight + 10) cand.scrollTop = cand.scrollHeight;
    }
    return el.scrollTop > before;
  }
  function scheduleDocStep(ms) {
    clearTimeout(docTimer);
    docTimer = setTimeout(() => { if (alive() && session.kind === 'doc') docStep(); }, ms);
  }
  function docTextDone(text) {
    const s = String(text || '');
    /* 和任务点图标同样遵循否定优先：「任务点未完成」「未学完」不是完成信号。 */
    if (/未完成|未通过|未学完|未看完|未开始|待完成|进行中|完成任务点前|完成条件/.test(s)) return false;
    return /任务点[^。；\n]{0,8}已完成|已学完|已完成学习|学习进度[:：]?\s*100%|已通过任务点/.test(s);
  }
  function docStep() {
    if (!alive() || session.kind !== 'doc') return;
    const doc = document;
    const bodyHead = String((doc.body && doc.body.textContent) || '').replace(/\s+/g, ' ').trim().slice(0, 1600);
    if (docTextDone(bodyHead)) { finishLocal('doc', document.title || session.title, '页面显示文档任务已完成'); return; }
    const hint = docPageHint(doc) || {};
    if (hint.total) progress(`文档/PPT 第 ${hint.index}/${hint.total} 页`);
    else progress('文档阅读中…');
    const btn = nextDocButton(doc);
    if (btn) {
      const scroller = doc.scrollingElement || doc.documentElement;
      const sig = (hint.total ? 'p:' + hint.index + '/' + hint.total : 's:' + ((scroller && scroller.scrollTop) || 0) + ':' + bodyHead.length);
      if (sig === lastDocSig) docStall++; else { docStall = 0; lastDocSig = sig; }
      if (docStall >= 3) { finishLocal('doc', document.title || session.title, '文档已到最后一页或无法继续翻页'); return; }
      btn.click(); scheduleDocStep(1100); return;
    }
    if (hint.total && hint.index >= hint.total) { finishLocal('doc', document.title || session.title, '已到文档最后一页'); return; }
    if (scrollDoc(doc)) { docStall = 0; scheduleDocStep(1000); return; }
    docStall++;
    if (docStall >= 3) finishLocal('doc', document.title || session.title, '已滚动到文档底部');
    else scheduleDocStep(600);
  }

  /* ---------------- 本帧任务生命周期 ---------------- */
  function stopTimers() {
    if (heartbeat) { clearInterval(heartbeat); heartbeat = 0; }
    clearTimeout(docTimer); docTimer = 0;
    clearTimeout(watchdog); watchdog = 0;
  }
  function startLocal(kind, speed, taskId, title, idleMs) {
    stopTimers();
    const topState = isTop() ? session : null;
    session = {
      active: true, status: 'watching', startedAt: Date.now(), kind, speed: Number(speed) || 2, idleMs: Number(idleMs) || 20000,
      taskId: taskId || '', title: title || (kind === 'video' ? '课程视频' : '文档/PPT 阅读'), message: '', finishing: false,
      playedByUs: false, rewindCount: 0, rewindAt: 0
    };
    if (topState && topState.listening) {
      session.tasks = topState.tasks || []; session.finished = topState.finished || 0;
      session.nextEnabled = !!topState.nextEnabled; session.listening = true;
      session.startedAt = topState.startedAt || session.startedAt; session.current = topState.current || '';
      session.total = session.tasks.length;
    }
    lastProgressSave = 0; lastProgressText = ''; docStall = 0; lastDocSig = '';
    if (kind === 'video') {
      const vs = visibleVideos(); vs.forEach(bindVideo); vs.forEach(ensurePlaying);
      startVideoHeartbeat();
      progress('已开始自动播放视频');
      if (vs.length) { session.mediaSeen = true; sendAck(); }
    } else if (kind === 'doc') {
      progress('已开始自动阅读文档/PPT');
      sendAck();
      scheduleDocStep(500);
    }
    return kind !== 'video' || visibleVideos().length > 0;
  }
  function sendAck() {
    if (!session || !session.active || session.parentAcked || isTop()) return;
    if (session.kind === 'video' && !visibleVideos().length) return;
    session.parentAcked = true;
    postTopTask({ event: 'ack', kind: session.kind, taskId: session.taskId || '', frame: frameTag() });
  }
  function finishLocal(kind, title, reason) {
    if (!session || session.finishing) return;
    session.finishing = true;
    session.active = false;
    session.title = title || session.title;
    stopTimers();
    for (const v of visibleVideos()) { try { if (!v.paused) v.pause(); } catch (e) {} }
    if (isTop()) topLocalFinished(kind, title, reason);
    else {
      session.status = 'reported';
      progress(reason || (kind === 'video' ? '视频已播放完毕' : '文档已完成'), true);
      postTopTask({ event: 'finished', kind, title: title || '', taskId: session.taskId || '', id: session.taskId || '', frame: frameTag(), reason: reason || '', speed: session.speed || 2 });
      stopTimers();
    }
  }
  function failLocal(kind, title, reason) {
    if (!session || session.finishing) return;
    session.finishing = true;
    session.active = false;
    stopTimers();
    if (isTop()) {
      const cur = markCurrentDone();
      if (cur) { cur.failed = true; cur.state = '处理失败'; }
      if (session) {
        session.active = true; session.status = 'watching'; session.finishing = false; session.current = '';
        session.finished = (session.tasks || []).filter(t => t.done && !t.failed).length;
        progress((reason || '任务处理失败，跳过') + '：' + ((cur && cur.title) || title || ''), true);
        const after = session;
        setTimeout(() => { if (session === after && after.active) runNextTop(); }, 600);
      }
    } else {
      session.status = 'failed';
      progress(reason || '任务处理失败', true);
      postTopTask({ event: 'failed', kind, title: title || '', taskId: session.taskId || '', id: session.taskId || '', frame: frameTag(), reason: reason || '' });
    }
  }

  /* ---------------- 顶层调度 ---------------- */
  function ownerStart(d) {
    const f = frameRefs.get(d.taskId);
    if (!f || !f.isConnected || !f.contentWindow) return false;
    try {
      f.contentWindow.postMessage({ source: 'cq-auto', type: CQ.MSG.AUTO_TASK, action: 'start', kind: d.kind, speed: d.speed, taskId: d.taskId, idleMs: d.idleMs }, '*');
      return true;
    } catch (e) { return false; }
  }
  function sendStartTo(task) {
    const base = { action: 'start', kind: task.kind, speed: session.speed, taskId: task.id, idleMs: session.idleMs || 20000 };
    if (task.owner && task.owner !== MY_KEY) {
      /* 真正持有任务卡片的可能是中间层 iframe：由它转发给它的直接播放器子帧。 */
      return routeToOwner(task.owner, Object.assign({ type: 'owner-start' }, base));
    }
    let f = task.frameEl || frameRefs.get(task.id) || null;
    if (!f || !f.isConnected) { try { f = document.querySelectorAll('iframe')[task.frameIndex] || null; } catch (e) {} }
    if (!f || !f.contentWindow) return false;
    try { f.contentWindow.postMessage(Object.assign({ source: 'cq-auto', type: CQ.MSG.AUTO_TASK }, base), '*'); } catch (e) { return false; }
    return true;
  }
  function collectDiscovered(task) {
    if (!discover || !task || task.reqId !== discover.reqId) return;
    const arr = Array.isArray(task.tasks) ? task.tasks : [];
    for (const t of arr) {
      if (!t || !t.id) continue;
      discover.tasks.push({ id: String(t.id), owner: task.owner || t.owner || '', kind: t.kind || '', title: t.title || '', state: t.state || '', frameIndex: t.frameIndex, jobid: t.jobid || '', local: false });
    }
    if (discover.tasks.length) {
      clearTimeout(discover.timer);
      discover.timer = setTimeout(discover.finish, 90);
    }
  }
  function clearWatchdog() { clearTimeout(watchdog); watchdog = 0; }
  function runNextTop() {
    if (!session || !session.active || session.finishing) return;
    clearWatchdog();
    const tasks = session.tasks || [];
    const next = tasks.find(t => !t.done);
    if (!next) { finishTop(); return; }
    session.current = next.id; session.kind = next.kind; session.title = next.title;
    next.startedAt = Date.now(); next.acked = false; next.done = false;
    progress('正在处理：' + next.title, true);
    if (next.local) {
      const ok = next.kind === 'video' ? visibleVideos().length > 0 : (docIsUEditor() || docPageHint(document) || true);
      if (!ok) { next.failed = true; next.done = true; progress('未找到可自动处理的内容，跳过：' + next.title, true); setTimeout(runNextTop, 300); return; }
      stopTimers();
      /* startLocal 会保留顶层的任务表、当前任务与统计信息 */
      startLocal(next.kind, session.speed, next.id, next.title, session.idleMs);
      return;
    }
    if (!sendStartTo(next)) { next.failed = true; next.done = true; progress('无法访问任务 iframe，跳过：' + next.title, true); setTimeout(runNextTop, 300); return; }
    const startedAt = Date.now();
    const tryNext = () => {
      if (!session || !session.active || session.current !== next.id || next.done) return;
      if (!next.acked && Date.now() - startedAt > 20000) {
        next.failed = true; next.done = true; progress('等待任务加载超时，跳过：' + next.title, true);
        setTimeout(runNextTop, 300); return;
      }
      if (!next.acked) sendStartTo(next);
      watchdog = setTimeout(tryNext, 1500);
    };
    watchdog = setTimeout(tryNext, 1500);
  }
  function markCurrentDone() {
    if (!session) return null;
    const tasks = session.tasks || [];
    const cur = tasks.find(t => t.id === session.current) || (tasks.find(t => !t.done) || null);
    if (cur) { cur.done = true; cur.finishedAt = Date.now(); }
    session.finished = tasks.filter(t => t.done && !t.failed).length;
    return cur;
  }
  function topLocalFinished(kind, title, reason) {
    if (!session) return;
    const cur = markCurrentDone();
    session.active = true; session.status = 'watching'; session.finishing = false;
    session.current = '';
    progress((title || (cur && cur.title) || '任务') + ' 已完成，继续下一个任务点', true);
    const after = session;
    void kind; void reason;
    setTimeout(() => { if (session === after && after.active) runNextTop(); }, 800);
  }
  function finishTop() {
    if (!session) return;
    clearWatchdog(); stopTimers();
    const tasks = session.tasks || [];
    const total = tasks.length;
    const ok = tasks.filter(t => t.done && !t.failed).length;
    const failed = tasks.filter(t => !!t.failed).length;
    session.active = false; session.current = ''; session.finishedAt = Date.now();
    session.finished = ok; session.finishing = false;
    let text;
    if (total > 0 && ok === total) { session.status = 'done'; text = `本页自动看课已完成（${ok}/${total}）`; }
    else if (ok > 0) { session.status = 'partial'; text = `自动看课部分完成：${ok}/${total} 个任务成功，${failed} 个失败`; }
    else { session.status = 'failed'; text = `自动看课未完成：${total} 个任务均处理失败`; }
    progress(text, true);
    safeSend({ type: CQ.MSG.AUTO_PROGRESS, status: publicStatus(), text: session.message });
    const nextEnabled = !!session.nextEnabled && session.status === 'done';
    persist(true);
    if (nextEnabled) {
      clearTimeout(nextChapterTimer);
      nextChapterTimer = setTimeout(() => {
        nextChapterTimer = 0;
        if (routeWaiting) return;
        if (clickNextChapter()) toast('自动看课已完成，正在进入下一节'); else toast('当前没有下一节，自动看课已完成');
      }, 1200);
    } else toast(session.message || text);
  }
  let resumeGeneration = 0;
  function setAutoIntent(armed) {
    /* 自动看课的“开课意图”按标签页保存在后台 session 存储：手动换页/刷新或自动下一节后都能在同一标签页续跑。 */
    autoIntentArmed = !!armed;
    try { if (chrome && chrome.runtime && chrome.runtime.id) { const p = chrome.runtime.sendMessage({ type: CQ.MSG.AUTO_INTENT_SET, armed: !!armed }); if (p && p.catch) p.catch(() => {}); } } catch (e) {}
  }
  function scheduleAutoResume(delay) {
    if (!isTop() || !autoIntentArmed) return;
    const gen = ++resumeGeneration;
    CQ.store.get().then(cfg => {
      if (gen !== resumeGeneration || !autoIntentArmed) return;
      if (!cfg || cfg.masterEnabled === false || !cfg.autoWatch) { setAutoIntent(false); return; }
      let tries = 0;
      const attempt = () => {
        if (gen !== resumeGeneration || !autoIntentArmed) return;
        if (tries++ >= 24) return;
        if (starting || (session && session.active)) return;
        A.start(true).then(r => {
          if (gen !== resumeGeneration || !autoIntentArmed) return;
          if (r && r.ok) { toast('自动看课：检测到新页面，继续看课'); return; }
          if (r && (r.reason === 'auto-off' || r.reason === 'master-off' || r.reason === 'cancelled')) return;
          setTimeout(attempt, 800);
        }).catch(() => setTimeout(attempt, 800));
      };
      setTimeout(attempt, Math.max(0, Number(delay) || 0));
    }).catch(() => {});
  }
  function currentPageKey() {
    /* 学习通点左侧目录换章时，顶层文档往往不卸载，只通过 history.pushState 改 URL 并替换正文 iframe。
     * 去掉 hash 后比较 pathname+search，页面内锚点跳动不会触发重启；真正的换章/前进后退会。 */
    try { return location.pathname + location.search; } catch (e) { return ''; }
  }
  function pageContentSig() {
    /* 换章地址变化时旧正文可能仍在 DOM 里，随后 AJAX 才换成新内容。
     * 用任务 iframe 的 id/src/module、任务卡 jobid/状态和章节标题做“内容指纹”，
     * 只有指纹真的变化才启动新会话，避免把旧章节的任务当成新章节任务重播。 */
    try {
      const parts = [];
      document.querySelectorAll('#iframe, #frame, iframe[module], iframe[data], .ans-cc iframe, .chapter_item iframe, iframe[src*="knowledge"], iframe[src*="cards"], iframe[src*="video"], iframe[src*="doc"], iframe[src*="ppt"], iframe[src*="work"]').forEach(f => {
        if (!getVisible(f) || parts.length >= 24) return;
        parts.push('f:' + (f.id || '') + ':' + (f.getAttribute('src') || '') + ':' + (f.getAttribute('data') || '') + ':' + (f.getAttribute('module') || ''));
      });
      document.querySelectorAll('.chapter_title, .chapter_item h1, .chapter_item .ans-cc').forEach(el => {
        if (parts.length >= 32) return;
        if (el.matches('.chapter_title, .chapter_item h1')) parts.push('t:' + textOf(el).slice(0, 80));
        else parts.push('c:' + (el.getAttribute('data-jobid') || '') + ':' + (el.querySelector('.ans-job-icon') ? textOf(el.querySelector('.ans-job-icon')).slice(0, 24) : ''));
      });
      return parts.join('|');
    } catch (e) { return ''; }
  }
  function onManualPageChange() {
    if (!isTop() || !autoIntentArmed) return;
    /* 先让旧会话静默退场（不清除开课意图）：站点可能已经销毁旧任务 iframe，不能继续等它的 ack。 */
    startToken++; starting = false; resumeGeneration++;
    clearTimeout(nextChapterTimer); nextChapterTimer = 0;
    if (discover) { clearTimeout(discover.timer); discover = null; }
    clearWatchdog(); stopTimers();
    lastProgressText = '';
    if (session) { session.active = false; session.status = 'idle'; session = null; }
    broadcastDown({ source: 'cq-auto', type: CQ.MSG.AUTO_TASK, action: 'stop' });
    const waitingText = '页面已切换，正在等待新章节加载…';
    safeSend({ type: CQ.MSG.AUTO_PROGRESS, status: { active: false, status: 'waiting', message: waitingText, tasks: [], total: 0, finished: 0 }, text: waitingText });
    /* 地址先变、新正文后到：等 DOM 真正换成新内容再启动；8 秒兜底只用于内部路由不改变顶层 DOM 指纹的站点。 */
    const gen = resumeGeneration;
    const baseline = pageContentStamp;
    const waitStartedAt = Date.now();
    routeWaiting = true;
    clearTimeout(routeWaitTimer);
    const waitNewContent = () => {
      if (gen !== resumeGeneration || !autoIntentArmed) { routeWaiting = false; routeWaitTimer = 0; return; }
      const sig = pageContentSig();
      if (sig !== baseline || Date.now() - waitStartedAt >= 8000) {
        routeWaiting = false; routeWaitTimer = 0; pageContentStamp = sig;
        scheduleAutoResume(sig !== baseline ? 450 : 0);
        return;
      }
      routeWaitTimer = setTimeout(waitNewContent, 150);
    };
    routeWaitTimer = setTimeout(waitNewContent, 100);
  }
  function startPageWatch() {
    if (!isTop() || pageWatchTimer) return;
    lastPageKey = currentPageKey();
    pageContentStamp = pageContentSig();
    pageWatchTimer = setInterval(() => {
      if (!(chrome && chrome.runtime && chrome.runtime.id)) { clearInterval(pageWatchTimer); pageWatchTimer = 0; return; }
      const key = currentPageKey();
      if (key === lastPageKey) {
        if (!routeWaiting) pageContentStamp = pageContentSig();
        return;
      }
      lastPageKey = key;
      onManualPageChange();
    }, 450);
  }
  function clickNextChapter() {
    for (const s of NEXT_SELECTORS) {
      try { const el = document.querySelector(s); if (el && getVisible(el) && !/disabled/.test(String(el.className || ''))) { el.click(); return true; } } catch (e) {}
    }
    const nodes = document.querySelectorAll('a, button, span, div, li');
    for (const el of nodes) {
      if (!getVisible(el)) continue;
      const t = textOf(el);
      if (t && t.length <= 12 && /^(下一章|下一节|下一节内容|下一章内容)$/.test(t) && el.children.length <= 2) { el.click(); return true; }
    }
    return false;
  }
  function handleChildTask(task) {
    if (!session || !session.listening) return;
    if (task.event === 'finished') {
      const tasks = session.tasks || [];
      let match = tasks.find(t => t.id === task.taskId) || tasks.find(t => t.id === task.id) || tasks.find(t => t.state && t.state.indexOf(task.frame) !== -1) || tasks.find(t => t.id === session.current) || tasks.find(t => !t.done && !t.local && t.kind === task.kind);
      if (match) { match.done = true; match.finishedAt = Date.now(); clearWatchdog(); }
      session.finished = tasks.filter(t => t.done && !t.failed).length;
      progress((task.title || (match && match.title) || '任务') + ' 已完成，继续下一个任务点', true);
      setTimeout(runNextTop, 750);
    } else if (task.event === 'failed') {
      const tasks = session.tasks || [];
      let match = tasks.find(t => t.id === task.taskId) || tasks.find(t => t.id === task.id) || tasks.find(t => t.id === session.current) || tasks.find(t => !t.done && !t.local && t.kind === task.kind);
      if (match) { match.done = true; match.failed = true; match.state = '处理失败'; clearWatchdog(); }
      session.finished = tasks.filter(t => t.done && !t.failed).length;
      progress((task.reason || '任务处理失败，跳过') + (match && match.title ? '：' + match.title : ''), true);
      setTimeout(runNextTop, 400);
    } else if (task.event === 'ack') {
      const tasks = session.tasks || []; const cur = tasks.find(t => t.id === session.current);
      if (cur) { cur.acked = true; clearWatchdog(); }
    } else if (task.event === 'progress') {
      if (task.text) progress(task.text);
    }
  }

  /* ---------------- 对外 API ---------------- */
  A.start = function (silent) {
    if (!isTop()) return Promise.resolve({ ok: false, reason: 'not-top' });
    if (starting) return Promise.resolve({ ok: false, reason: 'starting' });
    return CQ.store.get().then(cfg => {
      if (!cfg || cfg.masterEnabled === false) { toast('总开关已关闭，请先打开总开关'); return { ok: false, reason: 'master-off' }; }
      if (!cfg.autoWatch) { toast('请先在设置页开启「自动看课」'); return { ok: false, reason: 'auto-off' }; }
      starting = true;
      const token = ++startToken;
      clearWatchdog(); stopTimers();
      if (discover) { clearTimeout(discover.timer); discover = null; }
      /* 新一轮启动先丢弃上一轮的完成/失败状态，避免旧提示被当成本轮结果。 */
      session = null;
      try { if (chrome && chrome.storage && chrome.storage.session) chrome.storage.session.remove('cqAutoSession'); } catch (e) {}
      const own = domTasks({ allowLocal: false }).map(t => Object.assign({}, t, { owner: MY_KEY }));
      const reqId = MY_KEY + ':' + Date.now().toString(36);
      const found = [];
      return new Promise(resolve => {
        let settled = false;
        const finalize = () => {
          if (settled) return;
          settled = true;
          if (discover && discover.token === token) { clearTimeout(discover.timer); discover = null; }
          starting = false;
          if (token !== startToken) { resolve({ ok: false, reason: 'cancelled' }); return; }
          const allRemote = own.concat(found).filter(Boolean);
          /* 只有整个页面树里都没有发现任何任务 iframe 时，才把顶层播放器/阅读器本身当作任务；
           * 避免真实课程页上的笔记编辑器或装饰视频抢在子 iframe 任务之前被误处理。 */
          const candidates = allRemote.length ? allRemote : localTasks().map(t => Object.assign({}, t, { owner: MY_KEY }));
          const tasks = candidates.filter(t => t && (t.kind === 'video' || (t.kind === 'doc' && cfg.autoWatchDoc !== false)));
          const ids = new Set();
          const unique = [];
          for (const t of tasks) {
            if (!t.id || ids.has(t.id)) continue;
            ids.add(t.id); unique.push(t);
          }
          if (!unique.length) {
            const status = { active: false, status: 'empty', message: '本页没有找到待完成的视频或文档任务点', tasks: [], total: 0, finished: 0, failed: 0 };
            if (silent) { resolve({ ok: false, reason: 'no-tasks', status }); return; }
            safeSend({ type: CQ.MSG.AUTO_PROGRESS, status, text: status.message });
            toast(status.message);
            resolve({ ok: false, reason: 'no-tasks', status });
            return;
          }
          session = {
            active: true, listening: true, status: 'watching', startedAt: Date.now(), speed: Number(cfg.autoWatchSpeed) || 2,
            idleMs: Math.min(60000, Math.max(10000, parseInt(cfg.autoWatchIdleMs, 10) || 20000)),
            nextEnabled: !!cfg.autoWatchNext, tasks: unique, videos: 0, docs: 0, finished: 0, total: unique.length,
            current: '', kind: '', title: '', message: '', finishing: false
          };
          lastProgressSave = 0; lastProgressText = '';
          resumeGeneration++;
          setAutoIntent(true);
          persist(true);
          safeSend({ type: CQ.MSG.AUTO_PROGRESS, status: publicStatus(), text: '自动看课已开始' });
          runNextTop();
          resolve({ ok: true, status: publicStatus() });
        };
        discover = { reqId, token, tasks: found, finish: finalize, timer: setTimeout(finalize, 280) };
        /* 广播给所有直接子帧；中间帧收到后会继续向下转发并回报自己发现的任务。
         * 280ms 收集窗口只用于发现，不是周期性扫描。 */
        broadcastDown({ source: 'cq-auto', type: 'discover', reqId });
      });
    }).catch(() => { starting = false; return { ok: false, reason: 'error' }; });
  };
  A.stop = function () {
    startToken++;
    starting = false;
    resumeGeneration++;
    clearTimeout(routeWaitTimer); routeWaitTimer = 0; routeWaiting = false;
    clearTimeout(nextChapterTimer); nextChapterTimer = 0;
    if (isTop()) setAutoIntent(false);
    if (isTop()) {
      const had = !!session;
      clearWatchdog(); stopTimers();
      for (const v of visibleVideos()) { try { if (!v.paused) v.pause(); } catch (e) {} }
      if (session) { session.active = false; session.status = 'stopped'; session.finishing = false; session.current = ''; session.message = '已暂停自动看课'; persist(true); }
      session = null;
      broadcastDown({ source: 'cq-auto', type: CQ.MSG.AUTO_TASK, action: 'stop' });
      safeSend({ type: CQ.MSG.AUTO_PROGRESS, status: { active: false, status: 'stopped', message: '已暂停自动看课', tasks: [], total: 0, finished: 0 }, text: '已暂停自动看课' });
      return Promise.resolve({ ok: had });
    }
    stopTimers();
    for (const v of visibleVideos()) { try { if (!v.paused) v.pause(); } catch (e) {} }
    session = null;
    return Promise.resolve({ ok: true });
  };
  /* 运行中实时切换播放倍速：顶层记录新速度并下发到所有子帧；播放器收到后立即生效，心跳继续强制保持。 */
  A.setSpeed = function (speed) {
    const sp = Math.max(0.25, Math.min(4, Number(speed) || 2));
    broadcastDown({ source: 'cq-auto', type: CQ.MSG.AUTO_TASK, action: 'speed', speed: sp });
    if (!isTop()) return Promise.resolve({ ok: true, speed: sp });
    if (!session) return Promise.resolve({ ok: false, speed: sp });
    session.speed = sp;
    if (session.active) {
      for (const v of visibleVideos()) { if (!v.ended) ensurePlaying(v); }
      if (session.kind === 'video' && session.status === 'watching') progress('视频倍速已切换为 ' + sp + '×', true);
      persist(true);
    }
    return Promise.resolve({ ok: true, speed: sp });
  };
  A.status = function () { return publicStatus(); };
  A.taskList = function () { return domTasks().map(t => ({ kind: t.kind, title: t.title, state: t.state || '', local: !!t.local })); };
  A.cardStates = cardStates;

  root.addEventListener('message', e => {
    const d = e && e.data;
    if (!d || d.source !== 'cq-auto') return;
    if (d.type === 'task' && isTop()) {
      const task = d.task || {};
      if (task.event === 'discovered') collectDiscovered(task); else handleChildTask(task);
      return;
    }
    if (d.type === 'discover') {
      if (isTop()) return;
      const found = domTasks({ allowLocal: false }).map(t => ({ id: t.id, owner: MY_KEY, kind: t.kind, title: t.title, state: t.state || '', frameIndex: t.frameIndex, jobid: t.jobid || '' }));
      if (found.length) postTopTask({ event: 'discovered', reqId: d.reqId, owner: MY_KEY, tasks: found });
      broadcastDown(d);
      return;
    }
    if (d.type === 'route') {
      if (isTop()) return;
      if (d.target === MY_KEY) { if (d.payload && d.payload.type === 'owner-start') ownerStart(d.payload); }
      else broadcastDown(d);
      return;
    }
    if (d.type === CQ.MSG.AUTO_TASK) {
      if (isTop()) return;
      if (d.action === 'speed') {
        broadcastDown(d);
        if (session) {
          session.speed = Math.max(0.25, Math.min(4, Number(d.speed) || 2));
          if (session.active && session.kind === 'video') {
            for (const v of visibleVideos()) { if (!v.ended) ensurePlaying(v); }
          }
        }
        return;
      }
      if (d.action === 'stop') { broadcastDown(d); A.stop(); return; }
      if (d.action === 'start') {
        if (!session || session.taskId !== (d.taskId || '') || !session.active) {
          startLocal(d.kind, d.speed, d.taskId, '', d.idleMs);
        } else if (d.speed && Number(d.speed) !== Number(session.speed)) {
          session.speed = Number(d.speed);
          if (session.kind === 'video') ensurePlaying(visibleVideos()[0]);
        }
        /* 媒体尚未加载时不抢先 ack，由心跳在视频出现后补发，避免父级误判超时。 */
        sendAck();
      }
    }
  });

  /* 页面更换（手动点章节/刷新/浏览器前进后退，或自动下一节）后：同一标签页若仍处于开课意图，
   * 等新页面的任务 iframe 挂载完成后重新发现任务并自动开始。用户点“停止看课”会清除意图。 */
  function consumeAutoNextResume() {
    if (!isTop()) return;
    try {
      if (!(chrome && chrome.runtime && chrome.runtime.id)) return;
      chrome.runtime.sendMessage({ type: CQ.MSG.AUTO_INTENT_GET }).then(data => {
        if (!data || !data.armed) return;
        autoIntentArmed = true;
        scheduleAutoResume(900);
      }).catch(() => {});
    } catch (e) {}
  }
  consumeAutoNextResume();
  startPageWatch();

  A.__test = { domTasks, classify, inlineJobIds, docPageHint, nextDocButton, broadcastDown, routeToOwner, looksDone, cardText, docTextDone };
})(typeof globalThis !== 'undefined' ? globalThis : self);
