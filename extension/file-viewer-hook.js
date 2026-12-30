/*
 * MAIN world 檔案下載攔截器（配合 file-viewer.js）：
 * 攔截公文系統右側樹狀圖（DocTree）或列表透過 a.click / window.open / form.submit / iframe.src 觸發的附件下載，
 * 改由 window.top 的 file-viewer.js 直接以 Dialog 預覽。
 */
(function () {
  'use strict';
  if (window.__gwFileViewerHook) return;
  window.__gwFileViewerHook = true;

  const PREVIEW_EXT_RE = /\.(pdf|odt|ods|odp|odf|png|jpe?g|gif|webp|bmp|svg)$/i;
  const DOWNLOAD_URL_RE = /\/(?:ODManagerFileIO\/Download|EditorFileIO\/DownloadSourceDoc|USER_LIST_EATT_DownLoad\.ashx)/i;
  const EXCLUDE_URL_RE = /(?:DownloadAllInDetailView|\.(?:html?|css|js)(?:[?#]|$))/i;

  let recentTreeClick = null;

  document.addEventListener('click', (ev) => {
    if (ev.button !== 0 || ev.ctrlKey || ev.metaKey || ev.shiftKey || ev.altKey) return;
    const el = ev.target && ev.target.closest ? ev.target.closest('#elmTree .cssMenu, #elmTree span') : null;
    if (!el) return;
    const txt = (el.textContent || '').trim();
    const m = txt.match(/^附件[：:]\s*(.+)$/);
    const name = m ? m[1].trim() : txt;
    if (m) {
      ev.preventDefault();
      ev.stopPropagation();
      ev.stopImmediatePropagation();
      let diName = '';
      const tree = document.getElementById('elmTree');
      if (tree) {
        const allNodes = [...tree.querySelectorAll('.cssMenu, .cssMenuActive')];
        const idx = allNodes.indexOf(el);
        for (let i = idx - 1; i >= 0; i--) {
          const nt = (allNodes[i].textContent || '').trim();
          if (/\.di$/i.test(nt)) { diName = nt; break; }
        }
      }
      try {
        window.top.postMessage({ type: 'GW_PREVIEW_TREE_ATTACH', fileName: name, diName }, location.origin);
      } catch (e) { /* ignore */ }
      return;
    }
    if (PREVIEW_EXT_RE.test(name)) {
      recentTreeClick = { name, ts: Date.now() };
    }
  }, true);

  function getRecentTreeName() {
    if (!recentTreeClick) return '';
    if (Date.now() - recentTreeClick.ts > 2000) {
      recentTreeClick = null;
      return '';
    }
    return recentTreeClick.name;
  }

  function resolveUrl(raw) {
    if (!raw || typeof raw !== 'string') return '';
    const trimmed = raw.trim();
    if (!trimmed || trimmed.startsWith('#') || /^(javascript|mailto|blob|data):/i.test(trimmed)) return '';
    try {
      const u = new URL(trimmed, location.href);
      if (u.origin !== location.origin) return '';
      return u.href;
    } catch (e) {
      return '';
    }
  }

  function shouldIntercept(absUrl, treeName) {
    if (!absUrl || EXCLUDE_URL_RE.test(absUrl)) return false;
    try {
      const u = new URL(absUrl);
      if (DOWNLOAD_URL_RE.test(absUrl)) return true;
      if (PREVIEW_EXT_RE.test(u.pathname)) return true;
      if (treeName) return true;
    } catch (e) { /* ignore */ }
    return false;
  }

  function openPreview(url, name, fetchOpts) {
    try {
      window.top.postMessage({
        type: 'GW_PREVIEW_OPEN',
        url,
        name: name || getRecentTreeName() || '',
        fetchOpts: fetchOpts || null,
      }, location.origin);
    } catch (e) { /* ignore */ }
  }

  // 1. 攔截動態建立 <a href="..." download>.click()
  const origAnchorClick = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function () {
    const absUrl = resolveUrl(this.getAttribute('href') || this.href);
    const treeName = getRecentTreeName();
    if (shouldIntercept(absUrl, treeName)) {
      const hint = (this.getAttribute('download') || '').trim() || treeName || (this.textContent || '').trim();
      openPreview(absUrl, hint);
      return;
    }
    return origAnchorClick.apply(this, arguments);
  };

  // 2. 攔截 window.open(url)
  const origWinOpen = window.open;
  window.open = function (url) {
    const absUrl = resolveUrl(typeof url === 'string' ? url : '');
    const treeName = getRecentTreeName();
    if (shouldIntercept(absUrl, treeName)) {
      openPreview(absUrl, treeName);
      return null;
    }
    return origWinOpen.apply(this, arguments);
  };

  // 3. 攔截 hidden <form>.submit() 下載
  const origFormSubmit = HTMLFormElement.prototype.submit;
  HTMLFormElement.prototype.submit = function () {
    const absUrl = resolveUrl(this.getAttribute('action') || this.action || location.href);
    const treeName = getRecentTreeName();
    if (shouldIntercept(absUrl, treeName)) {
      const method = (this.method || 'GET').toUpperCase();
      const params = new URLSearchParams(new FormData(this));
      if (method === 'POST') {
        openPreview(absUrl, treeName, {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8' },
          body: params.toString(),
        });
      } else {
        const u = new URL(absUrl);
        for (const [k, v] of params.entries()) u.searchParams.append(k, v);
        openPreview(u.href, treeName);
      }
      return;
    }
    return origFormSubmit.apply(this, arguments);
  };

  // 4. 攔截隱藏 <iframe src="..."> 下載
  try {
    const srcDesc = Object.getOwnPropertyDescriptor(HTMLIFrameElement.prototype, 'src');
    if (srcDesc && srcDesc.set) {
      Object.defineProperty(HTMLIFrameElement.prototype, 'src', {
        configurable: true,
        enumerable: srcDesc.enumerable,
        get: srcDesc.get,
        set(val) {
          const absUrl = resolveUrl(val);
          const treeName = getRecentTreeName();
          if (shouldIntercept(absUrl, treeName)) {
            openPreview(absUrl, treeName);
            return;
          }
          return srcDesc.set.call(this, val);
        },
      });
    }
  } catch (e) { /* ignore */ }
})();
