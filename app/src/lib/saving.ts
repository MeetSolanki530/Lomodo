import { type Format, bodyOf, lookOf, pageOf, plainName, svgAddress } from './artifacts.ts';
import type { Backend } from './backend/types.ts';
import { wordFile } from './word.ts';

/** Text of any length as base64. */
export function base64(data: Uint8Array): string {
  let out = '';
  for (let i = 0; i < data.length; i += 0x8000) out += String.fromCharCode(...data.subarray(i, i + 0x8000));
  return btoa(out);
}

/** Draws an SVG as a picture, twice as large as it says, so that it is sharp. */
async function png(svg: string): Promise<string> {
  const image = new Image();
  image.src = svgAddress(svg);
  await image.decode();
  const [width, height] = [image.naturalWidth || 800, image.naturalHeight || 600];
  const scale = Math.min(2, 4096 / Math.max(width, height));
  const canvas = Object.assign(document.createElement('canvas'), { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) });
  canvas.getContext('2d')!.drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/png').split(',')[1]!;
}

/** Saves an artifact in one of its forms, and tells where. */
export async function saveAs(backend: Pick<Backend, 'saveFile' | 'printFile'>, name: string, text: string, format: Format): Promise<string> {
  const plain = plainName(name);
  switch (format) {
    case 'docx': return backend.saveFile(`${plain}.docx`, base64(wordFile(lookOf(name) === 'page' ? text : bodyOf(name, text))), 'base64');
    case 'pdf': return backend.printFile(name, pageOf(name, text));
    case 'png': return backend.saveFile(`${plain}.png`, await png(text), 'base64');
    case 'html': return backend.saveFile(`${plain}.html`, pageOf(name, text));
    // A page gets the sign for its letters, which models forget.
    default: return backend.saveFile(name, lookOf(name) === 'page' ? pageOf(name, text) : text);
  }
}

/** Copies the text, and for a document also its look, for Word or a mail. */
export async function copyArtifact(name: string, text: string): Promise<void> {
  if (!['words', 'table'].includes(lookOf(name))) return navigator.clipboard.writeText(text);
  const part = (type: string, data: string) => new Blob([data], { type });
  await navigator.clipboard.write([new ClipboardItem({ 'text/plain': part('text/plain', text), 'text/html': part('text/html', bodyOf(name, text)) })]);
}
