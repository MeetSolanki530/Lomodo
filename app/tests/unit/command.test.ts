// @vitest-environment node
import { randomUUID } from 'node:crypto';
import { type ChildProcess, spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { build } from 'vite';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AgentBook } from '../../bridge/agents/book.ts';
import { newAgent } from '../../bridge/agents/check.ts';
import { exactModel, modelDetails, modelList, pageOf, pickFile, pickModel, statusText } from '../../bridge/command.ts';
import { shortName, tidy } from '../../bridge/models/names.ts';
import { takeSeat } from '../../bridge/single.ts';
import { Store } from '../../bridge/store.ts';
import type { Settings, Status } from '../../src/lib/backend/types.ts';
import { testEmbedder, testModel } from '../fixtures/gguf.ts';
import { startHub } from '../fixtures/hub.ts';

const model = (id: string, name = id) => ({ id, name, short: tidy(name), chats: true, transcribes: false, whisper: false, decides: false, bytes: 2e9, quant: '', contextMax: 0, vision: false, audioIn: false, audioOut: false, thinking: false, embeds: false, licence: '' });

describe('choosing a model by name', () => {
  const omni = model('LFM3-GGUF/lfm3-omni-Q8_0.gguf', 'LFM3 Omni 2B');
  const small = model('LFM3-GGUF/lfm3-omni-Q4_K_M.gguf', 'LFM3 Omni 2B small');
  const other = model('Nomic/nomic.gguf', 'nomic');
  it('takes the only one, a full name, or a part that fits one', () => {
    expect(pickModel([omni])).toBe(omni);
    expect(pickModel([omni, small, other], 'lfm3 omni 2b')).toBe(omni);
    expect(pickModel([omni, small, other], 'q4_k')).toBe(small);
    expect(pickModel([omni, small, other], 'nomic\\NOMIC.gguf')).toBe(other);
  });
  it('says what to type otherwise', () => {
    expect(() => pickModel([])).toThrow('no model on this PC');
    expect(() => pickModel([omni, other])).toThrow(/Say which.*serve lfm3-omni-2b.*nomic\.gguf/s);
    expect(() => pickModel([omni, small, other], 'omni')).toThrow(/Several.*Q8_0.*Q4_K_M/s);
    expect(() => pickModel([omni], 'llama')).toThrow('No model matches "llama"');
    expect(modelList([{ ...other, embeds: true }])).toBe('nomic   Nomic/nomic.gguf   2.0 GB, embeddings');
    // A part of a name is not enough to delete a file.
    expect(exactModel([omni, other], 'NOMIC')).toBe(other);
    expect(() => exactModel([omni, other], 'nom')).toThrow(/full name.*lomodo rm/s);
  });
  it('shows the details of a model, and what is loaded', () => {
    expect(modelDetails({ ...omni, quant: 'Q8_0', vision: true, audioOut: true, contextMax: 32768, licence: 'mit' })).toMatch(/Name +lfm3-omni-2b\n.*Size +2\.0 GB, Q8_0\n.*Reads +text, images\nAnswers +text, speech\nLicence +mit/s);
    expect(modelDetails({ ...other, chats: false, decides: true })).toContain('decisions');
    const settings = { idleMinutes: 10, autoLoad: true } as Settings;
    const status = { state: 'running', modelId: omni.id, address: 'http://127.0.0.1:8080', device: 'RTX', memoryUsed: 2 * 1024 ** 3, memoryTotal: 4 * 1024 ** 3, ramUsed: 8 * 1024 ** 3, ramTotal: 16 * 1024 ** 3, engine: 'llama.cpp' } as Status;
    expect(statusText(status, settings, [omni])).toMatch(/Model +lfm3-omni-2b \(2\.0 GB\)\nAPI +http:\/\/127\.0\.0\.1:8080\/v1\nIdle .*10 min .*\nGPU +RTX, 2\.0 of 4\.0 GB in use\nRAM/);
    expect(statusText({ ...status, state: 'stopped', modelId: null, memoryTotal: 0 }, settings, [omni])).toMatch(/^Model +none, a request can load one\nAPI .*\nGPU +none found, models run on the processor\nRAM/);
    expect(statusText({ ...status, state: 'stopped', modelId: null, resting: omni.id }, settings, [omni])).toMatch(/^Model +lfm3-omni-2b \(2\.0 GB\), unloaded until it is needed/);
    expect(statusText({ ...status, state: 'failed', modelId: null, error: 'Too big.' }, settings, [omni])).toContain('none. Too big.');
    expect(statusText(status, settings, [omni], [], { name: 'Vega', on: 'gpu' })).toMatch(/\nImages +Vega, loaded on the graphics card\n/);
  });
});

