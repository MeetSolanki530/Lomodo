import { type Edge, STEP } from './scene.ts';

/** The upper edges of things on a page, measured from the corner of the page. */
type Place = Pick<Edge, 'x' | 'tops' | 'hides'>;

/** Of a box, with its round corners. */
export function topsOf(thing: Element, page: DOMRect): Place {
  const box = thing.getBoundingClientRect();
  const round = Math.min(parseFloat(getComputedStyle(thing).borderTopLeftRadius) || 0, box.height / 2, box.width / 2);
  const [x, y] = [box.left - page.left, box.top - page.top];
  return { x, tops: roundTops(box.width, y, round), hides: { x, y, width: box.width, height: box.height, round } };
}
export function roundTops(width: number, top: number, round: number): number[] {
  return Array.from({ length: Math.floor(width / STEP) }, (_, i) => {
    const from = (i + 0.5) * STEP;
    const inside = Math.min(from, width - from);
    return inside >= round ? top : top + round - Math.sqrt(round * round - (round - inside) ** 2);
  });
}

/** Of a picture without a ground, such as the cap. */
export function pictureTops(image: HTMLImageElement, page: DOMRect): Place | null {
  const box = image.getBoundingClientRect();
  if (!image.complete || !image.naturalWidth || !box.width) return null;
  const canvas = new OffscreenCanvas(Math.ceil(box.width), Math.ceil(box.height));
  const pen = canvas.getContext('2d', { willReadFrequently: true })!;
  pen.drawImage(image, 0, 0, box.width, box.height);
  const { data, width, height } = pen.getImageData(0, 0, canvas.width, canvas.height);
  return { x: box.left - page.left, tops: letterTops((x, y) => data[(y * width + x) * 4 + 3]! > 110, width, height).map((y) => y + box.top - page.top) };
}

/** Of a heading: the upper side of each letter, so that snow lies on the words and not on an invisible box around them. */
export function textTops(heading: HTMLElement, page: DOMRect): Place {
  const box = heading.getBoundingClientRect();
  const place = { x: box.left - page.left, tops: [] as number[] };
  const canvas = new OffscreenCanvas(Math.max(1, Math.ceil(box.width)), Math.max(1, Math.ceil(box.height)));
  const pen = canvas.getContext('2d', { willReadFrequently: true })!;
  const walk = document.createTreeWalker(heading, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  for (let node = walk.nextNode(); node; node = walk.nextNode()) {
    const style = getComputedStyle(node.parentElement!);
    pen.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
    pen.letterSpacing = style.letterSpacing === 'normal' ? '0px' : style.letterSpacing;
    // Word by word, because a line may end between any two.
    for (const { 0: word, index } of node.nodeValue!.matchAll(/\S+/g)) {
      range.setStart(node, index);
      range.setEnd(node, index + word.length);
      const at = range.getBoundingClientRect();
      const { fontBoundingBoxAscent: up, fontBoundingBoxDescent: down } = pen.measureText(word);
      pen.fillText(word, at.left - box.left, at.top - box.top + (at.height - up - down) / 2 + up);
    }
  }
  const { data, width, height } = pen.getImageData(0, 0, canvas.width, canvas.height);
  place.tops = letterTops((x, y) => data[(y * width + x) * 4 + 3]! > 110, width, height, parseFloat(getComputedStyle(heading).fontSize) * 0.3).map((y) => y + box.top - page.top);
  return place;
}
/** The first dark point from above in each step. The thin gap between two letters is closed. */
export function letterTops(dark: (x: number, y: number) => boolean, width: number, height: number, notch = Infinity): number[] {
  const tops = Array.from({ length: Math.floor(width / STEP) }, (_, i) => {
    for (let y = 0; y < height; y++) for (let x = i * STEP; x < (i + 1) * STEP; x++) if (dark(x, y)) return y;
    return NaN;
  });
  const closed = tops.map((y, i) => (Number.isNaN(y) && i && i < tops.length - 1 ? Math.max(tops[i - 1]!, tops[i + 1]!) : y));
  // Nothing stays in the notch between two strokes, such as in a w.
  return closed.map((y, i) => (y - Math.min(...closed.slice(Math.max(0, i - 3), i + 4).filter((one) => !Number.isNaN(one))) > notch ? NaN : y));
}
