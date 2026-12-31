import type { Model } from './backend/types.ts';
import { languageName } from './call/languages.ts';

/** Languages that Whisper knows, by their codes. */
export const WHISPER_LANGUAGES = ('en zh de es ru ko fr ja pt tr pl ca nl ar sv it id hi fi vi he uk el ms cs ro da hu ta no th ur hr bg lt la mi ml cy sk te fa lv bn sr az sl kn et mk br eu is hy ne mn bs kk sq '
  + 'sw gl mr pa si km sn yo so af oc ka be tg sd gu am yi lo uz fo ht ps tk nn mt sa lb my bo tl mg as tt haw ln ha ba jw su yue').split(' ');
/** For models that hear among other things. They do not say which languages they know. */
const USUAL = ['ar', 'zh', 'nl', 'en', 'fr', 'de', 'gu', 'hi', 'it', 'ja', 'ko', 'mr', 'pl', 'pt', 'pa', 'ru', 'es', 'ta', 'te', 'tr', 'uk', 'ur'];

/** The languages to choose from for speech to text. All packs of TinyASR on this PC work together, so they count as one. */
export function heardBy(model: Pick<Model, 'whisper' | 'tiny' | 'short'> | undefined, all: Pick<Model, 'tiny' | 'languages'>[]): string[] {
  const codes = model?.tiny ? all.filter((m) => m.tiny).flatMap((m) => m.languages ?? []) : model?.whisper ? (/\.en\b|-en(-|$)/.test(model.short) ? ['en'] : WHISPER_LANGUAGES) : USUAL;
  return [...new Set(codes)].sort((a, b) => languageName(a).localeCompare(languageName(b)));
}

/** The model for dictation: the chosen model, or a small Whisper, or TinyASR when it knows the language, or any that writes down speech. */
export function writerFor<T extends Pick<Model, 'id' | 'transcribes' | 'whisper' | 'tiny' | 'short' | 'languages'>>(models: T[], wanted: string, language = ''): T | undefined {
  const able = models.filter((m) => m.transcribes);
  const whisper = (size: string) => able.find((m) => m.whisper && !m.tiny && m.short.startsWith(`whisper-${size}`));
  return able.find((m) => m.id === wanted) ?? whisper('base') ?? whisper('small') ?? able.find((m) => m.tiny && (!language || m.languages?.includes(language))) ?? whisper('tiny') ?? able.find((m) => !m.tiny) ?? able[0];
}
