import { writeZip } from './zip.ts';

/** A Word file (.docx) from the headings, texts, lists, tables and formulas of a document. Nothing of a page that runs comes along. */
const clean = (text: string) => text.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const RTL = /^[^\p{L}]*[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufeff]/u;
const SPACES = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math"';
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const SKIP = new Set(['SCRIPT', 'STYLE', 'TEMPLATE', 'NOSCRIPT', 'HEAD', 'TITLE', 'META', 'LINK', 'IFRAME', 'OBJECT', 'SVG', 'CANVAS']);
const INLINE = new Set(['A', 'ABBR', 'B', 'BDI', 'BDO', 'BR', 'CITE', 'CODE', 'DEL', 'EM', 'I', 'IMG', 'INS', 'KBD', 'LABEL', 'MARK', 'MATH', 'Q', 'S', 'SAMP', 'SMALL', 'SPAN', 'STRONG', 'SUB', 'SUP', 'TIME', 'U', 'VAR', 'WBR']);
interface Ink { bold?: boolean; italic?: boolean; strike?: boolean; under?: boolean; code?: boolean; link?: boolean; high?: 'superscript' | 'subscript'; rtl?: boolean }
interface Line { style?: string; list?: { id: number; level: number }; side?: string; /** Keeps spaces and line ends. */ exact?: boolean }

/** A formula of MathML in the form of Word. What is not known becomes its plain text. */
function formula(node: Element): string {
  const parts = [...node.children];
  const part = (i: number) => (parts[i] ? formula(parts[i]!) : '');
  const e = (i: number, tag = 'e') => `<m:${tag}>${part(i)}</m:${tag}>`;
  const all = () => parts.map(formula).join('');
  switch (node.localName) {
    case 'annotation': case 'annotation-xml': case 'mspace': return '';
    case 'msup': return `<m:sSup>${e(0)}${e(1, 'sup')}</m:sSup>`;
    case 'msub': return `<m:sSub>${e(0)}${e(1, 'sub')}</m:sSub>`;
    case 'msubsup': case 'munderover': return `<m:sSubSup>${e(0)}${e(1, 'sub')}${e(2, 'sup')}</m:sSubSup>`;
    case 'munder': return `<m:limLow>${e(0)}${e(1, 'lim')}</m:limLow>`;
    case 'mover': return `<m:limUpp>${e(0)}${e(1, 'lim')}</m:limUpp>`;
    case 'mfrac': return `<m:f>${e(0, 'num')}${e(1, 'den')}</m:f>`;
    case 'msqrt': return `<m:rad><m:radPr><m:degHide m:val="1"/></m:radPr><m:deg/><m:e>${all()}</m:e></m:rad>`;
    case 'mroot': return `<m:rad>${e(1, 'deg')}${e(0)}</m:rad>`;
    case 'mtable': { const rows = parts.filter((p) => p.localName === 'mtr'); return `<m:m>${rows.map((row) => `<m:mr>${[...row.children].map((cell) => `<m:e>${formula(cell)}</m:e>`).join('')}</m:mr>`).join('')}</m:m>`; }
    default: if (parts.length) return all();
  }
  const text = node.textContent ?? '';
  return text.trim() ? `<m:r><m:t xml:space="preserve">${clean(text)}</m:t></m:r>` : '';
}

