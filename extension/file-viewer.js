/*
 * 公文系統內建檔案預覽器（Dialog）
 * 支援直接檢視：PDF、圖片（PNG/JPG/GIF/WebP/BMP/SVG）、ODT、ODS、ODP、ODF，免先下載再開啟。
 */
(function (root) {
  'use strict';
  if (root.GW_FILE_VIEWER) return;

  const PREVIEW_EXT_RE = /\.(pdf|odt|ods|odp|odf|png|jpe?g|gif|webp|bmp|svg)$/i;
  const IMG_EXT_RE = /\.(png|jpe?g|gif|webp|bmp|svg)$/i;
  const DOWNLOAD_URL_RE = /\/(?:ODManagerFileIO\/Download|EditorFileIO\/Download|USER_LIST_EATT_DownLoad\.ashx)/i;

  const MIME_BY_EXT = {
    pdf: 'application/pdf',
    odt: 'application/vnd.oasis.opendocument.text',
    ods: 'application/vnd.oasis.opendocument.spreadsheet',
    odp: 'application/vnd.oasis.opendocument.presentation',
    odf: 'application/vnd.oasis.opendocument.formula',
    png: 'image/png',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    gif: 'image/gif',
    webp: 'image/webp',
    bmp: 'image/bmp',
    svg: 'image/svg+xml',
  };

  const KIND_LABEL = {
    pdf: 'PDF 文件',
    odt: 'ODT 文字文件',
    ods: 'ODS 試算表',
    odp: 'ODP 簡報',
    odf: 'ODF 文件',
    image: '圖片',
  };

  let activeUrls = [];
  function trackUrl(u) {
    activeUrls.push(u);
    return u;
  }
  function revokeTrackedUrls() {
    for (const u of activeUrls) {
      try { URL.revokeObjectURL(u); } catch (e) { /* ignore */ }
    }
    activeUrls = [];
  }

  function formatBytes(n) {
    if (!Number.isFinite(n) || n <= 0) return '';
    if (n < 1024) return `${n} B`;
    if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
    return `${(n / (1024 * 1024)).toFixed(2)} MB`;
  }

  function parseFilenameFromHeader(cd) {
    if (!cd) return '';
    const mStar = cd.match(/filename\*\s*=\s*(?:UTF-8''|utf-8'')([^;\r\n]+)/i);
    if (mStar) {
      try { return decodeURIComponent(mStar[1].trim().replace(/^["']|["']$/g, '')); } catch (e) { /* ignore */ }
    }
    const mPlain = cd.match(/filename\s*=\s*("([^"]+)"|[^;\r\n]+)/i);
    if (mPlain) {
      const raw = (mPlain[2] || mPlain[1] || '').trim();
      try { return decodeURIComponent(raw); } catch (e) { return raw; }
    }
    return '';
  }

  function extOf(name) {
    const m = String(name || '').trim().match(/\.([a-z0-9]+)(?:[?#].*)?$/i);
    return m ? m[1].toLowerCase() : '';
  }

  function kindFromExt(ext) {
    if (ext === 'pdf') return 'pdf';
    if (ext === 'odt' || ext === 'ods' || ext === 'odp' || ext === 'odf') return ext;
    if (['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'svg'].includes(ext)) return 'image';
    return '';
  }

  function kindFromMime(mime) {
    const m = String(mime || '').toLowerCase().split(';')[0].trim();
    if (m === 'application/pdf') return 'pdf';
    if (m.startsWith('image/')) return 'image';
    if (m === 'application/vnd.oasis.opendocument.text') return 'odt';
    if (m === 'application/vnd.oasis.opendocument.spreadsheet') return 'ods';
    if (m === 'application/vnd.oasis.opendocument.presentation') return 'odp';
    if (m === 'application/vnd.oasis.opendocument.formula') return 'odf';
    return '';
  }

  function sniffMagic(u8) {
    if (!u8 || u8.length < 4) return '';
    if (u8[0] === 0x25 && u8[1] === 0x50 && u8[2] === 0x44 && u8[3] === 0x46) return 'pdf'; // %PDF
    if (u8[0] === 0x89 && u8[1] === 0x50 && u8[2] === 0x4e && u8[3] === 0x47) return 'image'; // PNG
    if (u8[0] === 0xff && u8[1] === 0xd8 && u8[2] === 0xff) return 'image'; // JPEG
    if (u8[0] === 0x47 && u8[1] === 0x49 && u8[2] === 0x46 && u8[3] === 0x38) return 'image'; // GIF
    if (u8[0] === 0x42 && u8[1] === 0x4d) return 'image'; // BMP
    if (u8.length >= 12 && u8[0] === 0x52 && u8[1] === 0x49 && u8[2] === 0x46 && u8[3] === 0x46 &&
      u8[8] === 0x57 && u8[9] === 0x45 && u8[10] === 0x42 && u8[11] === 0x50) return 'image'; // WEBP
    if (u8[0] === 0x50 && u8[1] === 0x4b && u8[2] === 0x03 && u8[3] === 0x04) return 'zip';
    return '';
  }

  async function detectFormat(buf, filename, contentType) {
    const ext = extOf(filename);
    let kind = kindFromExt(ext) || kindFromMime(contentType);
    const u8 = new Uint8Array(buf);
    const magic = sniffMagic(u8);
    if (!kind && magic && magic !== 'zip') kind = magic;
    if (magic === 'zip' && (!kind || kind === 'odf') && root.GW_ZIP) {
      try {
        const entries = await root.GW_ZIP.unzip(buf);
        const mt = entries.find((e) => e.name === 'mimetype');
        if (mt) {
          const mtStr = new TextDecoder().decode(mt.data).trim();
          const k = kindFromMime(mtStr);
          if (k) return { kind: k, entries };
        }
        const contentEntry = entries.find((e) => e.name === 'content.xml');
        if (contentEntry) {
          const head = new TextDecoder().decode(contentEntry.data.subarray(0, 2048));
          if (/<office:spreadsheet/i.test(head)) return { kind: 'ods', entries };
          if (/<office:presentation/i.test(head)) return { kind: 'odp', entries };
          if (/<office:text/i.test(head)) return { kind: 'odt', entries };
          if (/<math:math|<math/i.test(head)) return { kind: 'odf', entries };
        }
        return { kind: kind || '', entries };
      } catch (e) { /* fall through */ }
    }
    return { kind, entries: null };
  }

  function ensureStyle() {
    if (document.getElementById('gw-file-viewer-style')) return;
    const st = document.createElement('style');
    st.id = 'gw-file-viewer-style';
    st.textContent = `
      #gw-file-viewer-dialog {
        width: min(1160px, 94vw);
        height: min(880px, 92vh);
        max-width: 96vw;
        max-height: 94vh;
        margin: auto;
        padding: 0;
        border: 1px solid #cbd5e1;
        border-radius: 12px;
        box-shadow: 0 24px 60px rgba(15, 23, 42, 0.35);
        background: #f8fafc;
        color: #0f172a;
        font-family: "Microsoft JhengHei", "PingFang TC", system-ui, -apple-system, sans-serif;
        display: flex;
        flex-direction: column;
        overflow: hidden;
      }
      #gw-file-viewer-dialog:not([open]) { display: none; }
      #gw-file-viewer-dialog::backdrop {
        background: rgba(15, 23, 42, 0.58);
        backdrop-filter: blur(2px);
      }
      .gw-fv-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        padding: 10px 16px;
        background: #ffffff;
        border-bottom: 1px solid #e2e8f0;
        flex-shrink: 0;
      }
      .gw-fv-title-wrap {
        display: flex;
        align-items: center;
        gap: 8px;
        min-width: 0;
        flex: 1;
      }
      .gw-fv-badge {
        font-size: 12px;
        font-weight: 700;
        padding: 2px 8px;
        border-radius: 999px;
        background: #e0f2fe;
        color: #0369a1;
        white-space: nowrap;
        flex-shrink: 0;
      }
      .gw-fv-filename {
        font-size: 15px;
        font-weight: 700;
        color: #0f172a;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .gw-fv-meta {
        font-size: 12px;
        color: #64748b;
        white-space: nowrap;
        flex-shrink: 0;
      }
      .gw-fv-actions {
        display: flex;
        align-items: center;
        gap: 6px;
        flex-shrink: 0;
      }
      .gw-fv-btn {
        appearance: none;
        border: 1px solid #cbd5e1;
        background: #ffffff;
        color: #1e293b;
        border-radius: 6px;
        padding: 5px 10px;
        font-size: 13px;
        font-weight: 600;
        cursor: pointer;
        line-height: 1.3;
        font-family: inherit;
      }
      .gw-fv-btn:hover { background: #f1f5f9; border-color: #94a3b8; }
      .gw-fv-btn-primary {
        background: #0284c7;
        border-color: #0284c7;
        color: #ffffff;
      }
      .gw-fv-btn-primary:hover { background: #0369a1; border-color: #0369a1; }
      .gw-fv-btn-close {
        background: #fee2e2;
        border-color: #fecaca;
        color: #b91c1c;
      }
      .gw-fv-btn-close:hover { background: #fecaca; border-color: #fca5a5; }
      .gw-fv-zoom-label {
        font-size: 12px;
        font-weight: 600;
        color: #475569;
        min-width: 44px;
        text-align: center;
      }
      .gw-fv-body {
        flex: 1;
        overflow: auto;
        padding: 18px;
        background: #e2e8f0;
        position: relative;
      }
      .gw-fv-status {
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        gap: 12px;
        min-height: 260px;
        color: #334155;
        font-size: 15px;
        text-align: center;
      }
      .gw-fv-spinner {
        width: 34px;
        height: 34px;
        border: 3px solid #cbd5e1;
        border-top-color: #0284c7;
        border-radius: 50%;
        animation: gwFvSpin 0.8s linear infinite;
      }
      @keyframes gwFvSpin { to { transform: rotate(360deg); } }
      /* PDF */
      .gw-fv-pdf-pages {
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 14px;
      }
      .gw-fv-pdf-page-wrap {
        background: #ffffff;
        box-shadow: 0 2px 10px rgba(15, 23, 42, 0.16);
        position: relative;
      }
      .gw-fv-pdf-page-num {
        position: absolute;
        right: 8px;
        bottom: 6px;
        background: rgba(15, 23, 42, 0.65);
        color: #fff;
        font-size: 11px;
        padding: 1px 6px;
        border-radius: 4px;
        pointer-events: none;
      }
      /* Image */
      .gw-fv-img-wrap {
        display: flex;
        align-items: center;
        justify-content: center;
        min-height: 100%;
      }
      .gw-fv-img-wrap img {
        max-width: 100%;
        height: auto;
        background: #ffffff;
        box-shadow: 0 2px 12px rgba(15, 23, 42, 0.2);
        transform-origin: center center;
        transition: width 0.12s ease;
      }
      /* ODT */
      .gw-fv-odt-paper {
        max-width: 840px;
        margin: 0 auto;
        background: #ffffff;
        padding: 40px 48px;
        box-shadow: 0 2px 14px rgba(15, 23, 42, 0.16);
        border-radius: 4px;
        font-size: 15px;
        line-height: 1.7;
        color: #111827;
        word-break: break-word;
      }
      .gw-fv-odt-paper p { margin: 0 0 0.55em; }
      .gw-fv-odt-paper h1, .gw-fv-odt-paper h2, .gw-fv-odt-paper h3,
      .gw-fv-odt-paper h4, .gw-fv-odt-paper h5, .gw-fv-odt-paper h6 {
        margin: 0.9em 0 0.45em;
        line-height: 1.35;
      }
      .gw-fv-odt-paper ul, .gw-fv-odt-paper ol { margin: 0.35em 0 0.6em 1.6em; }
      .gw-fv-odt-paper img { max-width: 100%; height: auto; display: inline-block; margin: 4px 0; }
      .gw-fv-odf-table {
        border-collapse: collapse;
        width: 100%;
        margin: 10px 0;
        background: #ffffff;
      }
      .gw-fv-odf-table td, .gw-fv-odf-table th {
        border: 1px solid #94a3b8;
        padding: 6px 8px;
        vertical-align: top;
      }
      /* ODS */
      .gw-fv-ods-wrap {
        background: #ffffff;
        border-radius: 6px;
        box-shadow: 0 2px 12px rgba(15, 23, 42, 0.14);
        display: flex;
        flex-direction: column;
        overflow: hidden;
        height: 100%;
      }
      .gw-fv-ods-tabs {
        display: flex;
        gap: 4px;
        padding: 8px 10px;
        background: #f1f5f9;
        border-bottom: 1px solid #cbd5e1;
        overflow-x: auto;
        flex-shrink: 0;
      }
      .gw-fv-ods-tab {
        border: 1px solid #cbd5e1;
        background: #ffffff;
        color: #334155;
        padding: 4px 12px;
        border-radius: 6px;
        font-size: 13px;
        font-weight: 600;
        cursor: pointer;
        white-space: nowrap;
      }
      .gw-fv-ods-tab.is-active {
        background: #0284c7;
        border-color: #0284c7;
        color: #ffffff;
      }
      .gw-fv-ods-scroll {
        flex: 1;
        overflow: auto;
      }
      .gw-fv-ods-table {
        border-collapse: collapse;
        font-size: 13px;
        background: #ffffff;
      }
      .gw-fv-ods-table th {
        background: #f8fafc;
        color: #475569;
        font-weight: 600;
        border: 1px solid #cbd5e1;
        padding: 4px 8px;
        position: sticky;
        top: 0;
        z-index: 2;
        min-width: 36px;
      }
      .gw-fv-ods-table td {
        border: 1px solid #cbd5e1;
        padding: 4px 8px;
        white-space: pre-wrap;
        word-break: break-word;
        max-width: 360px;
        vertical-align: top;
      }
      .gw-fv-ods-rowhead {
        background: #f8fafc !important;
        color: #475569;
        font-weight: 600;
        text-align: center;
        position: sticky;
        left: 0;
        z-index: 1;
      }
      /* ODP */
      .gw-fv-odp-slides {
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 18px;
      }
      .gw-fv-odp-slide {
        width: min(860px, 100%);
        min-height: 440px;
        background: #ffffff;
        border-radius: 8px;
        box-shadow: 0 3px 14px rgba(15, 23, 42, 0.16);
        padding: 28px 34px;
        position: relative;
        box-sizing: border-box;
        font-size: 15px;
        line-height: 1.6;
      }
      .gw-fv-odp-num {
        position: absolute;
        top: 10px;
        right: 14px;
        font-size: 12px;
        font-weight: 700;
        color: #64748b;
        background: #f1f5f9;
        padding: 2px 8px;
        border-radius: 999px;
      }
      .gw-fv-brand {
        font-size: 12px;
        font-weight: 700;
        padding: 2px 9px;
        border-radius: 999px;
        background: #166534;
        color: #ffffff;
        white-space: nowrap;
        flex-shrink: 0;
      }
    `;
    (document.head || document.documentElement).appendChild(st);
  }

  function buildDialog() {
    ensureStyle();
    let dlg = document.getElementById('gw-file-viewer-dialog');
    if (dlg) return dlg;
    dlg = document.createElement('dialog');
    dlg.id = 'gw-file-viewer-dialog';
    dlg.innerHTML = `
      <div class="gw-fv-header">
        <div class="gw-fv-title-wrap">
          <span class="gw-fv-brand">⚡ 公文小幫手</span>
          <span class="gw-fv-badge" data-role="badge">預覽</span>
          <span class="gw-fv-filename" data-role="filename">載入中...</span>
          <span class="gw-fv-meta" data-role="meta"></span>
        </div>
        <div class="gw-fv-actions">
          <button type="button" class="gw-fv-btn" data-act="zoom-out" title="縮小">－</button>
          <span class="gw-fv-zoom-label" data-role="zoom-label">100%</span>
          <button type="button" class="gw-fv-btn" data-act="zoom-in" title="放大">＋</button>
          <button type="button" class="gw-fv-btn" data-act="zoom-reset" title="重設縮放">1:1</button>
          <button type="button" class="gw-fv-btn gw-fv-btn-primary" data-act="download">⬇ 下載原檔</button>
          <button type="button" class="gw-fv-btn gw-fv-btn-close" data-act="close">✕ 關閉</button>
        </div>
      </div>
      <div class="gw-fv-body" data-role="body"></div>
    `;
    dlg.addEventListener('click', (ev) => {
      if (ev.target === dlg) dlg.close();
    });
    dlg.addEventListener('close', () => {
      revokeTrackedUrls();
      const body = dlg.querySelector('[data-role="body"]');
      if (body) body.innerHTML = '';
    });
    dlg.querySelector('[data-act="close"]').addEventListener('click', () => dlg.close());
    document.body.appendChild(dlg);
    return dlg;
  }

  function triggerDownload(buf, filename, mime) {
    const blob = new Blob([buf], { type: mime || 'application/octet-stream' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename || 'download';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 15000);
  }

  // ---------- ODF (ODT / ODS / ODP / ODF) 解析 ----------
  function parseOdfStyles(doc) {
    const styles = new Map();
    const nodes = doc.querySelectorAll('automatic-styles > style, styles > style');
    for (const st of nodes) {
      const name = st.getAttribute('style:name');
      if (!name) continue;
      const css = {};
      const tp = st.getElementsByTagName('style:text-properties')[0];
      if (tp) {
        const fw = tp.getAttribute('fo:font-weight');
        const fs = tp.getAttribute('fo:font-style');
        const ul = tp.getAttribute('style:text-underline-style');
        const col = tp.getAttribute('fo:color');
        const bg = tp.getAttribute('fo:background-color');
        if (fw === 'bold') css.fontWeight = 'bold';
        if (fs === 'italic') css.fontStyle = 'italic';
        if (ul && ul !== 'none') css.textDecoration = 'underline';
        if (col) css.color = col;
        if (bg && bg !== 'transparent') css.backgroundColor = bg;
      }
      const pp = st.getElementsByTagName('style:paragraph-properties')[0];
      if (pp) {
        const ta = pp.getAttribute('fo:text-align');
        if (ta === 'center' || ta === 'right' || ta === 'justify') css.textAlign = ta;
        else if (ta === 'end') css.textAlign = 'right';
      }
      styles.set(name, css);
    }
    return styles;
  }

  function applyStyle(el, styleName, styles) {
    if (!styleName || !styles.has(styleName)) return;
    Object.assign(el.style, styles.get(styleName));
  }

  function buildPicMap(entries) {
    const pics = new Map();
    for (const e of entries) {
      if (!e.name || !e.data) continue;
      const ext = extOf(e.name);
      const mime = MIME_BY_EXT[ext] || 'application/octet-stream';
      if (IMG_EXT_RE.test(e.name)) {
        const u = trackUrl(URL.createObjectURL(new Blob([e.data], { type: mime })));
        pics.set(e.name, u);
        pics.set(`Pictures/${e.name}`, u);
      }
    }
    return pics;
  }

  function renderOdfInline(node, parentEl, styles, pics) {
    for (const child of node.childNodes) {
      if (child.nodeType === 3) {
        parentEl.appendChild(document.createTextNode(child.nodeValue));
        continue;
      }
      if (child.nodeType !== 1) continue;
      const tag = child.localName;
      if (tag === 'span') {
        const sp = document.createElement('span');
        applyStyle(sp, child.getAttribute('text:style-name'), styles);
        renderOdfInline(child, sp, styles, pics);
        parentEl.appendChild(sp);
      } else if (tag === 'a') {
        const a = document.createElement('a');
        const href = child.getAttribute('xlink:href') || '';
        if (/^https?:\/\//i.test(href)) {
          a.href = href;
          a.target = '_blank';
          a.rel = 'noopener noreferrer';
        }
        renderOdfInline(child, a, styles, pics);
        parentEl.appendChild(a);
      } else if (tag === 's') {
        const cnt = Math.min(200, Number(child.getAttribute('text:c') || 1) || 1);
        parentEl.appendChild(document.createTextNode('\u00a0'.repeat(cnt)));
      } else if (tag === 'tab') {
        parentEl.appendChild(document.createTextNode('\u2003'));
      } else if (tag === 'line-break') {
        parentEl.appendChild(document.createElement('br'));
      } else if (tag === 'frame') {
        renderOdfFrame(child, parentEl, styles, pics);
      } else {
        renderOdfInline(child, parentEl, styles, pics);
      }
    }
  }

  function renderOdfFrame(frameNode, parentEl, styles, pics) {
    for (const ch of frameNode.children) {
      if (ch.localName === 'image') {
        const href = ch.getAttribute('xlink:href') || '';
        const base = href.split('/').pop();
        const url = pics.get(href) || pics.get(base);
        if (url) {
          const img = document.createElement('img');
          img.src = url;
          parentEl.appendChild(img);
        }
      } else if (ch.localName === 'text-box') {
        const box = document.createElement('div');
        box.style.margin = '6px 0';
        renderOdfBlocks(ch, box, styles, pics);
        parentEl.appendChild(box);
      }
    }
  }

  function renderOdfTable(tblNode, styles, pics) {
    const tbl = document.createElement('table');
    tbl.className = 'gw-fv-odf-table';
    for (const rowNode of tblNode.children) {
      if (rowNode.localName === 'table-row') {
        const tr = document.createElement('tr');
        for (const cellNode of rowNode.children) {
          if (cellNode.localName !== 'table-cell') continue;
          const td = document.createElement('td');
          const cs = Number(cellNode.getAttribute('table:number-columns-spanned') || 1);
          const rs = Number(cellNode.getAttribute('table:number-rows-spanned') || 1);
          if (cs > 1) td.colSpan = cs;
          if (rs > 1) td.rowSpan = rs;
          renderOdfBlocks(cellNode, td, styles, pics);
          tr.appendChild(td);
        }
        tbl.appendChild(tr);
      } else if (rowNode.localName === 'table-header-rows' || rowNode.localName === 'table-row-group') {
        for (const subRow of rowNode.children) {
          if (subRow.localName !== 'table-row') continue;
          const tr = document.createElement('tr');
          for (const cellNode of subRow.children) {
            if (cellNode.localName !== 'table-cell') continue;
            const td = document.createElement('td');
            renderOdfBlocks(cellNode, td, styles, pics);
            tr.appendChild(td);
          }
          tbl.appendChild(tr);
        }
      }
    }
    return tbl;
  }

  function renderOdfBlocks(container, outEl, styles, pics) {
    for (const ch of container.children) {
      const tag = ch.localName;
      if (tag === 'p') {
        const p = document.createElement('p');
        applyStyle(p, ch.getAttribute('text:style-name'), styles);
        renderOdfInline(ch, p, styles, pics);
        if (!p.childNodes.length) p.innerHTML = '&nbsp;';
        outEl.appendChild(p);
      } else if (tag === 'h') {
        const lvl = Math.min(6, Math.max(1, Number(ch.getAttribute('text:outline-level') || 2)));
        const h = document.createElement(`h${lvl}`);
        applyStyle(h, ch.getAttribute('text:style-name'), styles);
        renderOdfInline(ch, h, styles, pics);
        outEl.appendChild(h);
      } else if (tag === 'list') {
        const ul = document.createElement('ul');
        for (const item of ch.children) {
          if (item.localName !== 'list-item') continue;
          const li = document.createElement('li');
          renderOdfBlocks(item, li, styles, pics);
          ul.appendChild(li);
        }
        outEl.appendChild(ul);
      } else if (tag === 'table') {
        outEl.appendChild(renderOdfTable(ch, styles, pics));
      } else if (tag === 'frame') {
        renderOdfFrame(ch, outEl, styles, pics);
      } else if (tag === 'section') {
        renderOdfBlocks(ch, outEl, styles, pics);
      }
    }
  }

  function colLabel(idx) {
    let s = '';
    let n = idx + 1;
    while (n > 0) {
      const rem = (n - 1) % 26;
      s = String.fromCharCode(65 + rem) + s;
      n = Math.floor((n - 1) / 26);
    }
    return s;
  }

  function extractOdsCellText(cell) {
    const ps = [...cell.children].filter((c) => c.localName === 'p');
    if (ps.length) return ps.map((p) => p.textContent || '').join('\n');
    return cell.getAttribute('office:date-value') || cell.getAttribute('office:value') || '';
  }

  function renderOds(xmlDoc, body) {
    const tables = [...xmlDoc.getElementsByTagName('table:table')];
    if (!tables.length) {
      body.innerHTML = '<div class="gw-fv-status">試算表內沒有可顯示的工作表</div>';
      return;
    }
    const wrap = document.createElement('div');
    wrap.className = 'gw-fv-ods-wrap';
    const tabs = document.createElement('div');
    tabs.className = 'gw-fv-ods-tabs';
    const scroll = document.createElement('div');
    scroll.className = 'gw-fv-ods-scroll';
    wrap.appendChild(tabs);
    wrap.appendChild(scroll);
    body.appendChild(wrap);

    function showSheet(idx) {
      [...tabs.children].forEach((b, i) => b.classList.toggle('is-active', i === idx));
      scroll.innerHTML = '';
      const tblNode = tables[idx];
      const rowsData = [];
      let maxCols = 0;

      for (const rn of tblNode.children) {
        if (rn.localName !== 'table-row') continue;
        const rRep = Math.min(500, Number(rn.getAttribute('table:number-rows-repeated') || 1) || 1);
        const rowCells = [];
        for (const cn of rn.children) {
          if (cn.localName !== 'table-cell' && cn.localName !== 'covered-table-cell') continue;
          const cRep = Math.min(100, Number(cn.getAttribute('table:number-columns-repeated') || 1) || 1);
          const cs = Number(cn.getAttribute('table:number-columns-spanned') || 1);
          const rs = Number(cn.getAttribute('table:number-rows-spanned') || 1);
          const covered = cn.localName === 'covered-table-cell';
          const text = covered ? '' : extractOdsCellText(cn);
          if (!text && cRep > 20 && cn === rn.lastElementChild) continue;
          for (let k = 0; k < cRep; k++) {
            rowCells.push({ text, covered, cs: k === 0 ? cs : 1, rs: k === 0 ? rs : 1 });
          }
        }
        while (rowCells.length && !rowCells[rowCells.length - 1].text && !rowCells[rowCells.length - 1].covered) {
          rowCells.pop();
        }
        if (!rowCells.length && rRep > 5) continue;
        for (let r = 0; r < rRep; r++) {
          rowsData.push(rowCells);
          if (rowsData.length >= 1500) break;
        }
        if (rowCells.length > maxCols) maxCols = rowCells.length;
        if (rowsData.length >= 1500) break;
      }
      while (rowsData.length && !rowsData[rowsData.length - 1].length) rowsData.pop();
      maxCols = Math.max(1, maxCols);

      const tbl = document.createElement('table');
      tbl.className = 'gw-fv-ods-table';
      const thead = document.createElement('thead');
      const htr = document.createElement('tr');
      const corner = document.createElement('th');
      corner.textContent = '#';
      htr.appendChild(corner);
      for (let c = 0; c < maxCols; c++) {
        const th = document.createElement('th');
        th.textContent = colLabel(c);
        htr.appendChild(th);
      }
      thead.appendChild(htr);
      tbl.appendChild(thead);

      const tbody = document.createElement('tbody');
      rowsData.forEach((cells, rIdx) => {
        const tr = document.createElement('tr');
        const rh = document.createElement('td');
        rh.className = 'gw-fv-ods-rowhead';
        rh.textContent = String(rIdx + 1);
        tr.appendChild(rh);
        for (let c = 0; c < maxCols; c++) {
          const cell = cells[c];
          if (cell && cell.covered) continue;
          const td = document.createElement('td');
          if (cell) {
            td.textContent = cell.text;
            if (cell.cs > 1) td.colSpan = cell.cs;
            if (cell.rs > 1) td.rowSpan = cell.rs;
          }
          tr.appendChild(td);
        }
        tbody.appendChild(tr);
      });
      tbl.appendChild(tbody);
      scroll.appendChild(tbl);
    }

    tables.forEach((t, i) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'gw-fv-ods-tab';
      btn.textContent = t.getAttribute('table:name') || `工作表 ${i + 1}`;
      btn.addEventListener('click', () => showSheet(i));
      tabs.appendChild(btn);
    });
    showSheet(0);
  }

  async function renderOdfPackage(kind, entries, body) {
    const contentEntry = entries.find((e) => e.name === 'content.xml');
    if (!contentEntry) throw new Error('ODF 檔案缺少 content.xml，無法預覽');
    const parser = new DOMParser();
    const xmlDoc = parser.parseFromString(new TextDecoder().decode(contentEntry.data), 'application/xml');
    const pics = buildPicMap(entries);
    const styles = parseOdfStyles(xmlDoc);
    const stylesEntry = entries.find((e) => e.name === 'styles.xml');
    if (stylesEntry) {
      try {
        const sDoc = parser.parseFromString(new TextDecoder().decode(stylesEntry.data), 'application/xml');
        for (const [k, v] of parseOdfStyles(sDoc)) {
          if (!styles.has(k)) styles.set(k, v);
        }
      } catch (e) { /* ignore */ }
    }

    if (kind === 'ods') {
      renderOds(xmlDoc, body);
      return;
    }
    if (kind === 'odp') {
      const pages = [...xmlDoc.getElementsByTagName('draw:page')];
      const wrap = document.createElement('div');
      wrap.className = 'gw-fv-odp-slides';
      pages.forEach((pg, idx) => {
        const slide = document.createElement('div');
        slide.className = 'gw-fv-odp-slide';
        const badge = document.createElement('span');
        badge.className = 'gw-fv-odp-num';
        badge.textContent = `第 ${idx + 1} / ${pages.length} 頁`;
        slide.appendChild(badge);
        renderOdfBlocks(pg, slide, styles, pics);
        wrap.appendChild(slide);
      });
      body.appendChild(wrap);
      return;
    }
    if (kind === 'odf') {
      const mathEl = xmlDoc.getElementsByTagName('math:math')[0] || xmlDoc.getElementsByTagName('math')[0];
      if (mathEl) {
        const paper = document.createElement('div');
        paper.className = 'gw-fv-odt-paper';
        paper.style.textAlign = 'center';
        paper.style.fontSize = '22px';
        paper.appendChild(document.importNode(mathEl, true));
        body.appendChild(paper);
        return;
      }
    }
    const textRoot = xmlDoc.getElementsByTagName('office:text')[0] || xmlDoc.documentElement;
    const paper = document.createElement('div');
    paper.className = 'gw-fv-odt-paper';
    renderOdfBlocks(textRoot, paper, styles, pics);
    body.appendChild(paper);
  }

  async function renderPdf(buf, body, onZoomBind) {
    const pdfjsLib = root.pdfjsLib;
    if (!pdfjsLib) throw new Error('PDF 預覽元件未載入，請重新整理頁面後再試');
    const doc = await pdfjsLib.getDocument({
      data: new Uint8Array(buf),
      disableWorker: true,
      useSystemFonts: true,
    }).promise;

    const wrap = document.createElement('div');
    wrap.className = 'gw-fv-pdf-pages';
    body.appendChild(wrap);

    let scale = 1.25;
    let renderToken = 0;

    async function drawAll() {
      const token = ++renderToken;
      wrap.innerHTML = '';
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      for (let p = 1; p <= doc.numPages; p++) {
        if (token !== renderToken) return;
        const page = await doc.getPage(p);
        const vp = page.getViewport({ scale });
        const pageBox = document.createElement('div');
        pageBox.className = 'gw-fv-pdf-page-wrap';
        pageBox.style.width = `${Math.floor(vp.width)}px`;
        pageBox.style.height = `${Math.floor(vp.height)}px`;

        const canvas = document.createElement('canvas');
        canvas.width = Math.floor(vp.width * dpr);
        canvas.height = Math.floor(vp.height * dpr);
        canvas.style.width = `${Math.floor(vp.width)}px`;
        canvas.style.height = `${Math.floor(vp.height)}px`;
        pageBox.appendChild(canvas);

        const num = document.createElement('span');
        num.className = 'gw-fv-pdf-page-num';
        num.textContent = `${p} / ${doc.numPages}`;
        pageBox.appendChild(num);

        wrap.appendChild(pageBox);
        const ctx = canvas.getContext('2d');
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        await page.render({ canvasContext: ctx, viewport: vp }).promise;
      }
    }

    onZoomBind(
      () => Math.round((scale / 1.25) * 100),
      (pct) => {
        scale = Math.max(0.5, Math.min(3.5, (pct / 100) * 1.25));
        drawAll();
      }
    );
    await drawAll();
  }

  function renderImage(buf, mime, body, onZoomBind) {
    const url = trackUrl(URL.createObjectURL(new Blob([buf], { type: mime || 'image/png' })));
    const wrap = document.createElement('div');
    wrap.className = 'gw-fv-img-wrap';
    const img = document.createElement('img');
    img.src = url;
    wrap.appendChild(img);
    body.appendChild(wrap);

    let pct = 100;
    onZoomBind(
      () => pct,
      (nextPct) => {
        pct = Math.max(25, Math.min(400, nextPct));
        if (pct === 100) {
          img.style.width = '';
          img.style.maxWidth = '100%';
        } else {
          img.style.maxWidth = 'none';
          img.style.width = `${pct}%`;
        }
      }
    );
  }

  function bindZoomControls(dlg, getPct, setPct) {
    const label = dlg.querySelector('[data-role="zoom-label"]');
    const zIn = dlg.querySelector('[data-act="zoom-in"]');
    const zOut = dlg.querySelector('[data-act="zoom-out"]');
    const zReset = dlg.querySelector('[data-act="zoom-reset"]');
    const enabled = typeof getPct === 'function' && typeof setPct === 'function';
    for (const el of [label, zIn, zOut, zReset]) el.style.display = enabled ? '' : 'none';
    if (!enabled) return;
    const sync = () => { label.textContent = `${getPct()}%`; };
    sync();
    zIn.onclick = () => { setPct(getPct() + 25); sync(); };
    zOut.onclick = () => { setPct(Math.max(25, getPct() - 25)); sync(); };
    zReset.onclick = () => { setPct(100); sync(); };
  }

  async function openBuffer(buf, filename, contentType) {
    const dlg = buildDialog();
    revokeTrackedUrls();
    const body = dlg.querySelector('[data-role="body"]');
    const fnEl = dlg.querySelector('[data-role="filename"]');
    const badgeEl = dlg.querySelector('[data-role="badge"]');
    const metaEl = dlg.querySelector('[data-role="meta"]');
    const dlBtn = dlg.querySelector('[data-act="download"]');

    fnEl.textContent = filename || '檔案預覽';
    metaEl.textContent = formatBytes(buf.byteLength);
    badgeEl.textContent = '解析中';
    bindZoomControls(dlg, null, null);
    body.innerHTML = '<div class="gw-fv-status"><div class="gw-fv-spinner"></div><div>正在解析檔案內容...</div></div>';
    if (!dlg.open) dlg.showModal();

    const { kind, entries } = await detectFormat(buf, filename, contentType);
    const ext = extOf(filename) || kind || 'bin';
    const mime = contentType || MIME_BY_EXT[ext] || 'application/octet-stream';
    dlBtn.onclick = () => triggerDownload(buf, filename || `file.${ext}`, mime);

    if (!kind) {
      dlg.close();
      triggerDownload(buf, filename || 'download', mime);
      return;
    }

    badgeEl.textContent = KIND_LABEL[kind] || kind.toUpperCase();
    body.innerHTML = '';

    try {
      if (kind === 'pdf') {
        await renderPdf(buf, body, (g, s) => bindZoomControls(dlg, g, s));
      } else if (kind === 'image') {
        renderImage(buf, mime, body, (g, s) => bindZoomControls(dlg, g, s));
      } else {
        const zipEntries = entries || await root.GW_ZIP.unzip(buf);
        await renderOdfPackage(kind, zipEntries, body);
      }
    } catch (err) {
      body.innerHTML = `<div class="gw-fv-status"><div>預覽失敗：${String((err && err.message) || err)}</div><button type="button" class="gw-fv-btn gw-fv-btn-primary" id="gw-fv-fallback-dl">⬇ 改為直接下載原檔</button></div>`;
      const fb = body.querySelector('#gw-fv-fallback-dl');
      if (fb) fb.onclick = () => triggerDownload(buf, filename || `file.${ext}`, mime);
    }
  }

  async function openUrl(url, hintName, fetchOpts) {
    const dlg = buildDialog();
    revokeTrackedUrls();
    const body = dlg.querySelector('[data-role="body"]');
    const fnEl = dlg.querySelector('[data-role="filename"]');
    const badgeEl = dlg.querySelector('[data-role="badge"]');
    const metaEl = dlg.querySelector('[data-role="meta"]');
    const dlBtn = dlg.querySelector('[data-act="download"]');

    fnEl.textContent = hintName || '讀取檔案中...';
    metaEl.textContent = '';
    badgeEl.textContent = '讀取中';
    bindZoomControls(dlg, null, null);
    dlBtn.onclick = () => window.open(url, '_blank');
    body.innerHTML = '<div class="gw-fv-status"><div class="gw-fv-spinner"></div><div>正在從公文系統載入檔案...</div></div>';
    if (!dlg.open) dlg.showModal();

    try {
      const opts = Object.assign({ credentials: 'include' }, fetchOpts || {});
      const resp = await fetch(url, opts);
      if (!resp.ok) throw new Error(`伺服器回應錯誤（${resp.status}）`);
      const cdName = parseFilenameFromHeader(resp.headers.get('content-disposition'));
      const cType = resp.headers.get('content-type') || '';
      const buf = await resp.arrayBuffer();
      const finalName = cdName || hintName || decodeURIComponent((url.split('/').pop() || '').split('?')[0]) || '附件';
      await openBuffer(buf, finalName, cType);
    } catch (err) {
      body.innerHTML = `<div class="gw-fv-status"><div>無法載入檔案：${String((err && err.message) || err)}</div><button type="button" class="gw-fv-btn gw-fv-btn-primary" id="gw-fv-err-dl">改用原方式開啟／下載</button></div>`;
      const fb = body.querySelector('#gw-fv-err-dl');
      if (fb) fb.onclick = () => window.open(url, '_blank');
    }
  }

  function guessLinkName(a) {
    const dl = a.getAttribute('download');
    if (dl) return dl.trim();
    const tr = a.closest('tr');
    if (tr) {
      const tds = [...tr.querySelectorAll('td')];
      for (const td of tds) {
        if (td.contains(a)) continue;
        const txt = (td.textContent || '').trim();
        if (txt && PREVIEW_EXT_RE.test(txt)) return txt;
      }
      if (tds[1]) {
        const txt = (tds[1].textContent || '').trim();
        if (txt) return txt;
      }
    }
    return (a.textContent || a.getAttribute('title') || '').trim();
  }

  function resolveDownloadTarget(a) {
    if (!a || a.closest('#gw-file-viewer-dialog')) return null;
    const action = a.getAttribute('data-speed-action') || '';
    if (action === 'ViewFile') {
      const raw = a.getAttribute('data-speed-url') || '';
      if (!raw) return null;
      return { url: new URL(raw, location.href).href, name: guessLinkName(a) };
    }
    if (action) return null; // 不攔截 ViewDocument / SiViewer 等其他系統動作
    const href = a.getAttribute('href') || '';
    if (!href || href.startsWith('#') || /^(javascript|mailto|blob|data):/i.test(href)) return null;
    let absUrl = '';
    try { absUrl = new URL(href, location.href).href; } catch (e) { return null; }
    if (new URL(absUrl).origin !== location.origin) return null;

    const name = guessLinkName(a);
    const isDownloadUrl = DOWNLOAD_URL_RE.test(absUrl);
    const isPreviewUrl = PREVIEW_EXT_RE.test(new URL(absUrl).pathname);
    const isAttachmentGrid = !!a.closest('.k-grid, #attachForItemInfoGrid, #AttachmentInformation');
    if (isDownloadUrl || isPreviewUrl || (isAttachmentGrid && a.target === '_blank')) {
      return { url: absUrl, name };
    }
    return null;
  }

  document.addEventListener('click', (ev) => {
    if (ev.button !== 0 || ev.ctrlKey || ev.metaKey || ev.shiftKey || ev.altKey) return;
    const a = ev.target && ev.target.closest ? ev.target.closest('a') : null;
    if (!a) return;
    const target = resolveDownloadTarget(a);
    if (!target) return;

    ev.preventDefault();
    ev.stopPropagation();
    ev.stopImmediatePropagation();

    if (window !== window.top) {
      window.top.postMessage({ type: 'GW_PREVIEW_OPEN', url: target.url, name: target.name }, location.origin);
    } else {
      openUrl(target.url, target.name);
    }
  }, true);

  let cachedZip = null; // { entries, ts }

  function matchZipEntry(entries, targetName) {
    const clean = (s) => String(s || '').trim().toLowerCase();
    const target = clean(targetName);
    const valid = entries.filter((e) => e && e.name && !/\.(?:di|sw)$/i.test(e.name));
    let hit = valid.find((e) => clean(e.name) === target);
    if (hit) return hit;
    const targetNoExt = target.replace(/\.[^.]+$/, '');
    if (targetNoExt) {
      hit = valid.find((e) => clean(e.name).replace(/\.[^.]+$/, '') === targetNoExt);
      if (hit) return hit;
      hit = valid.find((e) => clean(e.name).includes(targetNoExt) || targetNoExt.includes(clean(e.name).replace(/\.[^.]+$/, '')));
      if (hit) return hit;
    }
    const targetExt = extOf(target);
    const nonMain = root.GW_ZIP && root.GW_ZIP.pickFiles ? root.GW_ZIP.pickFiles(valid).slice(1) : valid;
    if (targetExt) {
      const byExt = nonMain.filter((e) => extOf(e.name) === targetExt);
      if (byExt.length === 1) return byExt[0];
    }
    if (nonMain.length === 1) return nonMain[0];
    return null;
  }

  function fetchEicZipViaMain() {
    if (cachedZip && Date.now() - cachedZip.ts < 5 * 60 * 1000) {
      return Promise.resolve(cachedZip.entries);
    }
    return new Promise((resolve, reject) => {
      const id = 'fv_' + Date.now() + '_' + Math.random().toString(36).slice(2, 8);
      const timer = setTimeout(() => {
        window.removeEventListener('message', onDone);
        reject(new Error('取得公文附件逾時（30 秒）'));
      }, 30000);
      function onDone(ev) {
        if (!ev.data || ev.data.type !== 'GW_TN_EIC_FETCH_DONE' || ev.data.id !== id) return;
        clearTimeout(timer);
        window.removeEventListener('message', onDone);
        if (!ev.data.ok) return reject(new Error(ev.data.error || '無法取得公文附件'));
        if (!root.GW_ZIP) return reject(new Error('ZIP 解壓縮模組未載入'));
        root.GW_ZIP.unzip(ev.data.buf).then((entries) => {
          cachedZip = { entries, ts: Date.now() };
          resolve(entries);
        }, reject);
      }
      window.addEventListener('message', onDone);
      window.postMessage({ type: 'GW_TN_EIC_FETCH', id, docNo: '' }, '*');
    });
  }

  function collectAccessibleDocs(win, out = [], seen = new Set()) {
    try {
      if (!win || seen.has(win)) return out;
      seen.add(win);
      if (win.document) out.push(win.document);
      for (let i = 0; i < (win.frames ? win.frames.length : 0); i++) {
        collectAccessibleDocs(win.frames[i], out, seen);
      }
    } catch (e) { /* cross-origin */ }
    return out;
  }

  function readEicEditorKeyInfo() {
    let compId = '';
    let docNumber = '';
    let draftNumber = '';
    const docs = collectAccessibleDocs(window);
    for (const d of docs) {
      for (const el of d.querySelectorAll('#tempStorage')) {
        try {
          const outer = JSON.parse((el.textContent || '').trim() || '{}');
          const data = JSON.parse(outer.data || '{}');
          const info = data.EditorKeyInfo;
          if (info) {
            if (!compId && info.CompId) compId = String(info.CompId).trim();
            if (!docNumber && info.DocNumber) docNumber = String(info.DocNumber).trim();
            if (!draftNumber && info.DraftNumber) draftNumber = String(info.DraftNumber).trim();
          }
        } catch (e) { /* ignore */ }
      }
    }
    if (!docNumber) {
      for (const d of docs) {
        const td = d.querySelector('td[name="管理整合資訊"]');
        const m = td && (td.textContent || '').match(/\b(\d{10})\b/);
        if (m) { docNumber = m[1]; break; }
      }
    }
    return (compId || docNumber) ? { compId, docNumber, draftNumber } : null;
  }

  function resolveTreeSequence(fileName, diName) {
    const mFile = String(fileName || '').trim().match(/^(\d{3}[A-Za-z]\d+)-\d+\.[^.]+$/);
    if (mFile) return mFile[1];
    const mDi = String(diName || '').trim().match(/^([^-.\s]+)(?:-\d+)?\.di$/i);
    if (mDi) return mDi[1];
    return '';
  }

  function resolvePrettyAttachName(fileName) {
    const raw = String(fileName || '').trim();
    const mIdx = raw.match(/-0*(\d+)\.([a-z0-9]+)$/i);
    if (!mIdx) return '';
    const idx = Number(mIdx[1]) - 1;
    const ext = mIdx[2];
    if (idx < 0) return '';

    const docs = collectAccessibleDocs(window);
    for (const d of docs) {
      const txt = (d.body && d.body.innerText) || '';
      if (!txt) continue;
      const m = txt.match(/附\s*件\s*[：:]\s*([^\n]+)/);
      if (!m) continue;
      let line = m[1].trim();
      if (/^(?:無|如文|如附|詳如|如說明)/.test(line)) continue;
      line = line.replace(/[（(]\s*電子檔[^)）]*[)）]/g, '').trim();
      const parts = line
        .split(/[、，,;；]+/)
        .map((s) => s
          .replace(/^[（(]?[0-9０-９一二三四五六七八九十]+[）).、．]\s*/, '')
          .replace(/各?\s*\d+\s*[份張頁件本個冊套]\s*$/, '')
          .trim())
        .filter((s) => s && !/^(?:如文|如附|詳如|如說明)/.test(s));
      if (parts[idx]) {
        const clean = parts[idx].replace(/[\\/:*?"<>|]/g, '_');
        return new RegExp(`\\.${ext}$`, 'i').test(clean) ? clean : `${clean}.${ext}`;
      }
    }
    return '';
  }

  async function openTreeAttachment(fileName, diName) {
    const dlg = buildDialog();
    revokeTrackedUrls();
    const body = dlg.querySelector('[data-role="body"]');
    const fnEl = dlg.querySelector('[data-role="filename"]');
    const badgeEl = dlg.querySelector('[data-role="badge"]');
    const metaEl = dlg.querySelector('[data-role="meta"]');
    const dlBtn = dlg.querySelector('[data-act="download"]');

    fnEl.textContent = fileName || '附件預覽';
    metaEl.textContent = '';
    badgeEl.textContent = '讀取中';
    bindZoomControls(dlg, null, null);
    dlBtn.onclick = null;
    body.innerHTML = '<div class="gw-fv-status"><div class="gw-fv-spinner"></div><div>正在取得公文附件內容...</div></div>';
    if (!dlg.open) dlg.showModal();

    try {
      const keyInfo = readEicEditorKeyInfo();
      const seq = resolveTreeSequence(fileName, diName);
      if (keyInfo && keyInfo.compId && keyInfo.docNumber && seq) {
        const dlUrl = new URL('/SPEED30/ODManagerFileIO/Download/', location.origin);
        dlUrl.searchParams.set('compId', keyInfo.compId);
        dlUrl.searchParams.set('docNumber', keyInfo.docNumber);
        dlUrl.searchParams.set('draftNumber', keyInfo.draftNumber || '');
        dlUrl.searchParams.set('Sequence', seq);
        dlUrl.searchParams.set('fileName', fileName);
        const resp = await fetch(dlUrl.href, { credentials: 'include' });
        if (resp.ok) {
          const buf = await resp.arrayBuffer();
          const cdName = parseFilenameFromHeader(resp.headers.get('content-disposition'));
          const cType = resp.headers.get('content-type') || '';
          const baseName = cdName || fileName;
          const pretty = resolvePrettyAttachName(baseName);
          await openBuffer(buf, pretty || baseName, cType);
          if (pretty && baseName && pretty !== baseName) {
            metaEl.textContent = `${baseName} · ${formatBytes(buf.byteLength)}`;
          }
          return;
        }
      }

      const entries = await fetchEicZipViaMain();
      const entry = matchZipEntry(entries, fileName);
      if (!entry) {
        throw new Error(`在公文附件包中找不到「${fileName}」`);
      }
      const copyBuf = entry.data.slice().buffer;
      const pretty = resolvePrettyAttachName(entry.name);
      await openBuffer(copyBuf, pretty || entry.name, '');
      if (pretty && entry.name && pretty !== entry.name) {
        metaEl.textContent = `${entry.name} · ${formatBytes(copyBuf.byteLength)}`;
      }
    } catch (err) {
      body.innerHTML = `<div class="gw-fv-status"><div>無法直接預覽「${fileName}」：${String((err && err.message) || err)}</div></div>`;
    }
  }

  if (window === window.top) {
    window.addEventListener('message', (ev) => {
      if (ev.origin !== location.origin || !ev.data) return;
      if (ev.data.type === 'GW_PREVIEW_OPEN' && ev.data.url) {
        openUrl(ev.data.url, ev.data.name || '', ev.data.fetchOpts || null);
      } else if (ev.data.type === 'GW_PREVIEW_TREE_ATTACH' && ev.data.fileName) {
        openTreeAttachment(ev.data.fileName, ev.data.diName || '');
      }
    });
    if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.onMessage) {
      chrome.runtime.onMessage.addListener((msg) => {
        if (msg && msg.type === 'GW_PREVIEW_OPEN' && msg.url) {
          openUrl(msg.url, msg.name || '', msg.fetchOpts || null);
        }
        return false;
      });
    }
  }

  root.GW_FILE_VIEWER = {
    openUrl,
    openBuffer,
    isSupportedName: (n) => PREVIEW_EXT_RE.test(String(n || '').trim()),
  };
})(globalThis);
