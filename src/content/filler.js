/* 学习通 AI 自动答题助手  答案回填
 * 选择题：点击可见选项行 + 兜底强制选中并派发事件；
 * 填空/简答：UEditor 富文本(iframe/UE API) -> contenteditable -> textarea/input。 */
(function (root) {
  'use strict';
  const CQ = (root.CQ = root.CQ || {});
  const U = CQ.util;
  const F = (CQ.filler = CQ.filler || {});
  F.lastResult = null;

  F.apply = async function (questions, map, cfg) {
    const res = { applied: [], skipped: [], failed: [], total: questions.length };
    for (const q of questions) {
      const v = map.get(q.index);
      if (!v || !v.answer || !v.answer.length) {
        res.skipped.push({ index: q.index, type: q.type, reason: '模型未给出答案', canRetry: true });
        continue;
      }
      if (typeof v.confidence === 'number' && v.confidence < (cfg.minConfidence || 0) && !v.retryBest) {
        res.skipped.push({ index: q.index, type: q.type, answer: v.answer, confidence: v.confidence, lowConf: true, canRetry: true, reason: '置信度 ' + v.confidence.toFixed(2) + ' 低于阈值 ' + Number(cfg.minConfidence || 0).toFixed(2) + '，未填写' });
        continue;
      }
      let ok = false;
      try { ok = await fillQuestion(q, v.answer); } catch (e) { ok = false; }
      (ok ? res.applied : res.failed).push({
        index: q.index, type: q.type, answer: v.answer,
        confidence: v.confidence, reason: v.reason || '', canRetry: true
      });
    }
    F.lastResult = res;
    return res;
  };

  async function fillQuestion(q, answer) {
    switch (q.type) {
      case 'single': case 'multiple': case 'judge': return fillChoice(q, answer);
      case 'fill': case 'short': return await fillText(q, answer);
      default:
        if ((q.els.inputs || []).length) return fillChoice(q, answer);
        if ((q.els.texts || []).length) return await fillText(q, answer);
        return false;
    }
  }

  /* ---------- 选择题 ---------- */
  function fillChoice(q, answer) {
    const keys = matchKeys(q, answer);
    if (!keys.size) return false;
    let ok = false;
    for (const key of keys) {
      const inp = inputForKey(q, key);
      if (inp && setChoice(inp)) ok = true;
      else {
        // 无 input 的自定义可点击选项：直接点击选项行元素
        const row = optionRowEl(q, key);
        if (row) { clickAt(row); ok = true; }
      }
    }
    return ok;
  }

  function matchKeys(q, answer) {
    const keys = new Set();
    const opts = q.options || [];
    const byKey = new Map(opts.map(o => [o.key, o]));

    if (q.type === 'judge') {
      const pos = new Set(['对', '正确', '是', 'T', 'TRUE', '\u221A', 'Y', 'YES']);
      const neg = new Set(['错', '错误', '否', 'F', 'FALSE', '\u00D7', 'X', 'N', 'NO']);
      const wants = (answer || []).map(a => String(a).trim().toUpperCase());
      const wantPos = wants.some(a => pos.has(a));
      const wantNeg = wants.some(a => neg.has(a));
      if (wantPos || wantNeg) {
        for (const o of opts) {
          const l = U.norm(o.label);
          const lUp = l.toUpperCase();
          const isPos = pos.has(lUp) || /^(对|正确|是|\u221A)/.test(l);
          const isNeg = neg.has(lUp) || /^(错|错误|否|\u00D7)/.test(l);
          if (wantPos && isPos) keys.add(o.key);
          if (wantNeg && isNeg) keys.add(o.key);
        }
        if (keys.size) return keys;
      }
    }

    for (const a of answer || []) {
      const s = String(a).trim();
      const up = s.toUpperCase();
      if (/^[A-H]$/.test(up) && byKey.has(up)) { keys.add(up); continue; }
      if (/^[A-Ha-h]{2,}$/.test(s)) { for (const c of s.toUpperCase()) if (byKey.has(c)) keys.add(c); continue; }
      // 按选项文字匹配
      const hit = opts.find(o => {
        const l = U.norm(o.label);
        return l === s || (s.length > 1 && (l.startsWith(s) || l.includes(s)));
      });
      if (hit) keys.add(hit.key);
    }
    return keys;
  }

  function inputForKey(q, key) {
    const inputs = q.els.inputs || [];
    for (const inp of inputs) if (String(inp.value || '').toUpperCase() === key) return inp;
    for (const inp of inputs) {
      const row = inp.closest('label,li,.option,tr,.mark_item') || inp.parentElement;
      const t = U.norm(row ? (row.innerText || row.textContent || '') : '');
      if (t && (t === key || t.startsWith(key + '、') || t.startsWith(key + '.') || t.startsWith(key + '．') ||
        t.startsWith(key + ',') || t.startsWith(key + '，') || t.startsWith(key + ':') || t.startsWith(key + '：'))) return inp;
    }
    const i = (q.options || []).findIndex(o => o.key === key);
    if (i >= 0 && inputs[i]) return inputs[i];
    return null;
  }

  /* 无 input 的自定义选项：在容器内按 key/文字找可点击行 */
  function optionRowEl(q, key) {
    if (!q.el || !q.el.querySelectorAll) return null;
    const opt = (q.options || []).find(o => o.key === key);
    const txt = opt ? U.norm(opt.label) : '';
    const cands = [];
    q.el.querySelectorAll('label,li,.option,.answerOption,tr,.mark_item,p,div').forEach(r => {
      if (r === q.el) return;
      if (r.getClientRects && r.getClientRects().length === 0) return;
      const t = U.norm(r.innerText || r.textContent || '').slice(0, 80);
      if (!t || t.length > 40) return;
      if (t === key || t === txt || t.startsWith(key + '、') || t.startsWith(key + '.') || t.startsWith(key + '．') ||
        t.startsWith(key + ',') || t.startsWith(key + '，') || t.startsWith(key + ':') || t.startsWith(key + '：')) { cands.push(r); return; }
      if (txt && t.includes(txt)) cands.push(r);
    });
    if (!cands.length) return null;
    cands.sort((a, b) => U.norm(a.innerText || '').length - U.norm(b.innerText || '').length);
    return cands[0];
  }

  function setChoice(inp) {
    if (!inp || inp.disabled) return false;
    // 学习通经常隐藏原生 input，用自定义行渲染：优先点击可见的行/标签
    let target = null;
    const label = inp.closest('label');
    const row = inp.closest('li,.option,.mark_item,tr') || inp.parentElement;
    const rowVisible = row && row.getClientRects().length > 0;
    if (rowVisible) target = row;
    else if (label && label.getClientRects().length > 0) target = label;
    else target = inp;
    clickAt(target);
    if (inp.checked) return true;
    if (target !== inp) { clickAt(inp); if (inp.checked) return true; }
    // 兜底：直接置位并派发事件
    try {
      const desc = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(inp), 'checked');
      if (desc && desc.set) desc.set.call(inp, true); else inp.checked = true;
    } catch (e) { inp.checked = true; }
    fire(inp, 'change');
    fire(inp, 'input');
    return !!inp.checked;
  }

  function clickAt(el) {
    if (!el) return;
    const r = el.getBoundingClientRect();
    const opts = {
      bubbles: true, cancelable: true, view: root,
      clientX: r.left + Math.min(Math.max(r.width / 2, 1), 8),
      clientY: r.top + Math.min(Math.max(r.height / 2, 1), 8)
    };
    try {
      el.dispatchEvent(new MouseEvent('mousedown', opts));
      el.dispatchEvent(new MouseEvent('mouseup', opts));
      el.dispatchEvent(new MouseEvent('click', opts));
    } catch (e) { /* ignore */ }
  }

  /* ---------- 填空 / 简答 ---------- */
  /* ---------- 学习通 dowork 作业/考试填空题结构 ---------- */
  /* UEditor 是页面主世界对象，内容脚本（隔离世界）拿不到 window.UE。
   * 旧版把内联 <script> 插入页面事件桥：在真实 Edge 下内联脚本不执行/被 CSP 拦，桥永远不生效，
   * 结果只改了隐藏 textarea.value 却返回成功（「填空题无法自动填充」的根因）。
   * 现在改为外链 web_accessible_resource 主世界脚本，经 documentElement 上的 DOM 属性双向通信。 */
  const UE_REQ_ATTR = 'data-cq-ue-request';
  const UE_RES_ATTR = 'data-cq-ue-result';
  let ueBridgePromise = null;
  let ueReqSeq = 0;

  function ueBridgeReady() {
    try { return root.document.documentElement.getAttribute('data-cq-ue-main') === '1'; } catch (e) { return false; }
  }

  function ensureUeBridge() {
    if (ueBridgeReady()) return Promise.resolve(true);
    if (ueBridgePromise) return ueBridgePromise;
    ueBridgePromise = new Promise(resolve => {
      let done = false;
      const finish = ok => { if (done) return; done = true; resolve(!!ok); };
      try {
        const doc = root.document;
        const old = doc.getElementById('__cq_ue_fill_script');
        if (old) old.remove();
        const s = doc.createElement('script');
        s.id = '__cq_ue_fill_script';
        s.src = root.chrome.runtime.getURL('src/content/ue-fill-main.js');
        s.async = false;
        s.addEventListener('load', () => { setTimeout(() => { if (ueBridgeReady()) finish(true); }, 30); });
        s.addEventListener('error', () => finish(false));
        (doc.head || doc.documentElement).appendChild(s);
        const t0 = Date.now();
        const tick = () => {
          if (done) return;
          if (ueBridgeReady()) { finish(true); return; }
          if (Date.now() - t0 > 2500) { finish(false); return; }
          setTimeout(tick, 50);
        };
        setTimeout(tick, 40);
      } catch (e) { finish(false); }
    }).then(ok => {
      if (!ok) ueBridgePromise = null;
      return ok;
    });
    return ueBridgePromise;
  }

  async function pageSetUE(el, text) {
    try {
      const name = el && el.getAttribute ? (el.getAttribute('name') || el.getAttribute('id') || '') : '';
      if (!name) return false;
      const ready = await ensureUeBridge();
      if (!ready) return false;
      const host = root.document.documentElement;
      const rid = 'u' + (++ueReqSeq) + '_' + Date.now();
      const payload = JSON.stringify({ rid, name, text: String(text == null ? '' : text) });
      try { host.setAttribute(UE_RES_ATTR, ''); } catch (e) { /* ignore */ }
      host.setAttribute(UE_REQ_ATTR, payload);
      try { host.dispatchEvent(new Event('__cq_ue_request')); } catch (e) { /* ignore */ }
      const t0 = Date.now();
      while (Date.now() - t0 < 2500) {
        await U.sleep(40);
        try {
          const raw = host.getAttribute(UE_RES_ATTR);
          if (!raw) continue;
          const res = JSON.parse(raw);
          if (res && res.rid === rid) return !!res.ok;
        } catch (e) { /* ignore */ }
      }
      return false;
    } catch (e) { return false; }
  }

  /* 在题目容器里找 UEditor 的编辑区 iframe：真实结构里 iframe 只有 id="ueditor_0"，
   * class 为空（不是旧代码假设的 iframe.edui-body-frame）。 */
  function findEditorFrame(scope) {
    if (!scope || !scope.querySelector) return null;
    return scope.querySelector('iframe.edui-body-frame, iframe[id^="ueditor"], iframe[id*="ueditor"], .edui-editor iframe, .edui-container iframe, .edui-editor-iframeholder iframe, .textDIV iframe');
  }

  function blankNo(li) {
    if (!li) return -1;
    // 真实作业页(.Zy_ulTk)的空号在兄弟节点 .blankItemDiv > span.tiankong「第1空：」上，
    // 考试页(.Cy_ulTk)常见 .fb；两者都识别，拿不到空号时退回 DOM 顺序。
    const scope = (li.closest && li.closest('.blankItemDiv')) || li.parentElement || li;
    const fb = (li.querySelector && li.querySelector('.fb, .tiankong')) ||
      (scope.querySelector && scope.querySelector('.fb, .tiankong'));
    if (fb) {
      const m = String(fb.textContent || fb.innerText || '').match(/第\s*(\d+)\s*空/);
      if (m) return parseInt(m[1], 10);
    }
    return -1;
  }

  function setNativeValue(t, str) {
    try {
      const proto = t.tagName === 'TEXTAREA' ? root.HTMLTextAreaElement.prototype : root.HTMLInputElement.prototype;
      const desc = Object.getOwnPropertyDescriptor(proto, 'value');
      if (desc && desc.set) desc.set.call(t, str); else t.value = str;
      return true;
    } catch (e) { try { t.value = str; return true; } catch (e2) { return false; } }
  }

  function looksLikeUEditor(el) {
    if (!el || !el.closest) return false;
    try { return !!el.closest('.edui-editor,.edui-container,.edui-default,.edui-toolbar,.textDIV'); } catch (e) { return false; }
  }

  function fillEditorFrameDom(fr, str) {
    try {
      const doc = fr.contentDocument || (fr.contentWindow && fr.contentWindow.document);
      if (!doc || !doc.body) return false;
      doc.body.textContent = str;
      fire(doc.body, 'input');
      return true;
    } catch (e) { return false; }
  }

  async function fillText(q, answer) {
    let items = (answer || []).map(x => String(x).trim()).filter(x => x !== '');
    if (!items.length) return false;
    //  学习通 作业(.Zy_ulTk)/考试(.Cy_ulTk) 填空题：每个空位是 .XztiHover1（span.fb 标「第N空」，内含 input.inp 或 UEditor textarea）
    if (q.el && q.el.querySelectorAll) {
      const blanks = Array.from(q.el.querySelectorAll('.Zy_ulTk .XztiHover1, .Cy_ulTk .XztiHover1'))
        .map((el, i) => ({ el, i }))
        .sort((a, b) => {
          const na = blankNo(a.el), nb = blankNo(b.el);
          if (na < 0 && nb < 0) return a.i - b.i;
          if (na < 0) return 1;
          if (nb < 0) return -1;
          return (na - nb) || (a.i - b.i);
        })
        .map(x => x.el);
      if (blanks.length) {
        let ok = false;
        for (let i = 0; i < blanks.length; i++) {
          const li = blanks[i];
          const v = items[i];
          if (v == null || v === '') continue;
          const inp = li.querySelector ? (li.querySelector('input.inp') || li.querySelector('input[type=text], input:not([type])')) : null;
          if (inp && !inp.disabled) {
            if (setNativeValue(inp, v)) { fire(inp, 'input'); fire(inp, 'change'); ok = true; }
            continue;
          }
          const ta = li.querySelector ? li.querySelector('textarea') : null;
          const fr = findEditorFrame(li);
          const edWrap = !!(li.querySelector && li.querySelector('.edui-editor,.edui-toolbar,.edui-container'));
          if (ta && !ta.disabled) {
            let done = false;
            // UEditor 场景：优先经主世界脚本调用 UE.setContent；失败再用 DOM 写入编辑区 iframe
            if (edWrap || fr || looksLikeUEditor(ta) || /^(answerEditor|ueditor)/i.test((ta.id || '') + ' ' + (ta.name || ''))) {
              done = await pageSetUE(ta, v);
              if (!done && fr) {
                done = fillEditorFrameDom(fr, v);
                // 兜底写可见编辑区成功后，仍要同步隐藏 textarea（页面提交读取的是它）
                if (done) { setNativeValue(ta, v); fire(ta, 'input'); fire(ta, 'change'); }
              }
            }
            if (!done) {
              if (setNativeValue(ta, v)) { fire(ta, 'input'); fire(ta, 'change'); done = true; }
            }
            if (done) ok = true;
            continue;
          }
          if (fr) {
            // 没有 textarea 只有编辑 iframe（部分高版本 UEditor）
            const done = await fillTextEl(fr, v) || fillEditorFrameDom(fr, v);
            if (done) ok = true;
          }
        }
        return ok;
      }
    }
    let texts = (q.els.texts || []).filter(usable);
    if (!texts.length && q.el) texts = Array.from(q.el.querySelectorAll('textarea,input[type=text],iframe.edui-body-frame,.edui-editor iframe,.edui-container,[contenteditable="true"]')).filter(usable);
    if (!texts.length) return false;
    // 去重：UEditor 空位的 .edui-container 与其内部 iframe 成对出现，只保留最外层控件
    texts = texts.filter(t => !texts.some(o => o !== t && o.contains && o.contains(t)));
    // 模型偶尔把多空答案拼进一个元素（用分号分隔）：拆开按空位分配
    if (items.length === 1 && items[0].includes('；')) items = items[0].split(/[；;]/).map(x => x.trim()).filter(Boolean);
    // 提取到的控件少于答案数：在题目容器内加宽搜索文本类控件
    if (texts.length < items.length && q.el && q.el.querySelectorAll) {
      const extra = Array.from(q.el.querySelectorAll('input,textarea,[contenteditable="true"]')).filter(el => {
        if (texts.includes(el)) return false;
        const tag = el.tagName;
        if (tag === 'TEXTAREA') return !el.disabled;
        if (tag === 'INPUT') return ['text', ''].includes((el.type || '').toLowerCase()) && !el.disabled;
        return true;
      });
      for (const el of extra) if (texts.length < items.length) texts.push(el);
      texts = texts.filter(t => !texts.some(o => o !== t && o.contains && o.contains(t)));
    }
    let ok = false;
    // 一一对应：第 i 个空位填第 i 个答案；答案不足的空位留空（不再把末位答案复制到所有空）
    for (let i = 0; i < texts.length; i++) {
      const t = texts[i];
      const v = items[i] != null && items[i] !== '' ? items[i] : '';
      if (!v) continue;
      if (await fillTextEl(t, v)) ok = true;
    }
    return ok;
  }

  function usable(t) {
    return !!t && t.isConnected;
  }

  async function fillTextEl(t, v) {
    const str = String(v == null ? '' : v);
    const isWrap = !!(t && t.matches && t.matches('.edui-container,.edui-editor'));
    // 0) UEditor 容器/外层节点
    if (isWrap) {
      const ta = t.querySelector('textarea');
      const fr = findEditorFrame(t);
      if (ta && await pageSetUE(ta, str)) return true;
      if (fr && fillEditorFrameDom(fr, str)) {
        if (ta) { setNativeValue(ta, str); fire(ta, 'input'); fire(ta, 'change'); }
        return true;
      }
      return false;
    }
    // 1) UEditor iframe（真实结构 id=ueditor_0，class 可能为空）
    if (t && t.tagName === 'IFRAME' && (
      /edui|ueditor/i.test((t.className || '') + ' ' + (t.id || '') + ' ' + ((t.parentElement && t.parentElement.className) || '')) ||
      looksLikeUEditor(t)
    )) {
      if (fillEditorFrameDom(t, str)) return true;
    }
    // 2) UEditor API（隔离世界一般拿不到 root.UE，保留兼容）
    const edId = (t && (t.id || (t.getAttribute && (t.getAttribute('name') || '')))) || '';
    if (edId) {
      try {
        const UE = (root.UE || (root.window && root.window.UE)) || null;
        if (UE && UE.getEditor) {
          const ed = UE.getEditor(edId);
          if (ed) { ed.setContent(str); return true; }
        }
      } catch (e) { /* ignore */ }
    }
    // 2b) 页面主世界 UEditor 桥（外链 main-world 脚本 + DOM 属性通信）
    const isUeText = !!(t && (t.tagName === 'TEXTAREA' || t.tagName === 'INPUT') &&
      (looksLikeUEditor(t) || /^(answerEditor|ueditor)/i.test((t.id || '') + ' ' + (t.name || ''))));
    if (isUeText) {
      if (await pageSetUE(t, str)) return true;
      // UE API 不可用（桥没加载/编辑器未注册）时直接写可见编辑区 iframe，而不是只改隐藏 textarea 假装成功
      try {
        const scope = (t.closest && t.closest('.edui-editor,.edui-container,.edui-default,.textDIV')) || t.parentElement;
        const fr = findEditorFrame(scope);
        if (fr && fillEditorFrameDom(fr, str)) {
          setNativeValue(t, str); fire(t, 'input'); fire(t, 'change');
          return true;
        }
      } catch (e) { /* ignore */ }
      return false;
    }
    // 3) contenteditable
    if (t && (t.isContentEditable || (t.getAttribute && t.getAttribute('contenteditable') === 'true'))) {
      t.textContent = str;
      fire(t, 'input');
      return true;
    }
    // 4) textarea / input
    if (t && (t.tagName === 'TEXTAREA' || t.tagName === 'INPUT')) {
      if (setNativeValue(t, str)) {
        fire(t, 'input');
        fire(t, 'change');
        return true;
      }
    }
    return false;
  }

  /* 清空已填答案 */
  F.clear = async function (questions) {
    for (const q of questions || []) {
      ((q.els && q.els.inputs) || []).forEach(i => {
        if (i.checked) {
          try { i.checked = false; } catch (e) { /* ignore */ }
          fire(i, 'change');
        }
      });
      const texts = (q.els && q.els.texts) || [];
      for (const t of texts) {
        try {
          if (t.tagName === 'IFRAME') {
            fillEditorFrameDom(t, '');
          } else if (t.matches && t.matches('.edui-editor,.edui-container')) {
            const ta = t.querySelector('textarea');
            if (ta && await pageSetUE(ta, '')) continue;
            const fr = findEditorFrame(t);
            if (fr) fillEditorFrameDom(fr, '');
          } else if (t.tagName === 'TEXTAREA' || t.tagName === 'INPUT') {
            const isUe = looksLikeUEditor(t) || /^(answerEditor|ueditor)/i.test((t.id || '') + ' ' + (t.name || ''));
            if (isUe) {
              let ok = false;
              try { ok = await pageSetUE(t, ''); } catch (e) { /* ignore */ }
              if (ok) continue;
              try {
                const scope = (t.closest && t.closest('.edui-editor,.edui-container,.edui-default,.textDIV')) || t.parentElement;
                const fr = findEditorFrame(scope);
                if (fr) fillEditorFrameDom(fr, '');
              } catch (e) { /* ignore */ }
            }
            const desc = Object.getOwnPropertyDescriptor(
              t.tagName === 'TEXTAREA' ? root.HTMLTextAreaElement.prototype : root.HTMLInputElement.prototype, 'value');
            if (desc && desc.set) desc.set.call(t, ''); else t.value = '';
            fire(t, 'input');
            fire(t, 'change');
          } else if (t.isContentEditable || (t.getAttribute && t.getAttribute('contenteditable') === 'true')) {
            t.textContent = '';
            fire(t, 'input');
          }
        } catch (e) { /* ignore */ }
      }
    }
  };

  function fire(el, type) {
    if (!el || !el.dispatchEvent) return;
    const ev = (type === 'input' || type === 'change' || type === 'keyup' || type === 'blur')
      ? new Event(type, { bubbles: true })
      : new MouseEvent(type, { bubbles: true, cancelable: true, view: root });
    try { el.dispatchEvent(ev); } catch (e) { /* ignore */ }
  }
})(typeof globalThis !== 'undefined' ? globalThis : self);
