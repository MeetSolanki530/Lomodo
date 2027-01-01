import type { Agent } from '../src/lib/backend/agents.ts';
import type { Download, Model, RepoFile, Character, Settings, Skill, Status } from '../src/lib/backend/types.ts';
import { gigabytes, memoryGb, thousands } from '../src/lib/format.ts';
import { version } from '../src/lib/releases.ts';
import { bar, bold, gpu, grey, inked, main, pad, ram, sign } from './ink.ts';

// What a person reads in a terminal. The commands themselves are in actions.ts.
export const usage = `Lomodo ${version}

  lomodo run <model> [question]   Chat in this window, or get one answer.
  lomodo run agent/<name> [...]   The same with one of your agents. Shows its tools, and asks before some of them.
  lomodo talk [model]             Call a model that hears you, with your microphone.
  lomodo serve [model]            Run the API without the app window. Stop it with Ctrl+C.

  lomodo status                   Show what is loaded and how much memory is used.
  lomodo load <model>             Load a model. The one before is unloaded.
  lomodo unload                   Unload the model and free its memory.

  lomodo list                     Show the models on this PC.
  lomodo show <model>             Show the details of one model.
  lomodo pull <page>[:size]       Download a model from Hugging Face.
  lomodo rm <model>               Delete a model from this PC.

  lomodo agents                   Show your agents.
  lomodo run character/<name>     Chat with one of your characters.
  lomodo characters               Show your characters.
  lomodo skills                   Show your skills. Start a question with / and its name to use one.

  lomodo colour [name]            Choose the colour of this text, also as #rrggbb.
  lomodo key                      Show the API key.
  lomodo version                  Show the version.

A part of the model name is enough, except for rm. ls, ps and stop work too, for list, status and unload.
status, load and unload need a running Lomodo: the app, or "lomodo serve".`;

/** The same with colours: the commands stand out, what one fills in is grey. */
export const usageText = () => (inked() ? usage.replace(/^Lomodo (.*)$/m, `${sign()} ${bold('Lomodo')} ${grey('$1')}`).replace(/^  lomodo (\w+)(.*?)( {2,}|(?<=\]) )(.*)$/gm, (_, name, rest, gap, about) => `  ${grey('lomodo')} ${main(name)}${grey(rest)}${gap}${about}`) : usage);

const job = (m: Model) => (m.embeds ? ', embeddings' : m.transcribes ? ', speech to text' : m.reads ? ', text to speech' : m.decides ? ', decisions' : '');
export const modelList = (models: Model[]) => {
  const wide = (pick: (m: Model) => string) => Math.max(...models.map((m) => pick(m).length));
  if (inked()) {
    const kind = (m: Model) => job(m).slice(2) || 'chat';
    const kinds = Math.max(...models.map((m) => kind(m).length));
    return models.map((m) => `${pad(main(m.short), wide((x) => x.short))}   ${`${gigabytes(m.bytes)} GB`.padStart(8)}   ${kind(m).padEnd(kinds)}   ${grey(m.quant || m.id.split('/').at(-1)!)}`).join('\n');
  }
  return models.map((m) => `${m.short.padEnd(wide((x) => x.short))}   ${m.id.padEnd(wide((x) => x.id))}   ${gigabytes(m.bytes)} GB${job(m)}`).join('\n');
};

