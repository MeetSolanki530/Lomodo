/** The first address in a typed question. */
export const linkIn = (text: string): string | null => /https?:\/\/[^\s<>"']+[^\s<>"'.,;:!?)\]]/i.exec(text)?.[0] ?? null;

/** What a link leads to, in words for the model. */
export function kindOf(link: string): string {
  const { hostname, pathname } = new URL(link);
  const host = hostname.replace(/^(www|m)\./, '');
  const at = (name: string) => host === name || host.endsWith(`.${name}`);
  if (at('youtu.be') || (at('youtube.com') && /^\/(watch|shorts|live)\b/.test(pathname))) return 'a video on YouTube';
  if (at('youtube.com')) return 'a channel or list on YouTube';
  if (at('vimeo.com')) return 'a video on Vimeo';
  if (at('github.com')) return /^\/[^/]+\/[^/]+/.test(pathname) ? 'a project on GitHub' : 'a page of GitHub';
  if (at('wikipedia.org')) return 'an article of Wikipedia';
  if (at('huggingface.co')) return 'a page of Hugging Face, where AI models are kept';
  if (/\.pdf$/i.test(pathname)) return 'a PDF file';
  if (/\.(png|jpe?g|gif|webp)$/i.test(pathname)) return 'a picture';
  return `a page of the website ${host}`;
}

/** What a small model can use of a page: its title and words, without menus and addresses. */
export function wordsOf(page: string, most = 2400): string {
  const lines = page.split('\n').map((line) => {
    const plain = line.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[#|*]+/g, ' ').replace(/\s+/g, ' ').trim();
    // A line of nothing but links is a menu.
    return line.replace(/\[[^\]]*\]\([^)]*\)/g, '').replace(/[\s|*•·-]/g, '') ? plain : '';
  }).filter(Boolean);
  const text = lines.join('\n');
  return text.length > most ? `${text.slice(0, text.lastIndexOf(' ', most))} …` : text;
}
