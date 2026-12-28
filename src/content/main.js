/* 学习通AI助手  页面主流程
 * 识别 -> 上报后台 -> (自动/手动)AI 答题 -> 预览/回填 -> (可选)交卷 */
(function (root) {
  'use strict';
  if (root.__cqAiAnswerMain) return;
  root.__cqAiAnswerMain = true;

  const CQ = root.CQ;
  const U = CQ.util;
  const state = {
    cfg: null, scan: null, det: null, map: new Map(),
    answering: false, applying: false, autoSig: null, panelMounted: false, panelClosed: false,
    lastRes: null, lastWasApply: false, localScan: null, agg: null, autoStatus: null
  };

  const isTop = root.top === root; // 仅顶层窗口常驻悬浮窗

  // 总开关：关闭后 AI 答题/回填/交卷全部暂停（识别与面板仍可用）
  function masterOn() { return !state.cfg || state.cfg.masterEnabled !== false; }

  // 学习通自有域名（不含泛 edu.cn）：智能显示仅在以下域名或识别到题目的页面自动弹出
  const CHAOXING_RE = /(^|\.)(chaoxing\.(com|cn)|xueyinonline\.(com|cn))$/i;
  let started = false;

  function siteKey() { return String((root.location && root.location.hostname) || '').toLowerCase().replace(/^www\./, ''); }

  // 已屏蔽站点（含子域名）
  function isBlockedSite() {
    const key = siteKey();
    if (!key) return false;
    const list = (state.cfg && Array.isArray(state.cfg.blockedSites)) ? state.cfg.blockedSites : [];
    return list.some(s => key === s || key.endsWith('.' + s));
  }

  // 是否允许自动弹出悬浮窗：关闭「智能显示」时任意站点；否则学习通域名或识别到题目
  function siteAllowed() {
    if (isBlockedSite()) return false;
    if (state.cfg && state.cfg.smartShow === false) return true;
    if (CHAOXING_RE.test(siteKey())) return true;
    return !!(state.scan && state.scan.questions.length);
  }

  // toast 只在挂载了面板的窗口显示（顶层，或识别到题目的子框架）
  function toast(text, tone, action) { if (state.panelMounted) CQ.panel.toast(text, tone, action); }

  boot();

  async function boot() {
    try {
      if (!document.body) return; // about:blank 子框架等
      state.cfg = await CQ.store.get();
      try { chrome.storage.onChanged.addListener(onStorageChanged); } catch (e) { /* ignore */ }
      if (isBlockedSite()) return; // 已屏蔽本站：不扫描、不弹出、不答题
      await start();
    } catch (e) {
      try { toast('初始化失败：' + e.message, 'err'); } catch (e2) { /* ignore */ }
    }
  }

  async function start() {
    if (started) return;
    started = true;
    applyPasteUnlock();
    let det = { isAnswerPage: false, kind: '未知页面' };
    let scan = null;
    try { scan = CQ.extractor.scan(document); } catch (e) { scan = { questions: [], kind: '识别异常' }; }
    try { det = CQ.extractor.detectPage(document, scan); } catch (e) { /* 识别异常也保留面板 */ }
    state.det = det;
    state.localScan = scan;
    state.scan = scan;
    // 悬浮窗仲裁：每个标签页只显示一个面板（题目最多的框架优先，无题时顶层常驻）
    report(det, state.scan); // 先上报，后台据此仲裁归属
    const wait = !isTop ? 300 : (scan.questions.length ? 0 : 600);
    setTimeout(() => decidePanel(), wait);

    const mo = new MutationObserver(U.debounce(() => { try { CQ.extractor.invalidate(document); } catch (e) { /* ignore */ } rescan(); }, 1200));
    mo.observe(document.documentElement, { childList: true, subtree: true });

    if (state.cfg.autoAnswer && state.cfg.masterEnabled !== false && state.scan.questions.length) {
      state.autoSig = sigOf(state.scan.questions);
      setTimeout(() => answerFlow(), 800);
    }
    chrome.runtime.onMessage.addListener(onMessage);
  }

  // 设置页修改配置（屏蔽/取消屏蔽/智能显示等）后实时生效
  function onStorageChanged(changes, area) {
    if (area !== 'local' || !changes.cqConfig) return;
    state.cfg = CQ.store.normalize(changes.cqConfig.newValue);
    // 配色只作用于已挂载的悬浮窗，不重建 DOM、不动位置；无论面板由哪个脚本挂载都立即生效
    if (CQ.panel && CQ.panel.mounted && CQ.panel.mounted() && CQ.panel.setTheme) CQ.panel.setTheme(state.cfg && state.cfg.panelTheme);
    applyPasteUnlock();
    if ((state.cfg.autoWatch === false || state.cfg.masterEnabled === false) && CQ.autoWatch && CQ.autoWatch.status().active) {
      CQ.autoWatch.stop();
      state.autoStatus = { active: false, status: 'stopped', message: '已暂停自动看课' };
      if (state.panelMounted) updateAutoPanel(state.autoStatus);
    } else if (CQ.autoWatch && CQ.autoWatch.setSpeed && CQ.autoWatch.status().active) {
      // 自动看课运行中修改设置页的倍速：立刻传给当前播放器，无需停止再重启
      CQ.autoWatch.setSpeed(state.cfg.autoWatchSpeed);
    }
    if (isBlockedSite()) { if (state.panelMounted) unmountPanel(); return; }
    if (!started) { start(); return; }
    if (state.panelMounted) updateUi();
    decidePanel();
  }

  /* ---------- 悬浮窗挂载（由后台仲裁：每标签页唯一） ---------- */
  function mountPanel() {
    if (state.panelClosed) return; // 用户点过关闭，刷新页面前不再自动弹出
    if (!siteAllowed()) return; // 已屏蔽 / 非学习通域名且未识别到题目
    if (state.panelMounted && CQ.panel.mounted()) return;
    // 顶层自己接管面板前，先释放题目子框架委托给顶层的远程宿主（销毁旧面板，避免残留结果/状态）
    if (isTop && CQ.panelShell && typeof CQ.panelShell.release === 'function') CQ.panelShell.release(true);
    state.panelMounted = true;
    CQ.panel.mount({ cfg: state.cfg });
    CQ.panel.onConfig = c => {
      if (c && typeof c === 'object') {
        state.cfg = { ...(state.cfg || {}), ...c };
        updateUi();
      }
    };
    CQ.panel.onClose = () => { state.panelMounted = false; state.panelClosed = true; };
    bindPanel();
    updateUi();
    updateAutoPanel(state.autoStatus || { active: false, status: 'idle' });
  }

  function unmountPanel() {
    state.panelMounted = false;
    if (state.agg) {
      state.agg = null;
      if (state.localScan) state.scan = state.localScan;
    }
    try { CQ.panel.destroy(); } catch (e) { /* ignore */ }
  }

  function localQuestions() { return (state.localScan && state.localScan.questions) || []; }
  function aggActive() { return !!(state.agg && state.agg.active); }

  /* 多答题区：顶层向后台收集各可见题目框架的题目，合成一份全局题单（编号 1..N） */
  async function refreshAggregateState(opts) {
    const forceUi = !!(opts && opts.forceUi);
    let r = null;
    try { r = await U.safeSend({ type: CQ.MSG.AGG_SNAPSHOT }); } catch (e) { return false; }
    if (!r || !r.ok || !Array.isArray(r.frames)) return false;
    const frames = r.frames.filter(f => f && Array.isArray(f.questions) && f.questions.length);
    const sig = frames.map(f => f.frameId + ':' + f.questions.map(q =>
      [q.type, String(q.stem || '').slice(0, 160), (q.options || []).map(o => o.key + o.label).join(',')].join('|')
    ).join('\u0001')).join('\u0002');
    const prevSig = state.agg && state.agg.sig;
    const changed = prevSig !== sig;
    const idxMap = new Map();
    const gqs = [];
    for (const f of frames) {
      for (const sq of f.questions) {
        const gq = Object.assign({}, sq, { index: gqs.length + 1 });
        gqs.push(gq);
        idxMap.set(gq.index, { frameId: f.frameId, localIndex: sq.index });
      }
    }
    state.agg = {
      active: true,
      frames: frames.map(f => ({ frameId: f.frameId, kind: f.kind || '', count: f.questions.length })),
      idxMap, sig
    };
    state.scan = { kind: '多答题区', questions: gqs };
    if (changed) {
      if (prevSig !== undefined) {
        state.map = new Map();
        state.lastRes = null;
        state.lastWasApply = false;
        if (state.panelMounted && CQ.panel.showResults) CQ.panel.showResults(null);
      }
      if (state.panelMounted) updateUi();
    } else if (forceUi && state.panelMounted) {
      updateUi();
    }
    return true;
  }

  /* 进入聚合模式（顶层渲染真实面板，子框架不再各自挂面板） */
  async function activateAggregate() {
    if (!state.agg) state.agg = { active: true, frames: [], idxMap: new Map(), sig: '' };
    const ok = await refreshAggregateState();
    if (!ok || !aggActive()) return;
    mountPanel();
  }

  async function decidePanel() {
    try {
      if (!state.cfg || isBlockedSite()) return;
      if (!siteAllowed()) {
        // 非学习通域名且未识别到题目：不自动弹出；已弹出的（题目消失后）收起
        if (state.panelMounted) unmountPanel();
        return;
      }
      const vis = (window.innerWidth > 120 && window.innerHeight > 120);
      const r = await U.safeSend({ type: CQ.MSG.PANEL_DECIDE, count: localQuestions().length, vis });
      if (r && r.ok) {
        if (r.mount) {
          if (r.agg) {
            await activateAggregate();
          } else {
            if (state.agg) { state.agg = null; if (state.localScan) state.scan = state.localScan; }
            mountPanel();
          }
        } else {
          if (state.panelMounted) unmountPanel();
          else if (state.agg) { state.agg = null; if (state.localScan) state.scan = state.localScan; }
        }
      } else {
        // 后台异常/超时：退回旧逻辑，保证面板不至于完全不出现
        if (isTop || (state.scan && state.scan.questions.length)) mountPanel();
      }
    } catch (e) {
      const msg = String((e && e.message) || e);
      if (/context invalidated|cannot access chrome/i.test(msg)) { unmountPanel(); return; } // 孤儿世界：清掉死面板
      if (isTop || (state.scan && state.scan.questions.length)) mountPanel(); // 后台不可达时按旧逻辑兜底
    }
  }

  function sigOf(qs) { return qs.map(q => q.stem.slice(0, 80)).join('|'); }

  async function rescan() {
    try { CQ.extractor.invalidate(document); } catch (e) { /* ignore */ }
    let det = { isAnswerPage: false, kind: '未知页面' };
    let scan;
    try { scan = CQ.extractor.scan(document); } catch (e) { scan = { questions: [], kind: '识别异常' }; }
    try { det = CQ.extractor.detectPage(document, scan); } catch (e) { /* ignore */ }
    const prevLocal = state.localScan ? state.localScan.questions.length : -1;
    state.localScan = scan;
    state.det = det;
    if (aggActive()) {
      const localChanged = scan.questions.length !== prevLocal;
      if (localChanged) {
        report(det, scan);
        decidePanel();
      }
      await refreshAggregateState({ forceUi: localChanged });
      return;
    }
    const prev = state.scan ? state.scan.questions.length : -1;
    state.scan = scan;
    if (scan.questions.length !== prev) {
      updateUi();
      report(det, scan);
      decidePanel();
      const sig = sigOf(scan.questions);
      if (state.cfg.autoAnswer && state.cfg.masterEnabled !== false && scan.questions.length && sig !== state.autoSig) {
        state.autoSig = sig;
        answerFlow();
      }
    }
  }

  function updateUi() {
    if (CQ.panel.setTheme) CQ.panel.setTheme(state.cfg && state.cfg.panelTheme);
    if (CQ.panel.setAutoSpeed) CQ.panel.setAutoSpeed(state.cfg && state.cfg.autoWatchSpeed);
    if (CQ.panel.setPasteUnlocked) CQ.panel.setPasteUnlocked(!isBlockedSite() && !!state.cfg && state.cfg.unlockPaste !== false);
    const qs = state.scan ? state.scan.questions : [];
    if (!qs.length) {
      CQ.panel.setStatus('未识别到题目，点击识别重试', '');
      CQ.panel.setStats(state.det && state.det.isAnswerPage
        ? '已识别为答题页但未提取到题目，点「识别」重试'
        : '当前页面未识别为答题页（视频/资料页无题目属正常）。如在答题页，点「识别」重试');
      CQ.panel.setFoot('模型：' + (state.cfg.model || '未配置'));
      return;
    }
    const byType = {};
    qs.forEach(q => { byType[q.type] = (byType[q.type] || 0) + 1; });
    const desc = Object.keys(byType).map(t => CQ.TYPE_LABELS[t] + '  ' + byType[t]).join('  ');
    CQ.panel.setStats(`已识别 ${qs.length} 题（${state.scan.kind || ''}）：${desc}`);
    CQ.panel.setStatus(state.cfg.masterEnabled === false ? '总开关已关闭，AI 功能已暂停' : '已就绪，点击AI 答题开始', state.cfg.masterEnabled === false ? '' : 'ok');
    CQ.panel.setFoot('模型：' + (state.cfg.model || '未配置') + (state.cfg.enableCache ? '  缓存开' : '  缓存关'));
  }

  function bindPanel() {
    CQ.panel.on('rescan', () => { rescan(); toast('已重新识别'); });
    CQ.panel.on('answer', () => answerFlow());
    CQ.panel.on('apply', () => {
      if (!state.map.size) { toast('还没有答案，请先AI 答题', 'err'); return; }
      applyFlow();
    });
    CQ.panel.on('clear', async () => {
      try { await clearAllAnswers(); } catch (e) { /* ignore */ }
      CQ.panel.setStatus('已清空答案，点击AI 答题重新生成', '');
      toast('已清空');
    });
    CQ.panel.on('submit', () => submitFlow());
    CQ.panel.on('block', () => blockSite());
    CQ.panel.on('retry', idxs => retryFlow(idxs));
    CQ.panel.on('paste', () => togglePasteUnlock());
    CQ.panel.on('autowatch', toggleAutoWatch);
  }

  function updateAutoPanel(st) {
    state.autoStatus = st || { active: false, status: 'idle' };
    if (state.panelMounted && CQ.panel.setAutoStatus) CQ.panel.setAutoStatus(state.autoStatus);
  }

  async function toggleAutoWatch() {
    if (!CQ.autoWatch) { toast('自动看课模块未加载', 'err'); return; }
    const cur = CQ.autoWatch.status();
    if (cur.active) {
      await CQ.autoWatch.stop();
      updateAutoPanel({ active: false, status: 'stopped', message: '已暂停自动看课' });
      toast('已暂停自动看课');
      return;
    }
    const r = await CQ.autoWatch.start();
    if (r && r.status) updateAutoPanel(r.status);
  }

  /* ---------- 粘贴解锁（默认自动解除网页对粘贴的限制；可在悬浮窗点「粘贴」临时开关） ---------- */
  function applyPasteUnlock() {
    try {
      const on = !isBlockedSite() && !!state.cfg && state.cfg.unlockPaste !== false;
      if (CQ.pasteUnlock) CQ.pasteUnlock.setEnabled(on);
      if (state.panelMounted) CQ.panel.setPasteUnlocked(on);
    } catch (e) { /* ignore */ }
  }

  async function togglePasteUnlock() {
    try {
      const cur = await CQ.store.get();
      const on = !(cur.unlockPaste !== false);
      const next = { ...cur, unlockPaste: on };
      state.cfg = await CQ.store.set(next);
      applyPasteUnlock();
      updateUi();
      toast(on ? '已开启粘贴解锁：网页输入框/编辑器可直接粘贴' : '已关闭粘贴解锁');
    } catch (e) { /* ignore */ }
  }

  function renderResults(res, applied) {
    state.lastRes = res || null;
    state.lastWasApply = !!applied;
    CQ.panel.showResults(res, state.map);
  }

  /* ---------- 屏蔽本站（不再自动弹出悬浮窗，可在设置中心取消，或立即撤销） ---------- */
  function blockSite() {
    const key = siteKey();
    if (!key) return;
    const cur = state.cfg || {};
    if ((cur.blockedSites || []).includes(key)) { unmountPanel(); return; }
    const next = { ...cur, blockedSites: [...(cur.blockedSites || []), key] };
    state.cfg = next;
    CQ.store.set(next);
    applyPasteUnlock();
    unmountPanel();
    if (next.blockHint !== false) {
      CQ.panel.toast('已屏蔽 ' + key + '：以后不再弹出悬浮窗（可在设置中心取消屏蔽）', '', {
        label: '撤销',
        fn: () => undoBlockSite(key)
      });
    }
  }

  async function undoBlockSite(key) {
    try {
      const cur = await CQ.store.get();
      const next = { ...cur, blockedSites: (cur.blockedSites || []).filter(s => s !== key) };
      state.cfg = await CQ.store.set(next);
      applyPasteUnlock();
      if (!isBlockedSite() && siteAllowed()) decidePanel();
    } catch (e) { /* ignore */ }
  }

  /* ---------- AI 答题 ---------- */
  async function answerFlow() {
    if (state.answering) return;
    if (isBlockedSite()) return;
    if (!masterOn()) { toast('总开关已关闭，AI 答题已暂停', 'err'); return; }
    state.cfg = await CQ.store.get();
    if (aggActive()) {
      await refreshAggregateState();
    } else {
      const scan = CQ.extractor.scan(document);
      state.localScan = scan;
      state.scan = scan;
    }
    const qs = (state.scan && state.scan.questions) || [];
    if (!qs.length) {
      CQ.panel.setStatus('未识别到题目', 'err');
      toast('未识别到题目，请确认处于答题页', 'err');
      return;
    }
    if (!state.cfg.apiKey && !/authorization/i.test(state.cfg.extraHeaders || '')) {
      CQ.panel.setStatus('未配置 API Key', 'err');
      toast('请先在设置中填写 API Key', 'err');
      CQ.runtime = (typeof chrome !== 'undefined' && chrome.runtime) || null;
      if (chrome.runtime && chrome.runtime.openOptionsPage) chrome.runtime.openOptionsPage();
      return;
    }
    state.answering = true;
    state.map = new Map();
    CQ.panel.setBusy(true);
    const payload = qs.map(q => CQ.extractor.serialize(q));
    const batches = U.chunk(payload, state.cfg.batchSize);
    CQ.panel.setStatus(`正在请求模型（${payload.length} 题，${batches.length} 轮）`, 'busy');
    let failRounds = 0, verifyTot = null;
    for (let i = 0; i < batches.length; i++) {
      if (i > 0) {
        CQ.panel.setStatus(`模型作答中 ${i}/${batches.length} `, 'busy');
        await U.sleep(state.cfg.requestDelayMs);
      }
      try {
        const r = await U.safeSend({ type: CQ.MSG.ANSWER, questions: batches[i] });
        if (!r || !r.ok) {
          failRounds++;
          toast(`第 ${i + 1} 轮失败：${(r && r.error) || '未知错误'}`, 'err');
        } else if (r.map) {
          for (const [k, v] of Object.entries(r.map)) state.map.set(Number(k), v);
        }
        if (r.verify) {
          verifyTot = verifyTot || { consistent: 0, rewritten: 0, failed: 0 };
          verifyTot.consistent += r.verify.consistent || 0;
          verifyTot.rewritten += r.verify.rewritten || 0;
          verifyTot.failed += r.verify.failed || 0;
        }
      } catch (e) {
        failRounds++;
        toast(`第 ${i + 1} 轮异常：${(e && e.message) || e}`, 'err');
      }
    }
    state.answering = false;
    CQ.panel.setBusy(false);

    const got = state.map.size;
    if (!got) {
      CQ.panel.setStatus('没有拿到任何答案，请检查 API 配置与网络', 'err');
      report(null, state.scan, false);
      return;
    }
    const missing = qs.filter(q => !state.map.has(q.index)).length;

    if (state.cfg.previewFirst) {
      const res = buildPreview(qs);
      renderResults(res, false);
      const low = res.skipped.filter(it => it.lowConf).length;
      CQ.panel.setStatus(low ? `已生成 ${got}/${qs.length} 题答案，${low} 题置信度过低未填写，可点「重试」` : `已生成 ${got}/${qs.length} 题答案，核对后点应用填写`, 'ok');
      const vTxt = verifyTot ? `  检测 一致${verifyTot.consistent} 重答${verifyTot.rewritten}${verifyTot.failed ? ' 失败' + verifyTot.failed : ''}` : '';
      CQ.panel.setFoot(`模型 ${state.cfg.model}  未生成 ${missing} 题  失败 ${failRounds} 轮${vTxt}`);
      if (low) toast(`有 ${low} 题置信度过低未填写，点「重试」让 AI 输出最可能答案`, '', { label: '重试', fn: () => retryFlow() });
      else toast(`已生成 ${got}/${qs.length} 题答案`);
    } else {
      await applyFlow();
    }
    report(null, state.scan, true);
  }

  function buildPreview(qs) {
    const pending = [], skipped = [], failed = [];
    const thr = Number(state.cfg.minConfidence || 0);
    for (const q of qs) {
      const v = state.map.get(q.index);
      if (!v || !v.answer || !v.answer.length) {
        skipped.push({ index: q.index, type: q.type, reason2: '模型未给出答案', canRetry: true });
      } else if (typeof v.confidence === 'number' && v.confidence < thr && !v.retryBest) {
        skipped.push({ index: q.index, type: q.type, answer: v.answer, confidence: v.confidence, reason: v.reason, reason2: '置信度 ' + v.confidence.toFixed(2) + ' 低于阈值 ' + thr.toFixed(2) + '，未填写', lowConf: true, canRetry: true });
      } else {
        pending.push({ index: q.index, type: q.type, answer: v.answer, confidence: v.confidence, reason: v.reason, reason2: v.retryBest ? ('已重试：采用最可能答案' + (v.reason ? '（' + v.reason + '）' : '')) : v.reason2 });
      }
    }
    return { pending, skipped, failed, total: qs.length };
  }

  /* ---------- 回填 / 交卷 ---------- */
  async function clearAllAnswers() {
    if (aggActive()) {
      try {
        await U.safeSend({ type: CQ.MSG.AGG_CLEAR, frameIds: state.agg.frames.map(f => f.frameId) });
      } catch (e) { /* ignore */ }
    } else {
      try { await CQ.filler.clear(localQuestions()); } catch (e) { /* ignore */ }
    }
    state.map = new Map();
    state.lastRes = null;
    state.lastWasApply = false;
    CQ.panel.showResults(null);
  }

  /* 多答题区回填：按全局题号分发到各自框架，并把结果映射回全局题号 */
  async function applyAggregate(qs, map, cfg) {
    const res = { applied: [], skipped: [], failed: [], total: qs.length };
    if (!state.agg || !state.agg.idxMap) {
      for (const q of qs) res.failed.push({ index: q.index, type: q.type, reason: '未找到题目所属答题区' });
      return res;
    }
    const targets = new Map();
    for (const q of qs) {
      const m = state.agg.idxMap.get(q.index);
      if (!m) continue;
      let t = targets.get(m.frameId);
      if (!t) { t = { frameId: m.frameId, map: {}, targetIndexes: [] }; targets.set(m.frameId, t); }
      t.targetIndexes.push(q.index);
      const v = map.get(q.index);
      if (v) t.map[m.localIndex] = v;
    }
    let resp = null;
    try {
      resp = await U.safeSend({
        type: CQ.MSG.AGG_APPLY, cfg,
        targets: Array.from(targets.values()).map(t => ({ frameId: t.frameId, map: t.map }))
      });
    } catch (e) { resp = null; }
    const results = (resp && resp.results) || [];
    const doneFrames = new Set();
    for (const item of results) {
      const t = targets.get(item.frameId);
      if (!t) continue;
      doneFrames.add(item.frameId);
      if (!item.ok) {
        for (const gi of t.targetIndexes) {
          const q = qs.find(x => x.index === gi);
          res.failed.push({ index: gi, type: q ? q.type : '', reason: '子答题区未响应：' + (item.error || '未知错误') });
        }
        continue;
      }
      const localToGlobal = new Map();
      for (const [gi, m] of state.agg.idxMap) {
        if (m.frameId === item.frameId) localToGlobal.set(m.localIndex, gi);
      }
      const rr = item.res || { applied: [], skipped: [], failed: [] };
      for (const key of ['applied', 'skipped', 'failed']) {
        for (const it of (rr[key] || [])) {
          const gi = localToGlobal.get(Number(it.index));
          if (gi === undefined) continue;
          res[key].push(Object.assign({}, it, { index: gi }));
        }
      }
    }
    for (const [frameId, t] of targets) {
      if (doneFrames.has(frameId)) continue;
      for (const gi of t.targetIndexes) {
        const q = qs.find(x => x.index === gi);
        res.failed.push({ index: gi, type: q ? q.type : '', reason: '子答题区未响应' });
      }
    }
    return res;
  }

  async function applyFlow() {
    if (state.applying) return;
    if (!masterOn()) { toast('总开关已关闭，回填已暂停', 'err'); return; }
    state.applying = true;
    let res;
    try {
      const qs = state.scan.questions;
      res = aggActive() ? await applyAggregate(qs, state.map, state.cfg) : await CQ.filler.apply(qs, state.map, state.cfg);
    } catch (e) {
      state.applying = false;
      toast('回填失败：' + ((e && e.message) || e), 'err');
      return;
    }
    state.applying = false;
    renderResults(res, true);
    const n = res.applied.length;
    const low = res.skipped.filter(it => it.lowConf).length;
    const parts = [`已填写 ${n} 题`];
    if (res.skipped.length) parts.push(`跳过 ${res.skipped.length}`);
    if (low) parts.push(`其中置信度过低 ${low} 题`);
    if (res.failed.length) parts.push(`失败 ${res.failed.length}`);
    CQ.panel.setStatus(parts.join('，'), n ? 'ok' : 'err');
    if (low) toast(`${parts.join('，')}；可点「重试」让 AI 输出最可能答案`, '', { label: '重试', fn: () => retryFlow() });
    else toast(parts.join('，'));
    report(null, state.scan, true);
    if (state.cfg.autoSubmit) setTimeout(() => submitFlow(true), 600);
  }

  /* ---------- 重试：对低置信度未填写 / 未生成 / 填写失败的题重新请求，采用模型给出的最可能答案 ---------- */
  async function retryFlow(indices) {
    if (state.answering) return;
    if (isBlockedSite()) return;
    if (!masterOn()) { toast('总开关已关闭，重试已暂停', 'err'); return; }
    try {
      state.cfg = await CQ.store.get();
      if (aggActive()) {
        await refreshAggregateState();
      } else {
        const scan = CQ.extractor.scan(document);
        state.localScan = scan;
        state.scan = scan;
      }
      const qs = (state.scan && state.scan.questions) || [];
      if (!qs.length) { CQ.panel.setStatus('未识别到题目', 'err'); toast('未识别到题目，请确认处于答题页', 'err'); return; }
      if (!state.cfg.apiKey && !/authorization/i.test(state.cfg.extraHeaders || '')) {
        CQ.panel.setStatus('未配置 API Key', 'err');
        toast('请先在设置中填写 API Key', 'err');
        if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.openOptionsPage) chrome.runtime.openOptionsPage();
        return;
      }
      let want = null;
      if (Array.isArray(indices) && indices.length) want = new Set(indices.map(Number));
      let targets;
      if (want) {
        targets = qs.filter(q => want.has(q.index));
      } else {
        const bad = new Set();
        const res = state.lastRes;
        if (res) {
          for (const it of (res.skipped || []).concat(res.failed || [])) bad.add(it.index);
          for (const q of qs) {
            const v = state.map.get(q.index);
            if (!v || !v.answer || !v.answer.length) bad.add(q.index);
          }
        }
        targets = (!res || !state.map.size) ? qs : qs.filter(q => bad.has(q.index));
      }
      if (!targets.length) { toast('没有需要重试的题目'); return; }
      state.answering = true;
      CQ.panel.setBusy(true);
      const payload = targets.map(q => CQ.extractor.serialize(q));
      const batches = U.chunk(payload, state.cfg.batchSize);
      CQ.panel.setStatus(`正在重试 ${payload.length} 题，让 AI 输出最可能的答案`, 'busy');
      let okCount = 0, failRounds = 0, lastErr = '';
      for (let i = 0; i < batches.length; i++) {
        if (i > 0) {
          CQ.panel.setStatus(`重试中 ${i + 1}/${batches.length} 轮`, 'busy');
          await U.sleep(state.cfg.requestDelayMs);
        }
        try {
          const r = await U.safeSend({ type: CQ.MSG.ANSWER, questions: batches[i], retry: true });
          if (!r || !r.ok) {
            failRounds++;
            lastErr = (r && r.error) || '未知错误';
            toast(`重试第 ${i + 1} 轮失败：${lastErr}`, 'err');
          } else if (r.map) {
            for (const [k, v] of Object.entries(r.map)) {
              if (!v || !Array.isArray(v.answer) || !v.answer.length) continue;
              state.map.set(Number(k), Object.assign({}, v, { retryBest: true }));
              okCount++;
            }
          }
        } catch (e) {
          failRounds++;
          lastErr = (e && e.message) || String(e);
          toast(`重试第 ${i + 1} 轮异常：${lastErr}`, 'err');
        }
      }
      state.answering = false;
      CQ.panel.setBusy(false);
      if (!okCount) {
        CQ.panel.setStatus('重试未获得答案：' + (lastErr || '模型未给出答案'), 'err');
        report(null, state.scan, true);
        return;
      }
      if (state.lastWasApply) {
        await applyFlow();
      } else {
        const res = buildPreview(qs);
        renderResults(res, false);
        CQ.panel.setStatus(`重试完成：已为 ${okCount} 题输出最可能答案，核对后点应用填写`, 'ok');
        const lowLeft = res.skipped.filter(it => it.lowConf).length;
        CQ.panel.setFoot(`模型 ${state.cfg.model}  重试 ${okCount}/${targets.length} 题` + (lowLeft ? `  仍低置信 ${lowLeft} 题` : '') + (failRounds ? `  失败 ${failRounds} 轮` : ''));
        toast(`重试完成，已输出 ${okCount} 题最可能答案`);
      }
      report(null, state.scan, true);
    } catch (e) {
      state.answering = false;
      try { CQ.panel.setBusy(false); CQ.panel.setStatus('重试失败：' + ((e && e.message) || e), 'err'); } catch (e2) { /* ignore */ }
    }
  }

  function submitFlow(silent, localOnly) {
    if (!masterOn()) { toast('总开关已关闭，交卷已暂停', 'err'); return; }
    if (aggActive() && !localOnly) {
      const doAggSubmit = () => {
        U.safeSend({ type: CQ.MSG.AGG_SUBMIT, frameIds: state.agg.frames.map(f => f.frameId) }).then(r => {
          if (r && r.ok) toast('已向 ' + r.count + ' 个答题区发送交卷点击，请留意页面确认弹窗');
          else toast('交卷请求发送失败，请在各答题区手动交卷', 'err');
        }).catch(() => toast('交卷请求发送失败，请手动交卷', 'err'));
        if (state.cfg.autoNext) nextChapterFlow();
      };
      if (silent || window.confirm('确定要提交试卷吗？含有题目的答题区会同时被交卷，提交后一般无法修改。')) doAggSubmit();
      return;
    }
    const btn = findSubmitButton();
    if (!btn) {
      toast('未找到提交按钮，请手动交卷', 'err');
      return;
    }
    const doSubmit = () => {
      const r = btn.getBoundingClientRect();
      const opts = { bubbles: true, cancelable: true, view: root, clientX: r.left + 4, clientY: r.top + 4 };
      try {
        btn.dispatchEvent(new MouseEvent('click', opts));
        if (typeof btn.click === 'function' && btn.tagName !== 'A') btn.click();
      } catch (e) { /* ignore */ }
      toast('已点击交卷按钮，请留意页面确认弹窗');
      if (state.cfg.autoNext) nextChapterFlow();
    };
    if (silent || window.confirm('确定要提交试卷吗？提交后一般无法修改。')) doSubmit();
  }

  function findSubmitButton() {
    const cands = document.querySelectorAll('a,button,input[type=submit],input[type=button],div[class*=btn i],span[class*=btn i],div[class*=Btn i],a[class*=Btn i]');
    for (const el of Array.from(cands)) {
      const t = U.norm(el.innerText || el.value || '');
      if (!t) continue;
      if (/^(立即交卷|确定交卷|确认交卷|提交试卷|交卷|确认提交|提交并查看结果)$/.test(t)) {
        const r = el.getBoundingClientRect();
        if (r.width > 0 && r.height > 0) return el;
      }
      const oc = String(el.getAttribute('onclick') || '');
      if (/submit|交卷|saveExam|handin/i.test(oc)) return el;
    }
    return null;
  }

  /* ---------- 交卷后自动跳转下一章节 ---------- */
  function nextChapterFlow() {
    const attempts = [2500, 4000, 6000, 8500];
    let done = false;
    for (let i = 0; i < attempts.length; i++) {
      setTimeout(() => {
        if (done) return;
        const el = findNextChapterBtn();
        if (!el) {
          if (i === attempts.length - 1) toast('自动跳转：未找到下一章节入口，请手动跳转', '');
          return;
        }
        done = true;
        const r = el.getBoundingClientRect();
        const opts = { bubbles: true, cancelable: true, view: root, clientX: r.left + 4, clientY: r.top + 4 };
        try {
          el.dispatchEvent(new MouseEvent('click', opts));
          if (typeof el.click === 'function' && el.tagName !== 'A') el.click();
        } catch (e) { /* ignore */ }
        toast('已点击下一章节入口，正在跳转', 'ok');
      }, attempts[i]);
    }
  }

  function findNextChapterBtn() {
    const cands = document.querySelectorAll('a,button,div[class*=btn i],span[class*=btn i],[class*=next i],[class*=catalog i],.jb_btn');
    for (const el of Array.from(cands)) {
      const t = U.norm(el.innerText || el.value || el.getAttribute('title') || '');
      if (!t || t.length > 14) continue;
      if (/^(下一章节|下一章|下一节|下一课|下一任务|继续下一节|继续学习|next)$/.test(t)) {
        const r = el.getBoundingClientRect();
        if (r.width > 0 && r.height > 0) return el;
      }
    }
    return null;
  }

  /* ---------- 上报后台 ---------- */
  function report(det, scan, answered) {
    try {
      const d = det || CQ.extractor.detectPage(document);
      const qs = localQuestions();
      U.safeSend({
        type: CQ.MSG.REPORT,
        kind: d.kind, count: qs.length,
        hasApiKey: !!(state.cfg && state.cfg.apiKey),
        answered: !!answered
      }).catch(() => {});
    } catch (e) { /* ignore */ }
  }

  function onMessage(msg, sender, sendResponse) {
    if (msg && msg.type === CQ.MSG.AUTO_STATUS) {
      if (isTop) updateAutoPanel(msg.status || { active: false, status: 'idle' });
      return;
    }
    if (!msg || msg.type !== CQ.MSG.PAGE_CMD) return;
    (async () => {
      let r = { ok: true };
      switch (msg.cmd) {
        case 'ping': break; // 后台存活探测
        case 'mount':
          if (siteAllowed() && !isBlockedSite()) {
            if (msg.agg) {
              if (!state.agg) state.agg = { active: true, frames: [], idxMap: new Map(), sig: '' };
              await activateAggregate();
            } else {
              if (state.agg) { state.agg = null; if (state.localScan) state.scan = state.localScan; }
              mountPanel();
            }
          }
          break;
        case 'unmount': unmountPanel(); break;
        case 'agg-refresh':
          if (msg.agg === false) {
            if (state.agg) { state.agg = null; if (state.localScan) state.scan = state.localScan; }
            if (state.panelMounted) updateUi();
          } else {
            if (!state.agg) state.agg = { active: true, frames: [], idxMap: new Map(), sig: '' };
            await refreshAggregateState({ forceUi: true });
          }
          break;
        case 'snapshot': {
          const local = state.localScan || state.scan || { questions: [], kind: '' };
          r = {
            ok: true, kind: local.kind || '',
            questions: (local.questions || []).map(q => CQ.extractor.serialize(q))
          };
          break;
        }
        case 'agg-apply': {
          try {
            const local = state.localScan || { questions: [] };
            const items = local.questions || [];
            const m = new Map(Object.entries(msg.map || {}).map(([k, v]) => [Number(k), v]));
            const rr = await CQ.filler.apply(items, m, msg.cfg || state.cfg);
            // 顶层同时是聚合器时，state.map/lastRes 保存的是全局题单的结果，不能被本地小图覆盖
            if (!(isTop && aggActive())) {
              state.map = m;
              state.lastRes = rr;
              state.lastWasApply = true;
            }
            r = { ok: true, res: rr };
          } catch (e) {
            r = { ok: false, error: String((e && e.message) || e) };
          }
          break;
        }
        case 'agg-clear': {
          try {
            const local = state.localScan || { questions: [] };
            await CQ.filler.clear(local.questions || []);
            state.map = new Map();
            state.lastRes = null;
            state.lastWasApply = false;
            r = { ok: true };
          } catch (e) {
            r = { ok: false, error: String((e && e.message) || e) };
          }
          break;
        }
        case 'agg-submit': submitFlow(true, true); break;
        case 'rescan': rescan(); break;
        case 'answer': await answerFlow(); break;
        case 'apply':
          if (!state.map.size) r = { ok: false, error: '还没有答案' };
          else await applyFlow();
          break;
        case 'clear':
          await clearAllAnswers();
          break;
        case 'submit': submitFlow(); break;
        case 'status':
          r = { ok: true, det: CQ.extractor.detectPage(document) };
          break;
        default: r = { ok: false, error: 'unknown cmd' };
      }
      sendResponse(r);
    })();
    return true;
  }
})(typeof globalThis !== 'undefined' ? globalThis : self);
