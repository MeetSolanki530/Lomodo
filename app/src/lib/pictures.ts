/**
 * Kinds of image models that the engine for images runs, and what each needs. A file is known by the names of its parts, which stand at its
 * start, and not by a list of models: so every file of these kinds on Hugging Face works. Recipes: examples/server/recipes of
 * stable-diffusion.cpp, release master-1352-400a530, read on 2027-01-01. A new kind is one more entry here.
 */
export type Slot = 'model' | 'diffusion_model' | 'llm' | 'vae';
export interface Partner { slot: Slot; repo: string; file: string; bytes: number; sha256: string; licence: string }
export interface Recipe { steps: number; guidance: number; width: number; height: number; /** Width and height are multiples of this. */ multiple: number; /** It can change pictures that are given to it. */ edits: boolean; sampler?: string }
export interface Family {
  id: string; name: string; slot: 'model' | 'diffusion_model'; recipe: Recipe;
  /** What else it needs. One file for everything needs nothing. */
  partners: Partner[];
  /** Words that find it on Hugging Face. */
  search: string;
}
const QWEN_SMALL: Partner = { slot: 'llm', repo: 'mradermacher/Qwen3-0.6B-Base-GGUF', file: 'Qwen3-0.6B-Base.Q4_K_M.gguf', bytes: 396_704_960, sha256: '1c728e4fe4abb28cde33b59cd66396e62b2ef755f53db44cdb54e9655b863782', licence: 'apache-2.0' };
const QWEN_VAE: Partner = { slot: 'vae', repo: 'circlestone-labs/Anima', file: 'split_files/vae/qwen_image_vae.safetensors', bytes: 253_806_246, sha256: 'a70580f0213e67967ee9c95f05bb400e8fb08307e017a924bf3441223e023d1f', licence: 'other' };

export const FAMILIES: Family[] = [
  { id: 'anima', name: 'Anima', slot: 'diffusion_model', search: 'anima', partners: [QWEN_SMALL, QWEN_VAE], recipe: { steps: 30, guidance: 4, width: 1024, height: 1024, multiple: 16, edits: false, sampler: 'euler' } },
  { id: 'sdxl', name: 'SDXL', slot: 'model', search: 'sdxl', partners: [], recipe: { steps: 20, guidance: 5, width: 1024, height: 1024, multiple: 64, edits: false } },
  { id: 'sd1', name: 'Stable Diffusion 1.5', slot: 'model', search: 'stable-diffusion-v1-5', partners: [], recipe: { steps: 20, guidance: 7.5, width: 512, height: 512, multiple: 64, edits: false } },
];

/** What kind of image model a file is, from the names of its parts. Null for everything else. */
export function familyOf(names: readonly string[]): Family | null {
  const some = (mark: RegExp) => names.some((name) => mark.test(name));
  const of = (id: string) => FAMILIES.find((f) => f.id === id) ?? null;
  const whole = some(/^first_stage_model\.decoder\./) && some(/^model\.diffusion_model\./);
  if (whole && some(/^conditioner\.embedders\.1\./)) return of('sdxl');
  if (whole && some(/^cond_stage_model\.transformer\./)) return of('sd1');
  if (some(/^(?:model\.diffusion_model\.|net\.)?blocks\.\d+\.adaln_modulation_cross_attn\./) && some(/llm_adapter\./)) return of('anima');
  return null;
}
/** Fast versions need few steps and no guidance. They say so in their name. */
export function recipeOf(family: Family, name: string): Recipe {
  const fast = /(?:^|[-_. ])(?:turbo|lightning|lcm|hyper|vegart)(?:[-_. \d]|$)/i.test(name);
  const steps = Number(/(?:^|[-_. ])(\d{1,2})[-_ ]?steps?(?:[-_. ]|$)/i.exec(name)?.[1] ?? 0);
  return fast ? { ...family.recipe, guidance: 1, steps: steps || (family.id === 'anima' ? 8 : 4) } : family.recipe;
}
/** Everything a model needs on this PC, in bytes. */
export const wholeBytes = (file: number, family: Family) => file + family.partners.reduce((sum, p) => sum + p.bytes, 0);
/** Pages that are made for adults only are not offered. */
export const forAll = (id: string, tags: readonly string[] = []) => !tags.includes('not-for-all-audiences') && !/nsfw|hentai|porn|uncensored|\bnude/i.test(id);
