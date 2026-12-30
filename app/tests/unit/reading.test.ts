import { describe, expect, it } from 'vitest';
import { LIMITS, isTextFile, readText } from '../../src/lib/reading.ts';
import { writeZip } from '../../src/lib/zip.ts';

const file = (name: string, data: string | Uint8Array<ArrayBuffer>, type = '') => new File([data], name, { type });
const bytes = (text: string) => new TextEncoder().encode(text);
const word = (body: string) => writeZip([{ path: '[Content_Types].xml', data: bytes('<x/>') }, { path: 'word/document.xml', data: bytes(`<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}</w:body></w:document>`) }]);

describe('files that are added', () => {
  it('are read, whatever program wrote them', async () => {
    expect(await readText(file('a.md', '\ufeff# Hi\r\n\r\n\r\n\r\n\r\nthere\u0000\u0007'.replace('\u0000', '')))).toEqual({ name: 'a.md', text: '# Hi\n\n\nthere', bytes: expect.any(Number), tokens: expect.any(Number) });
    expect((await readText(file('utf16.txt', new Uint8Array([0xff, 0xfe, 0x48, 0, 0x69, 0])))).text).toBe('Hi');
    expect((await readText(file('old.txt', new Uint8Array([0x47, 0x72, 0xfc, 0xdf, 0x65])))).text).toBe('Grüße');
    expect((await readText(file('hindi.txt', 'इंजन में तेल'))).text).toBe('इंजन में तेल');
  });
  it('are refused with the reason: kind, empty, too large, not text', async () => {
    await expect(readText(file('a.exe', 'x'))).rejects.toThrow('not a kind of file');
    await expect(readText(file('a.txt', ''))).rejects.toThrow('is empty');
    await expect(readText(file('a.txt', ' \n '))).rejects.toThrow('is empty');
    await expect(readText(file('a.txt', new Uint8Array(LIMITS.plain + 1).fill(65)))).rejects.toThrow('larger than 5 MB');
    await expect(readText(file('a.txt', new Uint8Array([65, 0, 66])))).rejects.toThrow('could not be read');
    await expect(readText(file('a.docx', 'no zip'))).rejects.toThrow('could not be read');
    await expect(readText(file('a.pdf', 'no pdf'))).rejects.toThrow('could not be read');
  });
  it('knows them by their ending or type', () => {
    expect([['a.PY', ''], ['notes', 'text/plain'], ['a.jpg', 'image/jpeg'], ['a.rtf', 'text/rtf'], ['song.mp3', 'audio/mpeg']].map(([name, type]) => isTextFile({ name: name!, type: type! }))).toEqual([true, true, false, false, false]);
  });
  it('reads paragraphs and tables of Word, without deleted words', async () => {
    const p = (t: string) => `<w:p><w:r><w:t>${t}</w:t></w:r></w:p>`;
    const { text } = await readText(file('a.docx', word(`${p('First &amp; second')}<w:p><w:del><w:r><w:delText>gone</w:delText></w:r></w:del><w:r><w:t>a</w:t><w:tab/><w:t>b</w:t></w:r></w:p><w:tbl><w:tr><w:tc>${p('Item')}</w:tc><w:tc>${p('Price')}</w:tc></w:tr></w:tbl>`)));
    expect(text).toBe('First & second\na\tb\nItem | Price');
  });
});
