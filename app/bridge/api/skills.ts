import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Skill, SkillUpload } from '../../src/lib/backend/types.ts';
import { type Source, LIMITS, type Skills, briefOf, sourceOf } from '../skills.ts';
import { ApiError } from './errors.ts';
import { json, readAll, readJson } from './http.ts';
import { isHere } from '../agents/api.ts';

/**
 * Skills in requests and at /v1/skills, in the forms of both APIs
 * (platform.claude.com/docs/en/build-with-claude/skills-guide and developers.openai.com/api/docs/guides/tools-skills, read on 2026-12-30).
 * Only the text of a skill reaches the model. Neither its programs nor any other code run here.
 */
type Item = Record<string, unknown>;
const MOST = 20;
const wrong = (message: string, param: string, code = 'invalid_skill'): never => { throw new ApiError(400, code, message, param); };
const list = (value: unknown) => (Array.isArray(value) ? value : []) as Item[];

export class SkillApi {
  constructor(readonly skills: Skills, readonly context: () => number) {}

  /** The skill of this id, which is its name. Only the newest version of each is kept. */
  #source(id: unknown, version: unknown, param: string): Source {
    const found = this.skills.all().find((s) => s.name === id);
    if (!found) throw new ApiError(404, 'skill_not_found', `There is no skill '${id}'. Your skills are at /v1/skills.`, param);
    if (!found.on) return wrong(`The skill '${id}' is switched off. Switch it on in Lomodo, on the Skills page.`, param, 'skill_off');
    if (version !== undefined && version !== null && !isVersion(found, version)) throw new ApiError(404, 'version_not_found', `The skill '${id}' has only its newest version here, which is ${found.version}. Use 'latest'.`, param);
    return { ...found, read: (path) => this.skills.read(found.name, path) };
  }

  async #inline({ name, source }: Item, param: string): Promise<Source> {
    const { type, media_type: kind, data } = (source ?? {}) as Item;
    if (type !== 'base64' || kind !== 'application/zip' || typeof data !== 'string') return wrong("An inline skill needs a 'source' with the type 'base64', the media_type 'application/zip' and the 'data'.", param);
    return sourceOf(String(name || 'inline'), new Uint8Array(Buffer.from(data, 'base64'))).catch((error: Error) => wrong(error.message, param));
  }

  #text(all: Source[], param: string): string {
    if (all.length > MOST) wrong(`At most ${MOST} skills are possible in one request.`, param, 'too_many_skills');
    return briefOf([...new Map(all.map((s) => [s.name, s])).values()], Math.round(this.context() * 0.25));
  }

  /** The same request with the text of its skills, and without what the engine does not know. */
  async apply(path: string, body: Item): Promise<Item> {
    if (path.startsWith('/v1/messages')) {
      const { container, ...rest } = body;
      const asked = list((container as Item | null | undefined)?.skills);
      if (!asked.length) return body;
      const all = asked.map((s) => {
        if (s?.type === 'anthropic') return wrong(`The skill '${s.skill_id}' runs at Anthropic and is not on this PC. Use skills of your own, with the type 'custom'.`, 'container.skills', 'skill_not_supported');
        return this.#source(s?.skill_id, s?.version, 'container.skills');
      });
      const text = this.#text(all, 'container.skills');
      // The documentation asks for this tool with skills. There is none here, and the text says so to the model.
      const tools = list(body.tools).filter((t) => !String(t?.type ?? '').startsWith('code_execution'));
      const system = typeof body.system === 'string' ? [{ type: 'text', text: body.system }] : list(body.system);
      return trimmed({ ...rest, system: [...system, { type: 'text', text }] }, body, tools);
    }
    if (path === '/v1/responses') {
      const shells = list(body.tools).filter((t) => t?.type === 'shell' || t?.type === 'local_shell');
      if (!shells.length) return body;
      const asked = shells.flatMap((t) => { const { type, skills } = (t.environment ?? {}) as Item; return type === 'local' ? [] : list(skills); });
      if (!asked.length) return wrong('There is no shell here. Only the skills of a shell tool are read, with the environment container_auto. To run commands, make an agent in Lomodo.', 'tools', 'shell_not_supported');
      const all = await Promise.all(asked.map((s) => (s?.type === 'inline' ? this.#inline(s, 'tools') : s?.type === 'skill_reference' ? this.#source(s.skill_id, s.version, 'tools') : wrong("A skill needs the type 'skill_reference' or 'inline'.", 'tools'))));
      const text = this.#text(all, 'tools');
      return trimmed({ ...body, instructions: [body.instructions, text].filter(Boolean).join('\n\n') }, body, list(body.tools).filter((t) => !shells.includes(t)));
    }
    // OpenAI has no skills in chat completions. The names in 'skills' are an addition of this app.
    const { skills, ...rest } = body;
    if (!Array.isArray(skills)) return body;
    if (!skills.length) return rest;
    const text = this.#text(skills.map((name) => this.#source(name, undefined, 'skills')), 'skills');
    const messages = list(body.messages);
    const [first, ...others] = messages;
    const starts = first?.role === 'system' || first?.role === 'developer';
    const before = typeof first?.content === 'string' ? first.content : list(first?.content).map((p) => p.text ?? '').join('\n');
    return { ...rest, messages: starts ? [{ ...first, content: `${before}\n\n${text}` }, ...others] : [{ role: 'system', content: text }, ...messages] };
  }

  async handle(request: IncomingMessage, response: ServerResponse, url: URL, claude: boolean) {
    const [, id, part, version, content] = /^\/v1\/skills(?:\/([\w-]+)(?:\/(versions|content)(?:\/([\w-]+)(\/content)?)?)?)?\/?$/.exec(url.pathname) ?? [];
    const { method } = request;
    // A skill can bring programs, which an agent may run after asking. So only this PC may bring or delete one.
    if (method !== 'GET' && !isHere(request)) throw new ApiError(403, 'only_on_this_pc', 'Skills can only be added and deleted from the PC that Lomodo runs on.');
    const shape = claude ? forClaude : forOpenAi;
    if (!id && /^\/v1\/skills\/?$/.test(url.pathname)) {
      if (method === 'POST') return json(response, 200, shape(await this.#add(request)));
      if (method === 'GET') return json(response, 200, this.#list(url.searchParams, claude));
      throw new ApiError(405, 'method_not_allowed', 'Use GET or POST for /v1/skills.');
    }
    const found = this.skills.all().find((s) => s.name === id);
    if (!id || !found) throw new ApiError(404, 'skill_not_found', `There is no skill '${id ?? ''}'.`, 'skill_id');
    if (part === 'versions' && !version) {
      if (method === 'POST') return json(response, 200, versionOf(await this.#add(request, id), claude));
      if (method === 'GET') return json(response, 200, { ...(claude ? { next_page: null } : { object: 'list', first_id: versionOf(found, false).id, last_id: versionOf(found, false).id, has_more: false }), data: [versionOf(found, claude)] });
    }
    if (version && !isVersion(found, version)) throw new ApiError(404, 'version_not_found', `Only the newest version of '${id}' is kept, which is ${found.version}.`, 'version');
    if (method === 'GET' && (part === 'content' || content)) {
      const data = this.skills.pack(id);
      return void response.writeHead(200, { 'Content-Type': 'application/zip', 'Content-Length': data.length, 'Content-Disposition': `attachment; filename="${id}.zip"` }).end(data);
    }
    if (method === 'GET') return json(response, 200, version ? versionOf(found, claude) : shape(found));
    if (method === 'DELETE' && !part) {
      try { this.skills.remove(id); } catch (error) { throw new ApiError(409, 'skill_in_use', (error as Error).message, 'skill_id'); }
      return json(response, 200, claude ? { id, skill_id: id, type: 'skill_deleted' } : { id, object: 'skill.deleted', deleted: true });
    }
    if (method === 'DELETE') throw new ApiError(400, 'last_version', 'A skill has only its newest version here. Delete the skill itself.', 'version');
    if (method === 'POST' && !part) {
      const { default_version: wanted } = await readJson(request);
      if (wanted !== undefined && !isVersion(found, wanted)) throw new ApiError(404, 'version_not_found', `Only the newest version of '${id}' is kept, which is ${found.version}.`, 'default_version');
      return json(response, 200, shape(found));
    }
    throw new ApiError(405, 'method_not_allowed', 'This is not possible for a skill.');
  }

  #list(asked: URLSearchParams, claude: boolean) {
    let all = this.skills.all().filter((s) => !s.problem && s.on);
    if (asked.get('source') === 'anthropic') all = [];
    if (asked.get('order') === 'asc') all.reverse();
    const after = asked.get('after') ?? asked.get('page');
    const at = after ? all.findIndex((s) => s.name === after) + 1 : 0;
    const most = Math.min(100, Math.max(1, Number(asked.get('limit')) || 20));
    const data = all.slice(at, at + most);
    const more = at + most < all.length;
    if (claude) return { data: data.map(forClaude), has_more: more, next_page: more ? data.at(-1)!.name : null };
    return { object: 'list', data: data.map(forOpenAi), first_id: data[0]?.name ?? null, last_id: data.at(-1)?.name ?? null, has_more: more };
  }

  /** A form with 'files[]': one ZIP file, or the files of a folder. */
  async #add(request: IncomingMessage, id?: string): Promise<Skill> {
    const form = await new Response(await readAll(request, LIMITS.bytes + 1024 ** 2), { headers: { 'Content-Type': request.headers['content-type'] ?? '' } }).formData()
      .catch((error) => { if (error instanceof ApiError) throw error; throw new ApiError(400, 'invalid_form', "Send a form with the files of the skill in 'files[]'.", 'files'); });
    const files = [...form.getAll('files[]'), ...form.getAll('files')].filter((f) => f instanceof File);
    if (!files.length) wrong("The files are missing. Send a ZIP file, or each file of the folder, as 'files[]'.", 'files');
    const uploads = await Promise.all(files.map(async (f): Promise<SkillUpload> => ({ path: f.name, data: Buffer.from(await f.arrayBuffer()).toString('base64') })));
    try {
      const draft = await this.skills.look(uploads);
      if (id && draft.name !== id) return wrong(`This SKILL.md has the name '${draft.name}', and not '${id}'.`, 'files');
      if (!id && draft.replaces) throw new ApiError(409, 'skill_exists', `There is already a skill '${draft.name}'. Send a new version to /v1/skills/${draft.name}/versions.`, 'files');
      this.skills.add(draft.id, true);
      return this.skills.use(draft.name);
    } catch (error) { if (error instanceof ApiError) throw error; return wrong((error as Error).message, 'files'); }
  }
}

function trimmed(next: Item, body: Item, tools: Item[]): Item {
  if (tools.length) return { ...next, tools };
  const { tools: _, tool_choice: __, parallel_tool_calls: ___, ...rest } = next;
  return body.tools === undefined ? next : rest;
}

const isVersion = ({ version }: Skill, wanted: unknown) => ['latest', String(version), `skver_${version}`].includes(String(wanted));
const day = (skill: Skill) => new Date(skill.changed).toISOString();
const forClaude = (s: Skill): Item => ({ id: s.name, type: 'skill', display_name: s.name, description: s.description, created_at: day(s), updated_at: day(s), latest_version_id: `skver_${s.version}`, source: { type: 'custom' } });
const forOpenAi = (s: Skill): Item => ({ id: s.name, object: 'skill', created_at: Math.floor(s.changed / 1000), name: s.name, description: s.description, default_version: String(s.version), latest_version: String(s.version) });
const versionOf = (s: Skill, claude: boolean): Item => (claude ? { id: `skver_${s.version}`, type: 'skill_version', skill_id: s.name, name: s.name, description: s.description, directory: s.name, created_at: day(s) }
  : { id: `skver_${s.version}`, object: 'skill.version', skill_id: s.name, version: String(s.version), name: s.name, description: s.description, created_at: Math.floor(s.changed / 1000) });
