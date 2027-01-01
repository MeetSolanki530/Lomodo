import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { type Engine, type Inner, JobFailed, type Model, type Result } from './maker.ts';
import { QUIET_VULKAN } from './place.ts';

/** Images with stable-diffusion.cpp, by its server (examples/server/api.md, read on 2027-01-01). */
export interface Recipe {
  /** What the makers of the model recommend. */
  steps: number; guidance: number; width: number; height: number;
  /** Width and height must be a multiple of this. */
  multiple: number;
  /** It can follow pictures that are given to it. */
  edits: boolean;
  sampler?: string;
}
export interface PictureModel extends Model {
  kind: 'image'; recipe: Recipe; short: string;
  /** Files by the names of the engine: diffusion_model, llm, vae, model. */
  slots: Record<string, string>;
}
export interface PictureWish { prompt: string; not: string; width: number; height: number; count: number; steps: number; guidance: number; seed: number; images: Buffer[]; mask: Buffer | null; format: 'png' | 'jpeg' | 'webp'; /** Of a JPEG or WebP, 0 to 100. */ compression: number; /** How far a picture may change, 0 to 1. */ strength: number }

const MB = 1024 ** 2;
const gib = (bytes: number) => (bytes / 1024 ** 3).toFixed(2);
/** Options of the engine for the files of a model. */
const SLOTS: Record<string, string> = { model: '--model', diffusion_model: '--diffusion-model', llm: '--llm', llm_vision: '--llm_vision', clip_l: '--clip_l', clip_g: '--clip_g', t5xxl: '--t5xxl', vae: '--vae', tae: '--taesd' };
/** The largest picture, whatever is asked for. As much as OpenAI allows: 3840 x 2160. */
export const LARGEST = 3840 * 2160;

interface Job { id: string; status: string; error?: { message?: string } | null; progress?: { stage?: string; completed?: number | null; total?: number | null }; preview?: { b64_json?: string } | null; result?: { images?: { b64_json: string; seed?: number }[] } | null }

/** 'program' gives the command of the engine, and 'folder' is a private place for the key. */
export function pictureEngine(program: (cuda: boolean) => string[], folder: string, /** Where the files of CUDA are. */ runtime = () => ''): Engine<PictureModel, PictureWish> {
  const ask = async (inner: Inner, path: string, body?: object, signal?: AbortSignal) => {
    const answer = await fetch(`${inner.url}/sdcpp/v1/${path}`, { method: body ? 'POST' : 'GET', signal, headers: { Authorization: `Bearer ${inner.key}`, ...(body ? { 'Content-Type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
    const got = await answer.json().catch(() => null) as (Job & { message?: string }) | null;
    if (!answer.ok || !got) throw new Error(got?.error?.message ?? got?.message ?? `The engine for images answered with status ${answer.status}.`);
    return got;
  };
  return {
    // To be measured with the real engine: what one step needs besides the files. This is on the safe side.
    need: ({ parts }, { width, height }) => ({ parts, work: 500 * MB + (width * height * 700 * MB) / (1024 * 1024) }),

    launch({ slots }, place, inner) {
      const cuda = place.card?.id.startsWith('CUDA') ?? false;
      const keys = join(folder, 'media.key');
      // Other programs can read a command line, but not this file.
      writeFileSync(keys, inner.key, { mode: 0o600 });
      const files = Object.entries(slots).flatMap(([slot, file]) => { if (!SLOTS[slot]) throw new Error(`The engine doesn’t know the part '${slot}'.`); return [SLOTS[slot], file]; });
      return {
        command: program(cuda), folder,
        // The build with CUDA knows no key, and no limits for pixels and RAM. Lomodo looks at both before, and hides its address (maker.ts).
        args: ['--listen-ip', inner.host, '--listen-port', String(inner.port), ...(cuda ? [] : ['--api-key-file', keys, '--no-media-view', '--max-generation-pixels', String(LARGEST)]), '--model-dir', join(folder, 'none'), '--max-pending-jobs', '2', ...files,
          '--backend', place.card ? place.card.id.toLowerCase() : 'cpu', ...(place.card ? ['--max-vram', gib(place.most.card)] : []), ...(cuda ? [] : ['--max-ram', gib(place.most.ram)])],
        env: { ...process.env, ...QUIET_VULKAN, ...(cuda ? { PATH: `${runtime()};${process.env.PATH ?? process.env.Path ?? ''}` } : {}) },
        health: `${inner.url}/sdcpp/v1/capabilities`, headers: { Authorization: `Bearer ${inner.key}` },
      };
    },

    async run(inner, { recipe }, wish, signal, tell): Promise<Result> {
      const pictures: Buffer[] = [];
      // One after the other. So each one needs no more memory than the first, and those that are done are kept in order.
      for (let i = 0; i < wish.count; i++) {
        const seed = (wish.seed + i) % 2 ** 31;
        tell({ done: null, of: null, preview: undefined, stage: 'preparing' });
        const { id } = await ask(inner, 'img_gen', {
          prompt: wish.prompt, negative_prompt: wish.not, width: wish.width, height: wish.height, seed, batch_count: 1, output_format: wish.format, output_compression: wish.compression,
          // What was asked for is in the library. It does not travel along inside the picture.
          embed_image_metadata: false, preview: 'proj', preview_interval: 1,
          // The last stage piece by piece. As a whole it took more than 4 GB of RAM for a small picture (Anima, 2027-01-01).
          vae_tiling_params: { enabled: true, tile_size_w: 256, tile_size_h: 256, target_overlap: 0.25 },
          ...(!wish.images.length ? {} : recipe.edits && !wish.mask ? { ref_images: wish.images.map((b) => b.toString('base64')) } : { init_image: wish.images[0]!.toString('base64'), strength: wish.strength, ...(wish.mask ? { mask_image: wish.mask.toString('base64') } : {}) }),
          sample_params: { sample_steps: wish.steps, ...(recipe.sampler ? { sample_method: recipe.sampler } : {}), guidance: { txt_cfg: wish.guidance } },
        }, signal);
        const end = () => { void ask(inner, `jobs/${id}/cancel`, {}).catch(() => {}); };
        signal.addEventListener('abort', end, { once: true });
        try {
          for (;;) {
            const job = await ask(inner, `jobs/${id}`, undefined, signal);
            const { stage, completed = null, total = null } = job.progress ?? {};
            tell({ stage, done: stage === 'sampling' ? completed : null, of: stage === 'sampling' ? total : null, ...(job.preview?.b64_json ? { preview: `data:image/png;base64,${job.preview.b64_json}` } : {}) });
            if (job.status === 'completed') {
              const data = job.result?.images?.[0]?.b64_json;
              if (!data) throw new Error('The engine gave no picture.');
              pictures.push(Buffer.from(data, 'base64'));
              break;
            }
            if (job.status === 'cancelled') throw new Error('It was stopped.');
            if (job.status === 'failed') throw new JobFailed(/memory|alloc|device lost/i.test(job.error?.message ?? '') ? job.error!.message : 'The engine couldn’t make this image. Try another size, other words or another model. The log says more.');
            await new Promise((r) => setTimeout(r, 250));
          }
        } finally { signal.removeEventListener('abort', end); }
      }
      return { files: pictures.map((data) => ({ type: `image/${wish.format}`, data })), settings: { size: `${wish.width}x${wish.height}`, steps: wish.steps, guidance: wish.guidance, seed: wish.seed, ...(wish.not ? { negative_prompt: wish.not } : {}), ...(wish.images.length && !recipe.edits ? { strength: wish.strength } : {}) } };
    },
  };
}
