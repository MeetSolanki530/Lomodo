import type { Settings } from './backend/types.ts';

/** Their shades are in base.css. Any other colour is kept as #rrggbb. */
export const accents = ['green', 'olive', 'teal', 'blue', 'indigo', 'purple', 'pink', 'brown', 'grey'] as const;
export const tints = ['little', 'normal', 'medium'] as const satisfies readonly Settings['tint'][];

export const isOwn = (accent: string) => /^#[\da-f]{6}$/i.test(accent);

type Rgb = [number, number, number];
const rgb = (hex: string) => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16)) as Rgb;
const hex = (colour: Rgb) => `#${colour.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;
const towards = (colour: Rgb, end: number, part: number) => colour.map((v) => v + (end - v) * part) as Rgb;
const light = (colour: Rgb) => { const [r, g, b] = colour.map((v) => { const s = v / 255; return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; }) as Rgb; return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
/** As WCAG counts it, from 1 to 21. */
export const contrast = (a: string, b: string) => { const [x, y] = [light(rgb(a)), light(rgb(b))].sort((m, n) => n - m) as [number, number]; return (x + 0.05) / (y + 0.05); };

/** The nearest shades of a colour in which buttons and links can be read, whatever was picked. */
export function shadesOf(picked: string) {
  const own = rgb(picked);
  const until = (end: number, behind: string, enough: number) => {
    let part = 0;
    while (part < 1 && contrast(hex(towards(own, end, part)), behind) < enough) part += 0.02;
    return towards(own, end, Math.min(1, part));
  };
  const day = until(0, '#ffffff', 6);
  const night = until(255, '#292b29', 6);
  return { light: hex(day), lightHover: hex(towards(day, 0, 0.24)), dark: hex(night), darkHover: hex(towards(night, 255, 0.24)) };
}

const deep: Record<string, string> = { green: '#1b6242', olive: '#596212', teal: '#0f6470', blue: '#1f5aa8', indigo: '#4348b0', purple: '#6b3fa0', pink: '#9c2f6c', brown: '#7c4a26', grey: '#454b47' };
/** The colour of the logo, for the icons of the window and in a terminal. */
export const brandOf = (accent: string) => hex(towards(rgb(isOwn(accent) ? shadesOf(accent).light : (deep[accent] ?? deep.green!)), 0, 0.2));

/** How texts and messages look. The styles are in base.css and MessageView. */
export const looks = {
  textSize: ['small', 'medium', 'large', 'largest'], chatWidth: ['narrow', 'wide', 'full'], font: ['atkinson', 'windows', 'calibri', 'verdana', 'georgia', 'dyslexic'], messageStyle: ['standard', 'bubbles', 'plain'],
} as const satisfies { [K in 'textSize' | 'chatWidth' | 'font' | 'messageStyle']: readonly Settings[K][] };
type Look = Pick<Settings, keyof typeof looks | 'contrast'>;
/** A value that this version does not know counts as the first one it had. */
export function dress(look: Partial<Look>) {
  const { dataset } = document.documentElement;
  const known = <K extends keyof typeof looks>(name: K, usual: string) => ((looks[name] as readonly string[]).includes(String(look[name])) ? String(look[name]) : usual);
  dataset.size = known('textSize', 'medium');
  dataset.width = known('chatWidth', 'narrow');
  dataset.font = known('font', 'atkinson');
  dataset.messages = known('messageStyle', 'standard');
  dataset.contrast = look.contrast ? 'high' : 'normal';
  localStorage.setItem('look', JSON.stringify({ font: dataset.font, contrast: look.contrast === true }));
}

/** Kept on this PC for the small window of a call and the next start. */
export function paint(accent: string, tint: string, icon = '') {
  const { dataset, style } = document.documentElement;
  const own = isOwn(accent);
  dataset.accent = own ? 'own' : (accents as readonly string[]).includes(accent) ? accent : 'green';
  dataset.tint = tint;
  if (own) for (const [name, shade] of Object.entries(shadesOf(accent))) style.setProperty(`--own-${name}`, shade);
  if (icon) style.setProperty('--logo', brandOf(icon)); else style.removeProperty('--logo');
  localStorage.setItem('accent', accent);
  localStorage.setItem('tint', tint);
}
