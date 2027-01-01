/** How a file of a model is shown, by its name. Used by the page and by the service. */
export type Look = 'page' | 'words' | 'picture' | 'table' | 'plain' | 'code';
export const LOOKS = ['page', 'words', 'picture', 'table', 'plain', 'code'] as const satisfies Look[];
const KNOWN: Record<string, Look> = { html: 'page', htm: 'page', md: 'words', markdown: 'words', svg: 'picture', csv: 'table', tsv: 'table', txt: 'plain' };
export const endingOf = (name: string) => /\.([a-z0-9]{1,10})$/i.exec(name)?.[1]?.toLowerCase() ?? '';
export const plainName = (name: string) => name.replace(/\.[a-z0-9]{1,10}$/i, '') || 'file';
export const lookOf = (name: string): Look => KNOWN[endingOf(name)] ?? 'code';