export function wordFile(html: string): Uint8Array<ArrayBuffer> {
  // Read only: nothing in it runs or is loaded.
  const page = new DOMParser().parseFromString(html, 'text/html');
  const links: string[] = [];
  const starts: number[] = [];

  const run = (text: string, ink: Ink) => {
    if (!text) return '';
    const look = [ink.code && '<w:rFonts w:ascii="Consolas" w:hAnsi="Consolas" w:cs="Consolas"/>', ink.bold && '<w:b/><w:bCs/>', ink.italic && '<w:i/><w:iCs/>', ink.strike && '<w:strike/>', ink.link && '<w:color w:val="1F5A99"/>', ink.code && '<w:sz w:val="20"/>', (ink.under || ink.link) && '<w:u w:val="single"/>', ink.high && `<w:vertAlign w:val="${ink.high}"/>`, ink.rtl && '<w:rtl/>'].filter(Boolean).join('');
    return `<w:r>${look ? `<w:rPr>${look}</w:rPr>` : ''}<w:t xml:space="preserve">${clean(text)}</w:t></w:r>`;
  };
  const BREAK = '<w:r><w:br/></w:r>';

  /** Words in one line, with their looks. */
  function words(nodes: Iterable<Node>, ink: Ink, exact = false): string {
    let out = '';
    for (const node of nodes) {
      if (node.nodeType === 3) { const text = node.textContent ?? ''; out += exact ? text.replace(/\r/g, '').split('\n').map((line) => run(line, ink)).join(BREAK) : run(text.replace(/\s+/g, ' '), ink); continue; }
      if (node.nodeType !== 1) continue;
      const one = node as Element;
      const tag = one.tagName.toUpperCase();
      if (tag === 'MATH') { out += `<m:oMath>${formula(one)}</m:oMath>`; continue; }
      if (SKIP.has(tag)) continue;
      if (tag === 'BR') { out += BREAK; continue; }
      if (tag === 'IMG') { out += run(one.getAttribute('alt') ?? '', { ...ink, italic: true }); continue; }
      const inner: Ink = { ...ink, ...(/^(B|STRONG|TH)$/.test(tag) ? { bold: true } : {}), ...(/^(I|EM|CITE|VAR)$/.test(tag) ? { italic: true } : {}), ...(/^(S|DEL)$/.test(tag) ? { strike: true } : {}), ...(/^(U|INS)$/.test(tag) ? { under: true } : {}), ...(/^(CODE|KBD|SAMP)$/.test(tag) ? { code: true } : {}), ...(tag === 'SUP' ? { high: 'superscript' } : tag === 'SUB' ? { high: 'subscript' } : {}) };
      const to = tag === 'A' ? one.getAttribute('href') ?? '' : '';
      if (/^(?:https?:|mailto:)/i.test(to)) out += `<w:hyperlink r:id="link${links.push(to)}">${words(one.childNodes, { ...inner, link: true }, exact)}</w:hyperlink>`;
      else out += words(one.childNodes, inner, exact);
    }
    return out;
  }
  function line(nodes: Node[], { style, list, side, exact }: Line, ink: Ink = {}): string {
    const text = nodes.map((n) => n.textContent ?? '').join('');
    const rtl = RTL.test(text);
    const inside = words(nodes, { ...ink, ...(rtl ? { rtl: true } : {}) }, exact);
    if (!inside.replace(/<w:t[^>]*>\s*<\/w:t>/g, '').includes('<w:t') && !inside.includes('<m:') && !inside.includes('<w:br')) return '';
    const look = [style && `<w:pStyle w:val="${style}"/>`, list && `<w:numPr><w:ilvl w:val="${Math.min(list.level, 8)}"/><w:numId w:val="${list.id}"/></w:numPr>`, rtl && '<w:bidi/>', side && `<w:jc w:val="${side}"/>`].filter(Boolean).join('');
    return `<w:p>${look ? `<w:pPr>${look}</w:pPr>` : ''}${inside}</w:p>`;
  }
  const sideOf = (one: Element) => { const side = one.getAttribute('align') ?? /text-align:\s*(right|center)/.exec(one.getAttribute('style') ?? '')?.[1]; return side === 'right' || side === 'center' ? side : undefined; };

  function table(one: Element): string {
    const rows = [...one.querySelectorAll('tr')].filter((row) => row.closest('table') === one);
    const many = Math.max(1, ...rows.map((row) => [...row.children].reduce((n, cell) => n + Math.max(1, Math.min(60, Number(cell.getAttribute('colspan')) || 1)), 0)));
    if (!rows.length) return '';
    const width = Math.floor(9300 / many);
    const body = rows.map((row) => {
      const cells = [...row.children].filter((c) => /^T[HD]$/i.test(c.tagName));
      let room = many;
      const drawn = cells.map((cell) => {
        const span = Math.max(1, Math.min(room, Number(cell.getAttribute('colspan')) || 1));
        room -= span;
        const head = cell.tagName === 'TH';
        // A cell must end with a paragraph.
        const inside = blocks(cell, { side: sideOf(cell) }, head ? { bold: true } : {});
        return `<w:tc><w:tcPr><w:tcW w:w="${width * span}" w:type="dxa"/>${span > 1 ? `<w:gridSpan w:val="${span}"/>` : ''}${head ? '<w:shd w:val="clear" w:color="auto" w:fill="F2F3F1"/>' : ''}</w:tcPr>${inside.endsWith('</w:p>') ? inside : `${inside}<w:p/>`}</w:tc>`;
      }).join('');
      const rest = `<w:tc><w:tcPr><w:tcW w:w="${width}" w:type="dxa"/></w:tcPr><w:p/></w:tc>`.repeat(room);
      return `<w:tr><w:trPr><w:cantSplit/>${cells.length && cells.every((c) => c.tagName === 'TH') ? '<w:tblHeader/>' : ''}</w:trPr>${drawn}${rest}</w:tr>`;
    }).join('');
    const edge = (side: string) => `<w:${side} w:val="single" w:sz="4" w:space="0" w:color="C9CCC8"/>`;
    return `<w:tbl><w:tblPr><w:tblW w:w="${width * many}" w:type="dxa"/><w:tblBorders>${['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map(edge).join('')}</w:tblBorders><w:tblCellMar><w:left w:w="100" w:type="dxa"/><w:right w:w="100" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid>${`<w:gridCol w:w="${width}"/>`.repeat(many)}</w:tblGrid>${body}</w:tbl><w:p/>`;
  }

  /** Blocks below each other. Loose words between them become a paragraph. */
  function blocks(from: Element, how: Line = {}, ink: Ink = {}, depth = 0): string {
    let out = '';
    let loose: Node[] = [];
    let first = how;
    const flush = () => { if (loose.length) { const made = line(loose, first, ink); out += made; if (made && first.list) first = { ...how, list: undefined, style: 'Under' }; } loose = []; };
    for (const node of from.childNodes) {
      const tag = node.nodeType === 1 ? (node as Element).tagName.toUpperCase() : '';
      if (!tag ? node.nodeType === 3 : INLINE.has(tag)) { loose.push(node); continue; }
      if (!tag || SKIP.has(tag)) continue;
      flush();
      const one = node as Element;
      if (depth > 40) { out += line([one], first, ink); continue; }
      if (/^H[1-6]$/.test(tag)) out += line([...one.childNodes], { style: `Heading${tag[1]}`, side: sideOf(one) });
      else if (tag === 'PRE') out += line([page.createTextNode((one.textContent ?? '').replace(/\n$/, ''))], { style: 'Code', exact: true });
      else if (tag === 'HR') out += '<w:p><w:pPr><w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="C9CCC8"/></w:pBdr></w:pPr></w:p>';
      else if (tag === 'TABLE') out += table(one);
      else if (tag === 'UL' || tag === 'OL') {
        const level = how.list ? how.list.level + 1 : 0;
        const id = tag === 'UL' ? 1 : 1 + starts.push(Math.max(0, Number(one.getAttribute('start') ?? 1) || 1));
        for (const item of one.children) if (!SKIP.has(item.tagName.toUpperCase())) out += blocks(item, { list: { id, level } }, ink, depth + 1);
      }
      else if (tag === 'BLOCKQUOTE') out += blocks(one, { ...how, style: 'Quote' }, ink, depth + 1);
      else if (tag === 'P') { loose = [...one.childNodes]; const side = sideOf(one); if (side) first = { ...first, side }; flush(); }
      else { const made = blocks(one, { ...first, side: sideOf(one) ?? first.side }, ink, depth + 1); out += made; if (made && first.list) first = { ...how, list: undefined, style: 'Under' }; }
    }
    flush();
    return out;
  }

  const body = blocks(page.body);
  const heading = (n: number, size: number) => `<w:style w:type="paragraph" w:styleId="Heading${n}"><w:name w:val="heading ${n}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="${n < 3 ? 320 : 240}" w:after="100"/><w:outlineLvl w:val="${n - 1}"/></w:pPr><w:rPr><w:b/><w:bCs/><w:sz w:val="${size}"/><w:szCs w:val="${size}"/></w:rPr></w:style>`;
  const level = (n: number, format: string, text: string) => `<w:lvl w:ilvl="${n}"><w:start w:val="1"/><w:numFmt w:val="${format}"/><w:lvlText w:val="${text}"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="${(n + 1) * 420}" w:hanging="320"/></w:pPr></w:lvl>`;
  const levels = (of: (n: number) => string) => Array.from({ length: 9 }, (_, n) => of(n)).join('');
  const files: Record<string, string> = {
    '[Content_Types].xml': `${HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/></Types>`,
    '_rels/.rels': `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="document" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`,
    'word/document.xml': `${HEAD}<w:document ${SPACES}><w:body>${body || '<w:p/>'}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1200" w:right="1300" w:bottom="1200" w:left="1300" w:header="700" w:footer="700" w:gutter="0"/></w:sectPr></w:body></w:document>`,
    'word/_rels/document.xml.rels': `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="styles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/><Relationship Id="numbering" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering" Target="numbering.xml"/>${links.map((to, i) => `<Relationship Id="link${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="${clean(to)}" TargetMode="External"/>`).join('')}</Relationships>`,
    'word/styles.xml': `${HEAD}<w:styles ${SPACES}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:eastAsia="Yu Gothic" w:cs="Nirmala UI"/><w:sz w:val="22"/><w:szCs w:val="22"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="140" w:line="276" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>${[36, 29, 25, 23, 22, 22].map((size, i) => heading(i + 1, size)).join('')}<w:style w:type="paragraph" w:styleId="Quote"><w:name w:val="Quote"/><w:basedOn w:val="Normal"/><w:pPr><w:pBdr><w:left w:val="single" w:sz="18" w:space="10" w:color="C9CCC8"/></w:pBdr><w:ind w:left="300"/></w:pPr><w:rPr><w:color w:val="585C58"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="Under"><w:name w:val="List Continue"/><w:basedOn w:val="Normal"/><w:pPr><w:ind w:left="420"/></w:pPr></w:style><w:style w:type="paragraph" w:styleId="Code"><w:name w:val="HTML Preformatted"/><w:basedOn w:val="Normal"/><w:pPr><w:shd w:val="clear" w:color="auto" w:fill="F7F7F6"/><w:spacing w:after="140" w:line="252" w:lineRule="auto"/></w:pPr><w:rPr><w:rFonts w:ascii="Consolas" w:hAnsi="Consolas" w:cs="Consolas"/><w:sz w:val="19"/></w:rPr></w:style></w:styles>`,
    // The first is for dots. Each numbered list has its own, so that it begins where it should.
    'word/numbering.xml': `${HEAD}<w:numbering ${SPACES}><w:abstractNum w:abstractNumId="0"><w:multiLevelType w:val="hybridMultilevel"/>${levels((n) => level(n, 'bullet', ['•', '◦', '▪'][n % 3]!))}</w:abstractNum><w:abstractNum w:abstractNumId="1"><w:multiLevelType w:val="multilevel"/>${levels((n) => level(n, ['decimal', 'lowerLetter', 'lowerRoman'][n % 3]!, `%${n + 1}.`))}</w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num>${starts.map((start, i) => `<w:num w:numId="${i + 2}"><w:abstractNumId w:val="1"/>${Array.from({ length: 9 }, (_, n) => `<w:lvlOverride w:ilvl="${n}"><w:startOverride w:val="${start}"/></w:lvlOverride>`).join('')}</w:num>`).join('')}</w:numbering>`,
  };
  return writeZip(Object.entries(files).map(([path, text]) => ({ path, data: new TextEncoder().encode(text) })));
}
