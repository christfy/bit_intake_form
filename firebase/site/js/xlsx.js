/* xlsx.js: writes report tabs as an Excel file (.xlsx), with no library. Each tab is a worksheet with a bold, frozen
 * header row, a filter and sensible column widths. Cells are text, so IDs, dates and numbers stay exactly as shown.
 * An .xlsx file is a zip of XML parts; this stores them uncompressed, which every spreadsheet app reads. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.BITXlsx = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const enc = s => new TextEncoder().encode(s);
  const xml = s => String(s == null ? '' : s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const colName = n => { let s = ''; n += 1; while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } return s; };
  const sheetName = (s, used) => {
    let n = String(s).replace(/[\[\]:*?\/\\]/g, ' ').slice(0, 31).trim() || 'Sheet';
    let k = n, i = 2; while (used.has(k.toLowerCase())) { k = n.slice(0, 28) + ' ' + i++; } used.add(k.toLowerCase()); return k;
  };

  let CRC = null;
  function crc32(bytes) {
    if (!CRC) { CRC = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; CRC[n] = c >>> 0; } }
    let c = 0xFFFFFFFF; for (let i = 0; i < bytes.length; i++) c = CRC[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0;
  }
  function zip(files) {                      // [{name, data: Uint8Array}] -> Uint8Array, stored (no compression)
    const parts = [], central = []; let offset = 0;
    const u16 = v => [v & 255, (v >>> 8) & 255], u32 = v => [v & 255, (v >>> 8) & 255, (v >>> 16) & 255, (v >>> 24) & 255];
    files.forEach(f => {
      const name = enc(f.name), crc = crc32(f.data), size = f.data.length;
      const head = [].concat(u32(0x04034b50), u16(20), u16(0x0800), u16(0), u16(0), u16(0x21), u32(crc), u32(size), u32(size), u16(name.length), u16(0));
      parts.push(new Uint8Array(head), name, f.data);
      central.push([[].concat(u32(0x02014b50), u16(20), u16(20), u16(0x0800), u16(0), u16(0), u16(0x21), u32(crc), u32(size), u32(size), u16(name.length), u16(0), u16(0), u16(0), u16(0), u32(0), u32(offset)), name]);
      offset += head.length + name.length + size;
    });
    let csize = 0; const cparts = [];
    central.forEach(c => { const a = new Uint8Array(c[0]); cparts.push(a, c[1]); csize += a.length + c[1].length; });
    const end = new Uint8Array([].concat(u32(0x06054b50), u16(0), u16(0), u16(files.length), u16(files.length), u32(csize), u32(offset), u16(0)));
    const all = parts.concat(cparts, [end]), total = all.reduce((n, a) => n + a.length, 0), out = new Uint8Array(total);
    let at = 0; all.forEach(a => { out.set(a, at); at += a.length; });
    return out;
  }

  function sheetXml(t) {
    const rows = [t.headers].concat(t.rows || []), ncol = t.headers.length;
    const widths = t.headers.map((h, i) => {
      if (t.widths && t.widths[i]) return t.widths[i];
      const longest = rows.slice(0, 200).reduce((m, r) => Math.max(m, Math.min(80, String(r[i] == null ? '' : r[i]).length)), 8);
      return Math.max(10, Math.min(60, longest + 2));
    });
    const cols = '<cols>' + widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('') + '</cols>';
    const body = rows.map((r, ri) => `<row r="${ri + 1}">` + t.headers.map((h, ci) => {
      const v = r[ci] == null ? '' : String(r[ci]);
      return `<c r="${colName(ci)}${ri + 1}" t="inlineStr" s="${ri === 0 ? 1 : 2}"><is><t xml:space="preserve">${xml(v.slice(0, 32000))}</t></is></c>`;
    }).join('') + '</row>').join('');
    const ref = `A1:${colName(Math.max(0, ncol - 1))}${rows.length}`;
    return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
      '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>' +
      cols + `<sheetData>${body}</sheetData>` + (rows.length > 1 ? `<autoFilter ref="${ref}"/>` : '') + '</worksheet>';
  }

  // tabs: [{name, headers, rows, widths?}] -> the file's bytes (Uint8Array); in a browser, build() returns a Blob
  function bytes(tabs) {
    const used = new Set(), names = tabs.map(t => sheetName(t.name, used));
    const files = [
      {name: '[Content_Types].xml', data: enc('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>' +
        '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
        '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
        tabs.map((t, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('') + '</Types>')},
      {name: '_rels/.rels', data: enc('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>')},
      {name: 'xl/workbook.xml', data: enc('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>' +
        names.map((n, i) => `<sheet name="${xml(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('') + '</sheets>' +
        '<definedNames>' + tabs.map((t, i) => (t.rows || []).length ? `<definedName name="_xlnm._FilterDatabase" localSheetId="${i}" hidden="1">'${xml(names[i]).replace(/'/g, "''")}'!$A$1:$${colName(t.headers.length - 1)}$${t.rows.length + 1}</definedName>` : '').join('') + '</definedNames></workbook>')},
      {name: 'xl/_rels/workbook.xml.rels', data: enc('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        tabs.map((t, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('') +
        `<Relationship Id="rId${tabs.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`)},
      {name: 'xl/styles.xml', data: enc('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
        '<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>' +
        '<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFE7EBF0"/><bgColor indexed="64"/></patternFill></fill></fills>' +
        '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
        '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
        '<cellXfs count="3"><xf numFmtId="49" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>' +
        '<xf numFmtId="49" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyNumberFormat="1"/>' +
        '<xf numFmtId="49" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf></cellXfs>' +
        '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>')}
    ].concat(tabs.map((t, i) => ({name: `xl/worksheets/sheet${i + 1}.xml`, data: enc(sheetXml(t))})));
    return zip(files);
  }
  function build(tabs) {
    const b = bytes(tabs);
    return typeof Blob !== 'undefined' ? new Blob([b], {type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}) : b;
  }
  return {build, bytes};
});
