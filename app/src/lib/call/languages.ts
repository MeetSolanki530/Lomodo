import type { Model, WindowsVoice } from '../backend/types.ts';

/** From the page of each model. The files themselves do not say which languages a model speaks. */
const known: { model: RegExp; speaks: string[] }[] = [
  {
    model: /lfm\W?3.*omni/i,
    speaks: ['Arabic', 'Chinese', 'Danish', 'Dutch', 'English', 'Finnish', 'French', 'German', 'Greek', 'Hebrew', 'Italian', 'Japanese', 'Korean', 'Polish', 'Portuguese', 'Spanish', 'Swedish', 'Turkish'],
  },
];

/** What the file of a voice model says, for models that are not in the list above. In English, by name. */
export const namedIn = ({ audioOut, languages = [] }: Pick<Model, 'audioOut' | 'languages'>) => (audioOut ? languages.map(languageName).sort() : []);

/** Null when it is not known. */
export const spokenBy = ({ id, name }: Pick<Model, 'id' | 'name'>) => known.find(({ model }) => model.test(name) || model.test(id))?.speaks ?? null;

const other: Record<string, string> = {
  Arabic: 'Arabic', Persian: 'Arabic', Urdu: 'Arabic', Chinese: 'Han', Cantonese: 'Han', Greek: 'Greek', Hebrew: 'Hebrew', Korean: 'Hangul', Thai: 'Thai', Bulgarian: 'Cyrillic', Russian: 'Cyrillic', Ukrainian: 'Cyrillic',
  Hindi: 'Devanagari', Marathi: 'Devanagari', Bangla: 'Bengali', Gujarati: 'Gujarati', Kannada: 'Kannada', Malayalam: 'Malayalam', Punjabi: 'Gurmukhi', Tamil: 'Tamil', Telugu: 'Telugu',
};
const lettersOf = (languages: string[]) => [
  'Latin', ...languages.flatMap((name) => (name === 'Japanese' ? ['Han', 'Hiragana', 'Katakana'] : (other[name] ?? []))),
];

/** The language of a voice of Windows, in English. */
export const languageName = (code: string) => { try { return new Intl.DisplayNames('en', { type: 'language' }).of(code.split('-')[0]!) ?? code; } catch { return code; } };

/** The accent of a voice, such as Indian English. */
export const accentName = (code: string) => { try { return new Intl.DisplayNames('en', { type: 'language' }).of(code) ?? code; } catch { return code; } };

/** The usual voice, or another one when only that knows the letters of the text. Null when none does. */
export const voiceFor = (text: string, voices: WindowsVoice[]) => voices.find((v) => !isForeign(text, [languageName(v.language)])) ?? null;

/** Whether an answer is written in letters of none of these languages, so that it cannot sound right. */
export function isForeign(text: string, languages: string[]): boolean {
  const letters = text.match(/\p{L}/gu) ?? [];
  const own = new RegExp(`[${lettersOf(languages).map((script) => `\\p{Script=${script}}`).join('')}]`, 'u');
  return letters.length > 4 && letters.filter((letter) => !own.test(letter)).length > letters.length / 3;
}
