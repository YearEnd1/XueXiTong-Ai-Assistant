/* 学习通AI助手  配置与缓存存取（chrome.storage） */
(function (root) {
  'use strict';
  const CQ = (root.CQ = root.CQ || {});
  const S = (CQ.store = CQ.store || {});

  S.normalize = function (raw) {
    const cfg = Object.assign({}, CQ.DEFAULT_CONFIG, raw || {});
    // 数值边界保护
    cfg.batchSize = Math.min(20, Math.max(1, parseInt(cfg.batchSize, 10) || 5));
    cfg.requestDelayMs = Math.min(60000, Math.max(0, parseInt(cfg.requestDelayMs, 10) || 0));
    cfg.maxTokens = Math.min(32000, Math.max(128, parseInt(cfg.maxTokens, 10) || 2048));
    cfg.timeoutMs = Math.min(300000, Math.max(5000, parseInt(cfg.timeoutMs, 10) || 60000));
    cfg.temperature = Math.min(2, Math.max(0, parseFloat(cfg.temperature) || 0));
    cfg.minConfidence = Math.min(1, Math.max(0, parseFloat(cfg.minConfidence) || 0));
    cfg.baseUrl = String(cfg.baseUrl || '').trim().replace(/\/+$/, '');
    // 屏蔽站点只保留主机名：容忍导入/手改时带的协议、路径、端口与 www. 前缀
    cfg.blockedSites = Array.isArray(cfg.blockedSites) ? [...new Set(cfg.blockedSites
      .map(s => String(s || '').trim().toLowerCase()
        .replace(/^[a-z][a-z0-9+.-]*:\/\//, '').split(/[/?#]/)[0].replace(/:\d+$/, '').replace(/^www\./, ''))
      .filter(s => /^[a-z0-9.-]+$/.test(s)))] : [];
    cfg.modelList = Array.isArray(cfg.modelList) ? [...new Set(cfg.modelList.map(s => String(s || '').trim()).filter(Boolean))].slice(0, 500) : [];
    cfg.smartShow = cfg.smartShow !== false;
    cfg.blockHint = cfg.blockHint !== false;
    cfg.unlockPaste = cfg.unlockPaste !== false;
    cfg.autoWatch = !!cfg.autoWatch;
    cfg.autoWatchDoc = cfg.autoWatchDoc !== false;
    cfg.autoWatchNext = !!cfg.autoWatchNext;
    cfg.autoWatchSpeed = [1, 1.25, 1.5, 2].includes(parseFloat(cfg.autoWatchSpeed)) ? parseFloat(cfg.autoWatchSpeed) : 2;
    // 早期 v1.5.0 构建把 6000ms 作为默认值保存过；真实站点加载较慢，这里自动迁移到新的 20000ms
    const rawIdle = parseInt(cfg.autoWatchIdleMs, 10);
    cfg.autoWatchIdleMs = Math.min(60000, Math.max(10000, rawIdle === 6000 ? 20000 : (rawIdle || 20000)));
    // 悬浮窗手动尺寸：只接受有效数字，并限制在可用的最小/最大范围内（视口边界在面板挂载时再钳制）
    const uiSize = cfg.uiSize;
    const uiW = uiSize && Number(uiSize.w), uiH = uiSize && Number(uiSize.h);
    cfg.uiSize = uiSize && Number.isFinite(uiW) && Number.isFinite(uiH) && uiW > 0 && uiH > 0
      ? { w: Math.min(900, Math.max(300, Math.round(uiW))), h: Math.min(1000, Math.max(220, Math.round(uiH))) }
      : null;
    // 悬浮窗配色：只接受内置主题 id，旧版本/异常值回退到默认松柏配色
    const themeIds = Array.isArray(CQ.PANEL_THEME_IDS) ? CQ.PANEL_THEME_IDS : [];
    cfg.panelTheme = themeIds.includes(cfg.panelTheme) ? cfg.panelTheme : 'sage';
    return cfg;
  };

  S.get = function () {
    return new Promise(resolve => {
      try {
        chrome.storage.local.get('cqConfig', r => {
          const err = chrome.runtime.lastError;
          resolve(S.normalize(err ? null : r && r.cqConfig));
        });
      } catch (e) { resolve(S.normalize(null)); }
    });
  };

  S.set = function (cfg) {
    return new Promise(resolve => {
      try {
        chrome.storage.local.set({ cqConfig: S.normalize(cfg) }, () => {
          resolve(S.normalize(cfg));
        });
      } catch (e) { resolve(S.normalize(cfg)); }
    });
  };

  /* 缓存存后台（由 service worker 统一维护，LRU 上限） */
  S.cacheKeyOf = function (q) {
    /* 纯文本题的签名保持与旧版一致；带图片的题把题干图与选项图 URL 也纳入哈希，
     * 否则不同图片题共用占位题干/占位选项文本时会命中同一条缓存。 */
    const optSig = (q.options || []).map(o => o.key + ':' + o.label + (o.image ? '\u0002' + o.image : '')).join('|');
    const sig = [q.type, q.stem, optSig].join('\u0001');
    const stemImgs = Array.isArray(q.stemImages) ? q.stemImages : (q.images || []);
    if (stemImgs && stemImgs.length) return CQ.util.hash(sig + '\u0001' + stemImgs.join('|'));
    return CQ.util.hash(sig);
  };

  S.cacheGet = function (keys) {
    return new Promise(resolve => {
      CQ.util.safeSend({ type: CQ.MSG.CACHE_GET, keys }).then(r => resolve(r && r.hits ? r.hits : {}))
        .catch(() => resolve({}));
    });
  };

  S.cacheSet = function (entries) {
    CQ.util.safeSend({ type: CQ.MSG.CACHE_SET, entries }).catch(() => {});
  };
})(typeof globalThis !== 'undefined' ? globalThis : self);
