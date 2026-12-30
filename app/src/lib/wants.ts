import type { Message } from './backend/types.ts';

/**
 * Whether a chat is about making a file. Only then the model gets the tool for it: small models would otherwise
 * use it for normal answers, and its description takes room in every question.
 */
const ENDINGS = '(?:md|txt|csv|tsv|json|html?|css|js|ts|py|svg|xml|ya?ml|sql|ini|toml|sh|ps1|bat|srt|tex|ics|vcf)';
const WORDS = [
  `\\.${ENDINGS}\\b`, `\\b(?:csv|json|html|markdown|svg|text|txt|md|ics)[- ]?(?:file|document|datei|fichier|archivo|arquivo|fil)\\b`,
  // To make or save, and a file or document near it, in either order.
  `\\b(?:files?|documents?|downloads?|spreadsheets?)\\b`, `\\bdownload(?:able|ed|en)?\\b`,
  `\\b(?:datei(?:en)?|dokumente?|herunterladen|fichiers?|t[ée]l[ée]charg\\w*|archivos?|descarg\\w*|arquivos?|ficheiros?|baixar|scaricar\\w*|bestand(?:en)?|downloaden|plik\\w*|dosya\\w*)\\b`,
].map((p) => new RegExp(p, 'iu'));
/** Scripts without spaces or with other letters, where \b does not work. */
const OTHERS = /फ़ाइल|फ़ाइल|फाइल|डाउनलोड|ફાઇલ|फाईल|ਫਾਈਲ|கோப்பு|ఫైల్|файл|скача|ملف|تحميل|فائل|ファイル|ダウンロード|文件|下载|檔案|下載|파일|다운로드/u;

export const speaksOfFile = (text: string) => WORDS.some((p) => p.test(text)) || OTHERS.test(text);

export function wantsFile(messages: Message[], skills: string[] = []): boolean {
  const question = messages.findLast((m) => m.role === 'user')?.text ?? '';
  // One that was made may be changed with the next words.
  return speaksOfFile(question) || messages.slice(-3).some((m) => m.made?.length) || skills.some((s) => /\b(?:create_file|(?:create|make|save|write|give)\b[^.\n]{0,40}\b(?:file|document|download))/i.test(s));
}
