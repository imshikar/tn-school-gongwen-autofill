/* 解開公文系統給的 ZIP（stored／deflate），用瀏覽器內建 DecompressionStream，不需要函式庫。 */
(function (root) {
  'use strict';
  const MAX_TOTAL = 200 * 1024 * 1024; // 解開後的總量上限，防異常檔把瀏覽器撐爆

  function decodeName(raw, utf8) {
    if (!utf8) {
      try { return new TextDecoder('utf-8', { fatal: true }).decode(raw); } catch (e) { return new TextDecoder('big5').decode(raw); }
    }
    return new TextDecoder().decode(raw);
  }

  async function unzip(buf) {
    const u8 = new Uint8Array(buf);
    const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    let eocd = -1;
    for (let i = u8.length - 22; i >= Math.max(0, u8.length - 22 - 65535); i--) {
      if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) throw new Error('公文系統回傳的不是 ZIP 檔（可能已登出，請重新登入再試）');
    const count = dv.getUint16(eocd + 10, true);
    let p = dv.getUint32(eocd + 16, true);
    const out = [];
    let total = 0;
    for (let i = 0; i < count; i++) {
      if (dv.getUint32(p, true) !== 0x02014b50) throw new Error('ZIP 目錄損壞');
      const flag = dv.getUint16(p + 8, true);
      const method = dv.getUint16(p + 10, true);
      const csize = dv.getUint32(p + 20, true);
      const size = dv.getUint32(p + 24, true);
      const nl = dv.getUint16(p + 28, true);
      const skip = dv.getUint16(p + 30, true) + dv.getUint16(p + 32, true);
      const off = dv.getUint32(p + 42, true);
      const path = decodeName(u8.subarray(p + 46, p + 46 + nl), !!(flag & 0x800));
      p += 46 + nl + skip;
      if (/[\\/]$/.test(path)) continue;
      if (flag & 1) throw new Error(`「${path}」有加密，無法讀取`);
      total += size;
      if (total > MAX_TOTAL) throw new Error('附件解開後超過 200 MB，請改用公文系統自己的下載');
      const st = off + 30 + dv.getUint16(off + 26, true) + dv.getUint16(off + 28, true);
      const comp = u8.slice(st, st + csize);
      let data;
      if (method === 0) data = comp;
      else if (method === 8) data = new Uint8Array(await new Response(new Blob([comp]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
      else throw new Error(`「${path}」的壓縮格式不支援`);
      if (data.length !== size) throw new Error(`「${path}」解壓縮後大小不符，檔案可能不完整`);
      out.push({ name: path.split(/[\\/]/).pop(), data });
    }
    return out;
  }

  // 整理成「本文 1 份＋附件」：去掉 .di／.sw（電子交換用）與重複的本文
  function pickFiles(entries) {
    const isMain = (n) => /^\d{3}E\d+-\d+\.pdf$/i.test(n);
    let main = null;
    const rest = [];
    for (const e of entries) {
      if (/\.(?:di|sw)$/i.test(e.name)) continue;
      if (isMain(e.name)) {
        if (!main) { main = e; continue; }
        // 內容一模一樣才算重複；不同的本文照樣保留
        if (e.data.length === main.data.length && e.data.every((v, i) => v === main.data[i])) continue;
      }
      rest.push(e);
    }
    return main ? [main, ...rest] : rest;
  }

  root.GW_ZIP = { unzip, pickFiles };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.GW_ZIP;
})(globalThis);
