import ballPicture from './pictures/ball.png';
import cartBack from './pictures/cart-back.png';
import cartFront from './pictures/cart-front.png';
import heapPicture from './pictures/heap.png';
import manPicture from './pictures/man.png';
import wheelPicture from './pictures/wheel.png';
import { type Colours, type Edge, STEP } from './scene.ts';

/** Paints the winter. The snowman, his trolley and the balls are pictures with real light and shadow, made by scripts/season/snowman.mjs. */
type Pen = CanvasRenderingContext2D;
const pictures = new Map<string, HTMLImageElement>();
/** Null until it is there. */
function picture(address: string): HTMLImageElement | null {
  let one = pictures.get(address);
  if (!one) { one = new Image(); one.src = address; pictures.set(address, one); }
  return one.complete && one.naturalWidth ? one : null;
}
const made = new Map<string, HTMLCanvasElement>();
function canvas(name: string, size: number, draw: (pen: Pen) => void): HTMLCanvasElement {
  let one = made.get(name);
  if (!one) { one = document.createElement('canvas'); one.width = one.height = size; draw(one.getContext('2d')!); made.set(name, one); }
  return one;
}

/** A flake is soft at its edge. The far ones are smaller, and fainter. */
export function flakes(pen: Pen, colour: string, all: { x: number; y: number; r: number }[]) {
  const soft = canvas(`flake ${colour}`, 32, (one) => {
    const light = one.createRadialGradient(16, 16, 0, 16, 16, 16);
    light.addColorStop(0, colour); light.addColorStop(0.42, colour); light.addColorStop(1, `${colour}00`);
    one.fillStyle = light;
    one.fillRect(0, 0, 32, 32);
  });
  for (const { x, y, r } of all) {
    pen.globalAlpha = Math.min(1, 0.42 + r * 0.17);
    pen.drawImage(soft, x - r * 1.45, y - r * 1.45, r * 2.9, r * 2.9);
  }
  pen.globalAlpha = 1;
}

/** Lying snow: a smooth surface with the grain of snow, darker towards what it lies on. */
export function lying(pen: Pen, { fill, shade }: Colours, { x, tops }: Edge, high: ArrayLike<number>) {
  const grain = canvas(`grain ${fill}`, 96, (one) => {
    one.fillStyle = fill;
    one.fillRect(0, 0, 96, 96);
    for (let i = 0; i < 1500; i++) { one.fillStyle = i % 3 ? shade : '#ffffff'; one.globalAlpha = i % 3 ? 0.05 + Math.random() * 0.13 : 0.6; one.fillRect(Math.random() * 96, Math.random() * 96, 1.3, 1.1); }
  });
  for (let i = 0; i < high.length; i++) {
    if (high[i]! < 0.3) continue;
    const start = i;
    while (i + 1 < high.length && high[i + 1]! >= 0.3) i++;
    const at = (n: number) => x + (n + 0.5) * STEP;
    const surface = new Path2D();
    surface.moveTo(at(start) - STEP / 2, tops[start]! + 1);
    for (let n = start; n <= i; n++) {
      const [y, next] = [tops[n]! - high[n]!, n < i ? tops[n + 1]! - high[n + 1]! : tops[i]! - high[i]! * 0.5];
      surface.quadraticCurveTo(at(n), y, at(n) + STEP / 2, (y + next) / 2);
    }
    surface.lineTo(at(i) + STEP / 2, tops[i]! + 1);
    for (let n = i; n >= start; n--) surface.lineTo(at(n), tops[n]! + 1);
    surface.closePath();
    pen.fillStyle = pen.createPattern(grain, 'repeat')!;
    pen.fill(surface);
    let [above, below] = [Infinity, -Infinity];
    for (let n = start; n <= i; n++) { above = Math.min(above, tops[n]! - high[n]!); below = Math.max(below, tops[n]!); }
    const dark = pen.createLinearGradient(0, above, 0, below + 1);
    dark.addColorStop(0.25, `${shade}00`); dark.addColorStop(1, `${shade}b0`);
    pen.fillStyle = dark;
    pen.fill(surface);
  }
}

export function balls(pen: Pen, all: { x: number; y: number; r: number; turn: number }[]) {
  const one = picture(ballPicture);
  if (!one) return;
  for (const { x, y, r, turn } of all) {
    pen.save();
    pen.translate(x, y);
    pen.rotate(turn);
    pen.drawImage(one, -r * 1.15, -r * 1.15, r * 2.3, r * 2.3);
    pen.restore();
  }
}

/** The size of the snowman in the page, compared with his picture. */
export const SCALE = 0.86;
export function snowman(pen: Pen, { x, load, steps, hop }: { x: number; load: number; steps: number; hop: number }, floor: number, page: { width: number; height: number }, edges: Edge[]) {
  const [man, back, heap, cart, wheel] = [manPicture, cartBack, heapPicture, cartFront, wheelPicture].map(picture);
  if (!man || !back || !heap || !cart || !wheel) return;
  /** Left, bottom, width and height, as in the program that made the pictures. */
  const put = (one: HTMLImageElement, left: number, bottom: number, width: number, height: number) => pen.drawImage(one, left, -bottom - height, width, height);
  const shadow = (cx: number, width: number) => {
    pen.save();
    pen.translate(cx, 0);
    pen.scale(1, 0.09);
    const dark = pen.createRadialGradient(0, 0, width * 0.3, 0, 0, width);
    dark.addColorStop(0, '#0b142066'); dark.addColorStop(1, '#0b142000');
    pen.fillStyle = dark;
    pen.fillRect(-width, -width, width * 2, width * 2);
    pen.restore();
  };
  pen.save();
  // He walks behind the message box.
  pen.beginPath();
  pen.rect(0, 0, page.width, page.height);
  for (const { hides } of edges) if (hides) pen.roundRect(hides.x, hides.y, hides.width, hides.height, hides.round);
  pen.clip('evenodd');
  pen.imageSmoothingQuality = 'high';
  pen.translate(x, floor);
  pen.scale(SCALE, SCALE);
  shadow(0, 32);
  shadow(73, 44);
  put(back, 30, -3, 80, 46);
  // The heap rises from the ground of the trolley.
  const full = Math.min(1, Math.sqrt(load / 420));
  if (full > 0.04) { pen.save(); pen.beginPath(); pen.rect(42, -90, 62, 74); pen.clip(); put(heap, 40, 18 - 20 * (1 - full), 66, 34); pen.restore(); }
  put(cart, 30, -3, 80, 54);
  for (const cx of [55, 91]) {
    pen.save();
    pen.translate(cx, -9);
    pen.rotate(steps / SCALE / 9);
    pen.drawImage(wheel, -11, -11, 22, 22);
    pen.restore();
  }
  // He sways a little with each step, and jumps when a ball hits him.
  pen.translate(0, -Math.abs(Math.sin(steps * 0.11)) * 1.6 - Math.sin((hop / 0.5) * Math.PI) * 14);
  pen.rotate(Math.sin(steps * 0.11) * 0.022);
  put(man, -28, -3, 72, 121);
  pen.restore();
}