describe('a page on Hugging Face', () => {
  it('is found in what people copy', () => {
    for (const text of ['a/B-GGUF', 'hf.co/a/B-GGUF', 'https://huggingface.co/a/B-GGUF', 'https://huggingface.co/a/B-GGUF/']) expect(pageOf(text)).toEqual({ repo: 'a/B-GGUF', size: '' });
    expect(pageOf('a/B-GGUF:Q4_K_M')).toEqual({ repo: 'a/B-GGUF', size: 'Q4_K_M' });
    expect(pageOf('https://huggingface.co/a/B-GGUF/blob/main/b-Q8_0.gguf?download=true')).toEqual({ repo: 'a/B-GGUF', size: 'b-Q8_0.gguf' });
    for (const text of ['', 'model', 'a/b/c d', 'https://example.com/a/b']) expect(() => pageOf(text), text).toThrow('Name a page');
  });
  it('gives the wanted size, or the list', () => {
    const file = (quant: string) => ({ path: `m-${quant}.gguf`, quant, bytes: 1e9, sha256: '' });
    expect(pickFile([file('Q4_0'), file('Q8_0')], 'a/b', 'q8_0').quant).toBe('Q8_0');
    expect(pickFile([file('Q4_0')], 'a/b', '').quant).toBe('Q4_0');
    expect(() => pickFile([file('Q4_0'), file('Q8_0')], 'a/b', '', 1e9)).toThrow(/several sizes.*lomodo pull a\/b:Q4_0.*Q8_0   2\.0 GB/s);
    expect(() => pickFile([file('Q4_0')], 'a/b', 'Q9')).toThrow('no size "Q9"');
    expect(() => pickFile([], 'a/b', '')).toThrow('no file that runs here');
  });
});

describe('short names', () => {
  it.each([
    ['LFM3-Omni-2B-GGUF/LFM3-Omni-2B-Q8_0.gguf', 'Q8_0', 'lfm3-omni'], ['a/Qwen3-ASR-0.6B-Q8_0.gguf', 'Q8_0', 'qwen3-asr'], ['a/gemma-4-E2B-it-Q4_K_M.gguf', 'Q4_K_M', 'gemma-4'],
    ['a/Voxtral-Mini-3B-2507-Q4_K_M.gguf', 'Q4_K_M', 'voxtral-mini'], ['a/nomic-embed-text-v1.5.f16.gguf', 'F16', 'nomic-embed-text-v1.5'], ['a/Llama-3_2-1B-Instruct.gguf', '', 'llama-3.2'], ['a/7B.gguf', '', '7b'],
  ])('%s', (id, quant, name) => expect(shortName(id, quant, [])).toBe(name));
  it('adds the size, the compression, then a number when the name is taken', () => {
    const taken: string[] = [];
    for (let i = 0; i < 4; i++) taken.push(shortName('a/Tiny-2B-Q8_0.gguf', 'Q8_0', taken));
    expect(taken).toEqual(['tiny', 'tiny-2b', 'tiny-2b-q8-0', 'tiny-2']);
  });
});

it('gives the seat to one, tells the others its address, and frees it', async () => {
  const home = join(tmpdir(), randomUUID());
  const one = await takeSeat(home);
  if (!one.first) throw new Error('not first');
  const second = takeSeat(home);
  one.tell('http://127.0.0.1:1');
  const two = await second;
  expect(two).toMatchObject({ first: false, address: 'http://127.0.0.1:1' });
  expect((await takeSeat(`${home}-other`)).first).toBe(true);
  if (!two.first) two.other.destroy();
});

