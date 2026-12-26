const SMALL = 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' ');
const TENS = 'twenty thirty forty fifty sixty seventy eighty ninety'.split(' ');
const SCRIPTS: [string, RegExp][] = [['ja', /[\u3040-\u30ff]/], ['ko', /[\uac00-\ud7af]/], ['zh', /[\u4e00-\u9fff]/], ['ar', /[\u0600-\u06ff]/], ['he', /[\u0590-\u05ff]/], ['el', /[\u0370-\u03ff]/]];
/** Common short words of each language that is written in Latin letters. */
const WORDS: Record<string, string> = {
  en: 'the and are is it you this that have from your for with to by on about there not be of in a i my we at',
  de: 'der die das und ist nicht ich du wir ein eine mit für auf heute kostet von zu den es sie um',
  fr: 'le la les et est une un des pour dans je vous nous il elle pas avec sur du au ce coûte à part',
  es: 'el la los las y es una un de para con que en no por se muy hoy cuesta son está sale a',
  it: 'il lo la gli e è una un di per con che non sono oggi costa più alle del della parte',
  pt: 'o os as e é uma um de para com que em não por hoje custa muito está você às do da sai',
  nl: 'de het een en is niet ik je we van voor met op vandaag kost dat naar om zijn',
  sv: 'och är det en ett inte jag du vi som på för med idag kostar av att till',
  da: 'og er det en et ikke jeg du vi som på for med dag koster af at til i så',
  fi: 'ja on ei se että mutta hän minä sinä tänään olen ovat kuin niin joten maksaa',
  pl: 'i jest nie to w na z się do że dzisiaj ja ty jak kosztuje więc o',
  tr: 've bir bu için çok değil ne ile ben sen bugün da de mi gün',
};

/** The language of a text, or null when it is not clear. Speech models read a text better when they are told. */
export function languageOf(text: string): string | null {
  for (const [name, letters] of SCRIPTS) if (letters.test(text)) return name;
  const words = text.toLowerCase().match(/\p{L}+/gu) ?? [];
  const [best, next] = Object.entries(WORDS).map(([name, list]) => ({ name, hits: words.filter((w) => list.split(' ').includes(w)).length })).sort((a, b) => b.hits - a.hits);
  return best!.hits > next!.hits ? best!.name : null;
}

function whole(n: number): string {
  if (n < 20) return SMALL[n]!;
  if (n < 100) return TENS[Math.floor(n / 10) - 2]! + (n % 10 ? `-${SMALL[n % 10]}` : '');
  for (const [size, name] of [[1e6, 'million'], [1e3, 'thousand'], [100, 'hundred']] as const) {
    if (n >= size) return `${whole(Math.floor(n / size))} ${name}${n % size ? ` ${whole(n % size)}` : ''}`;
  }
  return '';
}
const digits = (text: string) => [...text].map((d) => SMALL[Number(d)]).join(' ');
function number(text: string): string {
  const [before = '', after] = text.replaceAll(',', '').split('.');
  // Phone numbers and codes are read digit by digit.
  const long = !text.includes(',') && (before.length > 4 || /^0\d/.test(before));
  return (long || before.length > 9 ? digits(before) : whole(Number(before))) + (after ? ` point ${digits(after)}` : '');
}

/**
 * Writes numbers as words. Small speech models often say a different number when they get digits.
 * Only for English: other languages keep their digits, because English words would be worse.
 */
export function spoken(text: string): string {
  if (languageOf(text) !== 'en') return text;
  return text
    .replace(/\b([01]?\d|2[0-3]):([0-5]\d)\b(?!:)/g, (_, hour, minute) =>
      `${whole(Number(hour))}${minute === '00' ? " o'clock" : minute < '10' ? ` oh ${whole(Number(minute))}` : ` ${whole(Number(minute))}`}`)
    .replace(/([$€£])(\d[\d,]*(?:\.\d+)?)(?![\d.]*\s?(?:million|billion))/g, (_, sign, amount) => {
      const [name, one] = ({ $: ['dollars', 'dollar'], '€': ['euros', 'euro'], '£': ['pounds', 'pound'] } as Record<string, [string, string]>)[sign]!;
      const [main, cents] = amount.replace(/,$/, '').split('.');
      const end = amount.endsWith(',') ? ',' : '';
      const unit = `${number(main)} ${main === '1' ? one : name}`;
      return (cents?.length === 2 ? unit + (Number(cents) ? ` ${whole(Number(cents))}` : '') : cents ? `${number(`${main}.${cents}`)} ${name}` : unit) + end;
    })
    // Not inside names such as GPT4 or b13368, or versions such as 1.2.3.
    .replace(/(?<![\w.])\d+(?:,\d{3})*(?:\.\d+)?(?![\w]|\.\d|,\d|:\d)/g, number)
    .replace(/(?<=[a-z])%/g, ' percent');
}