/** One line for each agent, by the name that "run" and other apps use. */
export const agentList = (agents: Agent[], models: Model[]) => {
  const names = agents.map((a) => `agent/${a.name}`);
  const wide = Math.max(...names.map((n) => n.length));
  return agents.map((a, i) => `${names[i]!.padEnd(wide)}   ${a.kind === 'model' ? (a.model ? models.find((m) => m.id === a.model)?.short ?? 'its model was deleted' : 'the loaded model') : a.kind === 'loop' ? 'agents in rounds' : 'agents in order'}${a.description ? `, ${a.description}` : ''}`).join('\n');
};
const NO_AGENTS = 'There is no agent yet. Make one on the Agents page of Lomodo.';
export function pickAgent(agents: Agent[], models: Model[], wanted: string): Agent {
  const name = wanted.replace(/^agent\//i, '').toLowerCase();
  const same = agents.filter((a) => a.name === name);
  const found = same.length ? same : name ? agents.filter((a) => a.name.includes(name)) : [];
  if (found.length === 1) return found[0]!;
  throw new Error(!agents.length ? NO_AGENTS : `${found.length ? `Several agents match "${name}". Type more of the name.` : `No agent matches "${name}".`}\n\n${agentList(found.length ? found : agents, models)}`);
}
export const agentsText = (agents: Agent[], models: Model[]) => (agents.length ? agentList(agents, models) : NO_AGENTS);

const NO_CHARACTERS = 'There is no character yet. Make one on the Characters page of Lomodo.';
export const charactersText = (all: Character[]) => {
  if (!all.length) return NO_CHARACTERS;
  const wide = Math.max(...all.map((c) => c.short.length));
  return all.map((c) => `${main('character/')}${pad(main(c.short), wide)}   ${c.name}${c.about ? grey(`, ${c.about}`) : ''}`).join('\n');
};
export function pickCharacter(all: Character[], wanted: string): Character {
  const name = wanted.replace(/^character\//i, '').toLowerCase();
  const found = all.filter((c) => c.short === name);
  const near = found.length ? found : name ? all.filter((c) => c.short.includes(name) || c.name.toLowerCase().includes(name)) : [];
  if (near.length === 1) return near[0]!;
  throw new Error(!all.length ? NO_CHARACTERS : `${near.length ? `Several characters match "${name}". Type more of the name.` : `No character matches "${name}".`}\n\n${charactersText(near.length ? near : all)}`);
}

/** One line for each skill, by the name that is typed after a slash. */
export const skillsText = (skills: Skill[]) => {
  if (!skills.length) return 'There is no skill yet. Make one on the Skills page of Lomodo.';
  const wide = Math.max(...skills.map((s) => s.name.length));
  return skills.map((s) => `${pad(main(s.name), wide)}   ${s.on ? '' : grey('(off) ')}${s.description.replace(/\s+/g, ' ').slice(0, 110)}`).join('\n');
};

const NO_MODELS = 'There is no model on this PC yet. Open Lomodo to find one, or use "lomodo pull".';
/** Finds the model that was meant, or says what to type instead. 'verb' is the command that was typed. */
export function pickModel<T extends Model>(models: T[], wanted?: string, verb = 'serve'): T {
  if (!models.length) throw new Error(NO_MODELS);
  const choices = (list: T[]) => `\n\n${modelList(list)}`;
  if (!wanted) {
    if (models.length === 1) return models[0]!;
    throw new Error(`Say which model, for example: lomodo ${verb} ${models[0]!.short}${choices(models)}`);
  }
  const text = wanted.toLowerCase().replaceAll('\\', '/');
  const same = models.filter((m) => [m.short, m.id, m.name].some((n) => n.toLowerCase() === text));
  const found = same.length ? same : models.filter((m) => m.id.toLowerCase().includes(text) || m.name.toLowerCase().includes(text) || m.short.toLowerCase().includes(text));
  if (found.length === 1) return found[0]!;
  throw new Error(found.length ? `Several models match "${wanted}". Type more of the name.${choices(found)}` : `No model matches "${wanted}".${choices(models)}`);
}

/** Only a full name, because the file is gone afterwards. */
export function exactModel<T extends Model>(models: T[], wanted?: string): T {
  const found = wanted && models.find((m) => [m.short, m.id].some((n) => n.toLowerCase() === wanted.toLowerCase().replaceAll('\\', '/')));
  if (found) return found;
  throw new Error(models.length ? `Type the full name of the model to delete, for example: lomodo rm ${models[0]!.short}\n\n${modelList(models)}` : NO_MODELS);
}

const rows = (all: [string, string | false][]) => all.filter(([, value]) => value).map(([name, value]) => `${grey(name.padEnd(12))}${value}`).join('\n');

export function modelDetails(m: Model): string {
  const reads = [...(m.transcribes ? [] : ['text']), ...(m.vision ? ['images'] : []), ...(m.audioIn ? ['sound'] : [])].join(', ');
  const gives = [...(m.chats || m.transcribes ? ['text'] : []), ...(m.audioOut ? ['speech'] : []), ...(m.embeds ? ['embeddings'] : []), ...(m.decides ? ['decisions'] : [])].join(', ');
  return rows([
    ['Name', m.short], ['Model', m.name], ['File', m.id], ['Size', `${gigabytes(m.bytes)} GB${m.quant ? `, ${m.quant}` : ''}`], ['Context', m.contextMax > 0 && `${thousands(m.contextMax)} tokens at most`],
    ['Reads', reads], ['Answers', gives], ['Thinking', m.thinking && 'yes'], ['Licence', m.licence],
  ]);
}

/** No graphics card that can be used, or one that crashed the engine. */
export const onCpu = ({ memoryTotal, onlyCpu }: Status) => !memoryTotal || Boolean(onlyCpu);

export function statusText(status: Status, settings: Settings, models: Model[], downloads: Download[] = [], image: { name: string; on: 'gpu' | 'cpu' } | null = null): string {
  const model = models.find((m) => m.id === (status.modelId ?? status.resting));
  const named = model ? `${model.short} (${gigabytes(model.bytes)} GB)` : '';
  const state = { running: named, loading: `${named}, still loading`, failed: `none. ${status.error ?? ''}`, stopped: model ? `${named}, unloaded until it is needed` : settings.autoLoad ? 'none, a request can load one' : 'none' }[status.state];
  const memory = (used: number, all: number, paint = ram) => `${inked() ? `${bar(used / all, paint)}  ` : ''}${memoryGb(used)} of ${memoryGb(all)} GB in use`;
  return rows([
    ['Model', status.state === 'running' ? main(state) : state], ['API', `${status.address}/v1`],
    ['Images', image !== null && `${image.name}, loaded on the ${image.on === 'gpu' ? 'graphics card' : 'processor'}`],
    ['Idle', status.state === 'running' && (settings.idleMinutes ? `unloads after ${settings.idleMinutes} min without use` : 'stays in memory')],
    ['GPU', !status.memoryTotal ? 'none found, models run on the processor' : (inked() ? `${memory(status.memoryUsed, status.memoryTotal, gpu)}  ${grey(status.device)}` : `${status.device}, ${memory(status.memoryUsed, status.memoryTotal)}`)], ['RAM', memory(status.ramUsed, status.ramTotal)],
    ['Runs on', status.state === 'running' && status.memoryTotal > 0 && Boolean(status.onlyCpu) && 'the processor, because the graphics card stopped the engine'],
    ['Engine', status.setup ? 'not installed yet' : status.engine],
    ...downloads.filter((d) => d.state === 'downloading' || d.state === 'checking').map((d): [string, string] => ['Download', `${d.name}, ${Math.floor((100 * d.done) / d.total)}%`]),
  ]);
}

/** Takes what people copy: maker/model, a link, and a size after a colon. */
export function pageOf(wanted = ''): { repo: string; size: string } {
  const [, repo, file = '', size = file] = /^(?:https?:\/\/)?(?:(?:www\.)?(?:huggingface\.co|hf\.co)\/)?(\w[\w.-]*\/\w[\w.-]*)(?:\/(?:blob|resolve)\/main\/([^?:]+))?(?:\?[^:]*)?(?::([\w.-]+))?\/?$/.exec(wanted) ?? [];
  if (!repo) throw new Error('Name a page on Hugging Face, for example: lomodo pull unsloth/gemma-4-E2B-it-GGUF:Q4_K_M');
  return { repo, size };
}

/** The file with this size, or the list to choose from. */
export function pickFile(files: RepoFile[], repo: string, size: string, extra = 0): RepoFile {
  if (!files.length) throw new Error(`${repo} has no file that runs here.`);
  const text = size.toLowerCase();
  const found = size ? files.filter((f) => f.quant.toLowerCase() === text || f.path.toLowerCase() === text) : files.length === 1 ? files : [];
  if (found.length === 1) return found[0]!;
  const list = files.map((f) => `${f.quant.padEnd(Math.max(...files.map((x) => x.quant.length)))}   ${gigabytes(f.bytes + extra)} GB`).join('\n');
  throw new Error(`${size ? `There is no size "${size}" on this page.` : 'This page has several sizes.'} Add one, for example: lomodo pull ${repo}:${files[0]!.quant}\n\n${list}`);
}

const address = ({ port, network }: Settings) => `Address: http://127.0.0.1:${port}/v1${network ? ' (also open to other devices on this network)' : ''}
API key: type "lomodo key" in another window. Stop with Ctrl+C.`;
export const served = (model: Model, settings: Settings) => `${model.name} is ready.\n${address(settings)}`;
export const waiting = (settings: Settings) => `The API is ready. The first request that names a model loads it.\n${address(settings)}`;
export const NOT_RUNNING = 'Lomodo is not running. Open the app, or type: lomodo serve';