describe('the lomodo program', () => {
  let home: string;
  const running: ChildProcess[] = [];
  const project = resolve(import.meta.dirname, '../..');
  const program = join(project, 'node_modules/.cli-test');
  // The same bundle as in the installed app.
  beforeAll(() => build({ root: project, configFile: join(project, 'vite.service.config.ts'), logLevel: 'error', build: { outDir: program, emptyOutDir: true } }), 30_000);
  afterAll(() => rmSync(program, { recursive: true, force: true }));
  beforeEach(() => {
    home = mkdtempSync(join(tmpdir(), 'app-cli-'));
    for (const [name, data] of [['alpha', testModel('Alpha')], ['words', testEmbedder('Words')]] as const) {
      mkdirSync(join(home, 'models', name), { recursive: true });
      writeFileSync(join(home, 'models', name, `${name}.gguf`), data);
    }
    mkdirSync(join(home, 'data'));
    const store = new Store(join(home, 'data', 'app.db'), { folder: join(home, 'models') });
    store.saveSettings({ ...store.settings(), port: 18471, key: 'sk-cli' });
    store.setName('words/words.gguf', 'my-words');
    store.close();
  });
  afterEach(async () => {
    for (const child of running.splice(0)) if (child.exitCode === null && !child.signalCode) { const gone = new Promise((r) => child.once('exit', r)); child.kill(); await gone; }
    rmSync(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  });
  let more: Record<string, string> = {};
  afterEach(() => { more = {}; });
  function run(...args: string[]) {
    const child = spawn(process.execPath, [join(program, 'service.mjs'), ...args], {
      windowsHide: true, env: { ...process.env, APP_HOME: home, APP_PORT: '18472', APP_ENGINES: '', NODE_NO_WARNINGS: '1', GPU_INFO: 'NVIDIA GeForce RTX 3050 Ti Laptop GPU, 4096, 1000, 92', ENGINE_COMMAND: JSON.stringify([process.execPath, join(project, 'tests/fixtures/engine.mjs')]), ...more },
    });
    running.push(child);
    let text = '';
    child.stdout.on('data', (d) => (text += d));
    child.stderr.on('data', (d) => (text += d));
    const ended = new Promise<number | null>((done) => child.once('close', done));
    return { child, ended, text: () => text, says: (what: string | RegExp) => expect.poll(() => text, { timeout: 10_000 }).toMatch(what) };
  }
  const ask = (path: string) => fetch(`http://127.0.0.1:18471/v1/${path}`, { headers: { Authorization: 'Bearer sk-cli' } }).then((r) => r.status, () => 0);

  it('lists, shows the key, and explains itself', async () => {
    const all = [run('list'), run('key'), run('help'), run('nonsense'), run('status'), run('serve', 'zeta')];
    expect(await Promise.all(all.map((r) => r.ended))).toEqual([0, 0, 0, 1, 1, 1]);
    const [list, key, help, bad, status, unknown] = all.map((r) => r.text());
    expect(list).toMatch(/^alpha {6}alpha\/alpha\.gguf {3}.*\nmy-words {3}words\/words\.gguf .*embeddings/);
    expect(key!.trim()).toBe('sk-cli');
    expect(help).toContain('lomodo serve');
    expect(bad).toMatch(/Unknown command: nonsense/);
    // The other command may hold the seat for a moment.
    expect(status).toMatch(/not running|Lomodo was closed/);
    expect(unknown).toMatch(/No model matches "zeta"/);
  }, 20_000);

  it('shows skills, and asks with one', async () => {
    mkdirSync(join(home, 'skills', 'short-mail'), { recursive: true });
    writeFileSync(join(home, 'skills', 'short-mail', 'SKILL.md'), '---\nname: short-mail\ndescription: Writes a short mail.\n---\nBe brief.');
    const list = run('skills');
    expect(await list.ended).toBe(0);
    expect(list.text()).toBe('short-mail   Writes a short mail.\n');
    const serve = run('serve', 'alpha');
    await serve.says('Alpha is ready');
    const [asked, wrong, near] = [run('run', 'alpha', '/short-mail berth 27'), run('run', 'alpha', '/zzz x'), run('run', 'alpha', '/short')];
    expect(await Promise.all([asked.ended, wrong.ended, near.ended])).toEqual([0, 1, 0]);
    expect(asked.text()).toContain('Test reply');
    expect(wrong.text()).toContain('no skill "zzz"');
    expect(near.text()).toContain('Writes a short mail.');
    const answer = await fetch('http://127.0.0.1:18471/v1/skills', { headers: { Authorization: 'Bearer sk-cli', 'anthropic-version': '2023-06-01' } }).then((r) => r.json());
    expect(answer.data).toMatchObject([{ id: 'short-mail', type: 'skill', source: { type: 'custom' } }]);
  }, 20_000);

  it('serves without a window, lets a window join, and ends the window when it stops', async () => {
    const serve = run('serve', 'alpha');
    await serve.says(/Alpha is ready\.\nAddress: http:\/\/127\.0\.0\.1:18471\/v1/);
    expect(serve.text()).not.toContain('sk-cli');
    expect(await ask('models')).toBe(200);
    const twice = run('serve', 'words');
    expect(await twice.ended).toBe(1);
    expect(twice.text()).toContain('already running');
    // The window gets the address of the one that runs, and leaves it running when it closes.
    const window = run();
    await window.says(/^ready http:\/\/127\.0\.0\.1:18472\/\?key=[\w-]{43}\r?\n$/);
    // Whoever has only the address sees nothing of the app.
    expect((await fetch('http://127.0.0.1:18472/')).status).toBe(403);
    window.child.stdin.end();
    expect(await window.ended).toBe(0);
    expect(await ask('models')).toBe(200);
    const again = run();
    await again.says('ready');
    serve.child.kill();
    expect(await again.ended).toBe(1);
  }, 20_000);

  it('loads, shows, unloads and deletes while it runs', async () => {
    const serve = run('serve');
    await serve.says(/The API is ready\. The first request.*\nAddress/);
    const say = async (...args: string[]) => { const r = run(...args); const code = await r.ended; return `${code} ${r.text()}`; };
    expect(await say('status')).toMatch(/^0 Model +none, a request can load one/);
    expect(await say('unload')).toContain('No model was loaded.');
    expect(await say('load', 'alp')).toMatch(/^0 Loading Alpha\r?\nAlpha is ready\./);
    expect(await say('ps')).toMatch(/^0 Model +alpha \(/);
    expect(await say('stop')).toContain('Alpha is unloaded.');
    expect(await say('show', 'my-words')).toMatch(/^0 Name +my-words\n.*Answers +embeddings/s);
    expect(await say('load', 'nothing')).toMatch(/^1 No model matches/);
    expect(await say('rm', 'alph')).toMatch(/^1 Type the full name/);
    expect(await say('rm', 'alpha')).toMatch(/^0 Alpha is deleted/);
    expect(await say('list')).not.toContain('alpha');
  }, 30_000);

  it('answers a question, with or without a running Lomodo', async () => {
    const alone = run('run', 'alpha', 'Hello', 'there');
    expect(await alone.ended).toBe(0);
    expect(alone.text()).toMatch(/Loading Alpha\r?\nTest reply with `code`\./);
    // It ends with the chat, and leaves no engine behind.
    expect(await ask('models')).toBe(0);
    const words = run('run', 'my-words', 'Hi');
    expect(await words.ended).toBe(1);
    expect(words.text()).toContain('makes embeddings');
    const serve = run('serve', 'alpha');
    await serve.says('is ready');
    const piped = run('run', 'alpha');
    piped.child.stdin.end('A question from a file');
    expect(await piped.ended).toBe(0);
    expect(piped.text()).toBe('Test reply with `code`.\n');
    expect(await ask('models')).toBe(200);
  }, 30_000);

  it('lists agents, and runs one with its tools', async () => {
    expect(await run('agents').ended).toBe(0);
    const book = new AgentBook(join(home, 'data', 'app.db'));
    book.saveAgent(newAgent({ name: 'keeper', description: 'Keeps notes.', model: 'alpha/alpha.gguf', folder: home, tools: [{ from: 'own', name: 'calculate', ask: false }, { from: 'own', name: 'write_file', ask: true }] }));
    book.close();
    const list = run('agents');
    await list.ended;
    expect(list.text()).toBe('agent/keeper   alpha, Keeps notes.\n');
    const wrong = run('run', 'agent/nobody', 'Hi');
    expect(await wrong.ended).toBe(1);
    expect(wrong.text()).toMatch(/No agent matches "nobody"\.\n\nagent\/keeper/);
    // Without a running Lomodo it loads the model by itself. Nobody can be asked, so the file is not written.
    const one = run('run', 'agent/keep', 'call calculate {"sum":"6*7"} call write_file {"path":"a.txt","text":"x"}');
    expect(await one.ended).toBe(0);
    expect(one.text()).toContain('calculate {"sum":"6*7"}\nkeeper wants to use write_file {"path":"a.txt","text":"x"}');
    expect(one.text()).toMatch(/I got \*\*42, Refused: The user did not agree to this\..*\*\*\.\n$/);
    expect(existsSync(join(home, 'a.txt'))).toBe(false);
  }, 40_000);

  it('downloads, with and without a running Lomodo', async () => {
    const hub = await startHub('maker/Beta-GGUF', [{ path: 'Beta-Q4_0.gguf', data: testModel('Beta', 3000) }, { path: 'Beta-Q8_0.gguf', data: testModel('Beta big', 5000) }]);
    more = { HF_URL: hub.url };
    try {
      const vague = run('pull', 'maker/Beta-GGUF');
      expect(await vague.ended).toBe(1);
      expect(vague.text()).toMatch(/several sizes.*pull maker\/Beta-GGUF:Q4_0/s);
      const one = run('pull', 'hf.co/maker/Beta-GGUF:q4_0');
      expect(await one.ended).toBe(0);
      expect(one.text()).toMatch(/Beta Q4_0 is on this PC as beta/);
      const serve = run('serve');
      await serve.says('The API is ready');
      const two = run('pull', 'maker/Beta-GGUF:Q8_0');
      expect(await two.ended).toBe(0);
      const list = run('list');
      await list.ended;
      expect(list.text()).toMatch(/Beta-Q4_0\.gguf.*\n.*Beta-Q8_0\.gguf/);
    } finally { hub.close(); }
  }, 30_000);

  it('tells the window about the setting for closing it', async () => {
    const window = run();
    // Without the lines of the menu, which come in between.
    const says = (what: RegExp) => expect.poll(() => window.text().replace(/^menu .*\r?\n/gm, ''), { timeout: 10_000 }).toMatch(what);
    await says(/ready .*\ncolour #164e35(?: cap)?\r?\nstartup off\r?\ntray off/);
    const key = /key=([\w-]+)/.exec(window.text())![1]!;
    const call = (name: string, ...args: unknown[]) => fetch(`http://127.0.0.1:18472/app/call/${name}`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-lomodo-page': key }, body: JSON.stringify(args) }).then((r) => r.json());
    const { result } = await call('settings');
    await call('saveSettings', { ...result, tray: true });
    await says(/tray off\r?\ntray on/);
    // The icons get the colour, but only when it changes.
    await call('saveSettings', { ...result, tray: true, accent: '#ff0000' });
    await says(/tray on\r?\ncolour #\w{6}(?: cap)?\r?\ntray on/);
    await call('saveSettings', { ...result, tray: false, startup: true });
    await says(/startup on\r?\ntray off/);
    // The menu next to the clock: a click comes back as a line, and other apps notice it.
    await window.says(/^menu .*"id":"load alpha\/alpha\.gguf"/m);
    await expect.poll(() => ask('models')).toBe(200);
    window.child.stdin.write('tray pause\n');
    await window.says(/^menu .*"id":"resume"/m);
    expect(await ask('models')).toBe(503);
    window.child.stdin.write('tray resume\ntray load alpha/alpha.gguf\n');
    await window.says(/^menu .*Alpha is loaded/m);
    expect(await ask('models')).toBe(200);
    // One setting alone leaves the others as they are.
    await call('saveSettings', { dictationLanguage: 'hi' });
    expect((await call('settings')).result).toMatchObject({ dictationLanguage: 'hi', startup: true, accent: result.accent });
    window.child.stdin.end();
    expect(await window.ended).toBe(0);
  }, 20_000);
});
