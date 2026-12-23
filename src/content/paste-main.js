/* 学习通 AI 自动答题助手  粘贴解锁（页面主世界脚本）
 * 由 paste.js 通过 <script src=chrome-extension://.../paste-main.js> 注入页面主世界执行。
 * 在 window 捕获阶段监听 paste：仅当目标是可编辑元素（contenteditable / textarea / 文本类 input）时，
 * 调用 stopImmediatePropagation() 阻止页面后续（document / 目标 / 冒泡阶段）的拦截处理器，
 * 但不调用 preventDefault()，让浏览器默认粘贴照常进行。
 * 同时扫描同源 iframe（如 UEditor 编辑器的 iframe 文档），给 iframe 自己的 window 也挂上捕获监听。 */
(function () {
  'use strict';
  var P = window.__cqPasteUnlock;
  if (P && P.installed) {
    try { document.documentElement.setAttribute('data-cq-paste-main', '1'); } catch (e) { /* ignore */ }
    return;
  }
  P = window.__cqPasteUnlock = { installed: true, boundWins: [], boundDocs: [], boundFrames: [], timer: null };
  try { document.documentElement.setAttribute('data-cq-paste-main', '1'); } catch (e) { /* ignore */ }

  function editable(t) {
    if (!t || t.nodeType !== 1) return false;
    try { if (t.isContentEditable) return true; } catch (e) { /* ignore */ }
    var tag = t.tagName;
    if (tag === 'TEXTAREA') return !t.disabled && !t.readOnly;
    if (tag === 'INPUT') {
      var type = String(t.type || 'text').toLowerCase();
      if (!/^(text|search|url|email|tel|password|number)$/.test(type)) return false;
      return !t.disabled && !t.readOnly;
    }
    return false;
  }

  function onPaste(e) {
    try {
      var de = document.documentElement;
      if (de && de.getAttribute('data-cq-paste-off') === '1') return;
      if (!editable(e.target)) return;
      e.stopImmediatePropagation();
    } catch (err) { /* ignore */ }
  }

  function bindWin(w) {
    if (!w) return;
    try {
      // 同一 (listener, capture) 重复注册会被浏览器忽略；而 iframe document.open()/重写会清空监听，所以每次都补挂
      w.addEventListener('paste', onPaste, true);
      if (P.boundWins.indexOf(w) < 0) P.boundWins.push(w);
    } catch (e) { /* ignore */ }
  }
  function bindDoc(doc) {
    if (!doc) return;
    try {
      doc.addEventListener('paste', onPaste, true);
      if (P.boundDocs.indexOf(doc) < 0) P.boundDocs.push(doc);
    } catch (e) { /* ignore */ }
    try { if (doc.defaultView) bindWin(doc.defaultView); } catch (e) { /* ignore */ }
  }
  function scanDoc(doc, depth) {
    if (!doc || depth > 6) return;
    bindDoc(doc);
    var frames;
    try { frames = doc.querySelectorAll('iframe, frame'); } catch (e) { return; }
    for (var i = 0; i < frames.length; i++) {
      var f = frames[i];
      if (P.boundFrames.indexOf(f) < 0) {
        P.boundFrames.push(f);
        try { f.addEventListener('load', function () { setTimeout(scanAll, 0); }); } catch (e) { /* ignore */ }
      }
      try {
        var fd = f.contentDocument;
        if (fd) scanDoc(fd, depth + 1);
      } catch (e) { /* 跨域 iframe：跳过 */ }
    }
  }
  function scanAll() {
    scanDoc(document, 0);
  }

  scanAll();
  try {
    window.addEventListener('load', scanAll);
    new MutationObserver(function () { if (P.timer) clearTimeout(P.timer); P.timer = setTimeout(scanAll, 60); })
      .observe(document.documentElement, { childList: true, subtree: true });
    P.timer = setTimeout(scanAll, 0);
    setInterval(scanAll, 1200);
  } catch (e) { /* ignore */ }
})();
