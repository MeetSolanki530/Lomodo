// Builds the installer: node scripts/installer.mjs
// Needs Rust, the Visual C++ Build Tools and the official Node for Windows.
import { execFile, execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { builds, RELEASE, WHISPER } from '../bridge/engine/builds.ts';
import { CUDA_PICTURES, PICTURES, packs, tiny } from '../bridge/packs.ts';
import { copyFileSync, createReadStream, createWriteStream, cpSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { promisify } from 'node:util';

const app = resolve(import.meta.dirname, '..');
const core = join(app, '../core');
const out = join(app, 'build/service');
const run = promisify(execFile);
const vite = (...args) => run(process.execPath, [join(app, 'node_modules/vite/bin/vite.js'), 'build', ...args], { cwd: app });
const env = { ...process.env, PATH: `${join(homedir(), '.cargo/bin')};${process.env.PATH}` };

/** Windows checks the digital signature, and it must be from the company we expect. */
function checkSignature(file, signer) {
  const found = execFileSync('powershell', ['-NoProfile', '-Command', '$s = Get-AuthenticodeSignature -LiteralPath $env:FILE; "$($s.Status) $($s.SignerCertificate.Subject)"'], { encoding: 'utf8', env: { ...process.env, FILE: file, PSModulePath: '' } }).trim();
  if (!found.startsWith('Valid ') || !found.includes(signer)) throw new Error(`${file} has no valid signature of ${signer}: ${found}`);
  console.log(`signed: ${file.split(/[\\/]/).at(-1)} (${signer})`);
}

/** Only the program that nodejs.org published goes into the installer. */
async function addNode() {
  const list = await (await fetch(`https://nodejs.org/dist/${process.version}/SHASUMS256.txt`)).text();
  const official = /^(\w+) +win-x64\/node\.exe$/m.exec(list)?.[1];
  if (createHash('sha256').update(readFileSync(process.execPath)).digest('hex') !== official) throw new Error('This Node is not the official build for Windows x64.');
  copyFileSync(process.execPath, join(out, 'node.exe'));
  checkSignature(join(out, 'node.exe'), 'OpenJS Foundation');
  console.log(`checked with nodejs.org: node.exe ${official}`);
}

/** The Visual C++ runtime files the engine asks for. Microsoft allows shipping them next to a program. */
function addRuntime() {
  const where = join(process.env['ProgramFiles(x86)'], 'Microsoft Visual Studio/Installer/vswhere.exe');
  const studio = execFileSync(where, ['-latest', '-products', '*', '-property', 'installationPath'], { encoding: 'utf8' }).trim();
  const root = join(studio, 'VC/Redist/MSVC');
  const folder = readdirSync(root).filter((n) => /^\d/.test(n)).sort((a, b) => b.localeCompare(a, 'en', { numeric: true }))
    .flatMap((n) => { const x64 = join(root, n, 'x64'); return existsSync(x64) ? readdirSync(x64).filter((f) => f.endsWith('.CRT')).map((f) => join(x64, f)) : []; })[0];
  if (!folder) throw new Error('The Visual C++ runtime files were not found.');
  mkdirSync(join(out, 'runtime'));
  for (const name of ['msvcp140.dll', 'vcruntime140.dll', 'vcruntime140_1.dll']) {
    copyFileSync(join(folder, name), join(out, 'runtime', name));
    checkSignature(join(out, 'runtime', name), 'Microsoft Corporation');
  }
}

/** Every engine goes in, still packed, so installing needs no internet. The installer unpacks only the one it needs. Downloads are kept for the next build. */
async function addEngines() {
  const kept = join(app, '../step0/downloads');
  mkdirSync(kept, { recursive: true });
  const releases = await Promise.all([`llama.cpp/releases/tags/${RELEASE}`, `whisper.cpp/releases/tags/${WHISPER.release}`]
    .map(async (path) => (await fetch(`https://api.github.com/repos/ggml-org/${path}`)).json()));
  const official = new Map(releases.flatMap((r) => r.assets ?? []).map((a) => [a.browser_download_url, a.digest]));
  // Whisper is a part of every build.
  const parts = new Map(Object.values(builds).flatMap((b) => b.files).map((f) => [f.name, f]));
  await Promise.all([...parts.values()].map(async ({ name, sha256, site }) => {
    if (official.get(site + name) !== `sha256:${sha256}`) throw new Error(`${name}: GitHub gives another checksum than ours.`);
    const file = join(kept, name);
    if (!existsSync(file)) {
      const response = await fetch(site + name);
      if (!response.ok) throw new Error(`${name}: ${response.status}`);
      await pipeline(Readable.fromWeb(response.body), createWriteStream(`${file}.part`));
      renameSync(`${file}.part`, file);
    }
    const hash = createHash('sha256');
    for await (const chunk of createReadStream(file)) hash.update(chunk);
    if (hash.digest('hex') !== sha256) throw new Error(`${file} is damaged. Delete it and build again.`);
    console.log(`checked with GitHub: ${name} ${sha256}`);
  }));
  const cases = Object.values(builds).map((b) => [`  \${If} \${NAME} == "${b.name}"`,
    ...b.files.map(({ name }) => `    File "/oname=service\\engine\\${name}" "${join(kept, name)}"`), '  ${EndIf}'].join('\n'));
  writeFileSync(join(app, 'build/engines.nsh'), `!macro UNPACK_ENGINE NAME\n${cases.join('\n')}\n!macroend\n`);
}

/** Python and npm for the programs of skills, still packed. So they run on a PC that has neither, also without internet. */
async function addPacks() {
  const kept = join(app, '../step0/downloads');
  mkdirSync(kept, { recursive: true });
  mkdirSync(join(out, 'packs'));
  for (const { name, version, url, sha256, file: inside } of Object.values(packs)) {
    const file = join(kept, `${version}-${name}`);
    if (!existsSync(file)) {
      const response = await fetch(url);
      if (!response.ok) throw new Error(`${name}: ${response.status}`);
      writeFileSync(file, Buffer.from(await response.arrayBuffer()));
    }
    if (createHash('sha256').update(readFileSync(file)).digest('hex') !== sha256) throw new Error(`${file} is damaged. Delete it and build again.`);
    copyFileSync(file, join(out, 'packs', name));
    if (!inside.endsWith('.exe')) continue;
    const look = join(app, 'build/look');
    mkdirSync(look, { recursive: true });
    execFileSync(join(process.env.SystemRoot, 'System32/tar.exe'), ['-xf', file, '-C', look, inside, 'tools/LICENSE.txt']);
    checkSignature(join(look, inside), 'Python Software Foundation');
  }
}

/** Speech to text works right after installing: what TinyASR always needs, one of its packs, and the smallest Whisper, which knows 99 languages. */
async function addSpeech() {
  const kept = join(app, '../step0/downloads/tiny');
  for (const folder of [kept, join(out, 'packs/tiny'), join(out, 'packs/speech')]) mkdirSync(folder, { recursive: true });
  for (const { name, url, sha256, model } of tiny) {
    const file = join(kept, name);
    if (!existsSync(file)) {
      const response = await fetch(url);
      if (!response.ok) throw new Error(`${name}: ${response.status}`);
      writeFileSync(file, Buffer.from(await response.arrayBuffer()));
    }
    if (createHash('sha256').update(readFileSync(file)).digest('hex') !== sha256) throw new Error(`${file} is damaged. Delete it and build again.`);
    copyFileSync(file, join(out, model ? 'packs/speech' : 'packs/tiny', name));
    console.log(`checked: ${name} ${sha256}`);
  }
}

/** The engines for images, still packed: for every card through Vulkan, and for those of NVIDIA through CUDA. They are unpacked when somebody makes the first image. */
async function addPictures() {
  for (const { name, url, sha256 } of [PICTURES, CUDA_PICTURES]) {
    const kept = join(app, '../step0/downloads', name);
    if (!existsSync(kept)) {
      const response = await fetch(url);
      if (!response.ok) throw new Error(`${name}: ${response.status}`);
      writeFileSync(kept, Buffer.from(await response.arrayBuffer()));
    }
    if (createHash('sha256').update(readFileSync(kept)).digest('hex') !== sha256) throw new Error(`${kept} is damaged. Delete it and build again.`);
    copyFileSync(kept, join(out, 'packs', name));
    console.log(`checked: ${name} ${sha256}`);
  }
}

const licencesIn = (folder) => readdirSync(folder).filter((n) => /^(licen[cs]e|copying|notice|third.party)/i.test(n) && statSync(join(folder, n)).isFile()).map((n) => readFileSync(join(folder, n), 'utf8').trim());

/** The licence of everything inside the installer, and of the engine it downloads. */
async function addLicences() {
  const text = async (url) => { const r = await fetch(url); if (!r.ok) throw new Error(`${url}: ${r.status}`); return (await r.text()).trim(); };
  const byText = new Map();
  const add = (name, licence) => byText.set(licence, [...(byText.get(licence) ?? []), name]);
  add('Lomodo', readFileSync(join(app, '../LICENSE'), 'utf8').trim());
  add(`Node.js ${process.version}`, await text(`https://raw.githubusercontent.com/nodejs/node/${process.version}/LICENSE`));
  add('llama.cpp', await text(`https://raw.githubusercontent.com/ggml-org/llama.cpp/${RELEASE}/LICENSE`));
  add(`whisper.cpp ${WHISPER.version}`, await text(`https://raw.githubusercontent.com/ggml-org/whisper.cpp/${WHISPER.release}/LICENSE`));
  add(`stable-diffusion.cpp by Unsloth ${CUDA_PICTURES.release}`, await text(`https://raw.githubusercontent.com/unslothai/stable-diffusion.cpp/${CUDA_PICTURES.release}/LICENSE`));
  add(`stable-diffusion.cpp ${PICTURES.release}`, await text('https://raw.githubusercontent.com/leejet/stable-diffusion.cpp/master/LICENSE'));
  add(`Python ${packs.python.version}`, readFileSync(join(app, 'build/look/tools/LICENSE.txt'), 'utf8').trim());
  add('TinyASR and its models (Telegram)', readFileSync(join(core, 'tinyasr/LICENSE'), 'utf8').trim());
  add('Silero VAD', await text('https://raw.githubusercontent.com/snakers4/silero-vad/master/LICENSE'));
  add('Whisper tiny (OpenAI)', await text('https://raw.githubusercontent.com/openai/whisper/main/LICENSE'));
  add(`npm ${packs.npm.version}`, await text('https://raw.githubusercontent.com/npm/cli/latest/LICENSE'));
  add('NVIDIA CUDA runtime', 'From the llama.cpp release. See https://docs.nvidia.com/cuda/eula/');
  add('Microsoft Visual C++ runtime', 'Redistributed under the Microsoft Visual Studio licence terms.');
  const { dependencies } = JSON.parse(readFileSync(join(app, 'package.json'), 'utf8'));
  for (const name of Object.keys(dependencies)) {
    const folder = join(app, 'node_modules', name);
    const { version, license } = JSON.parse(readFileSync(join(folder, 'package.json'), 'utf8'));
    add(`${name} ${version}`, licencesIn(folder).join('\n\n') || license);
  }
  const { stdout } = await run('cargo', ['metadata', '--format-version', '1', '--filter-platform', 'x86_64-pc-windows-msvc'], { cwd: core, env, maxBuffer: 1e8 });
  for (const { name, version, license, manifest_path, source } of JSON.parse(stdout).packages) {
    if (source) add(`${name} ${version}`, licencesIn(dirname(manifest_path)).join('\n\n') || `${license}`);
  }
  writeFileSync(join(out, 'licences.txt'), [...byText].map(([licence, names]) => `${names.join(', ')}\n\n${licence}\n`).join(`\n${'-'.repeat(80)}\n\n`));
}

rmSync(join(app, 'build'), { recursive: true, force: true });
await Promise.all([vite(), vite('-c', 'vite.service.config.ts')]);
cpSync(join(app, 'dist'), join(out, 'page'), { recursive: true });
addRuntime();
/** The "lomodo" command for a terminal. */
async function addCommand() {
  await run('cargo', ['build', '--release', '-p', 'cli', '-j', '6'], { cwd: core, env, maxBuffer: 1e8 });
  mkdirSync(join(out, 'cli'));
  copyFileSync(join(core, 'target/release/cli.exe'), join(out, 'cli/lomodo.exe'));
  // It needs this file, which a new PC does not have. Windows looks for it beside the program first.
  copyFileSync(join(out, 'runtime/vcruntime140.dll'), join(out, 'cli/vcruntime140.dll'));
}
await addPacks();
await addSpeech();
await addPictures();
await Promise.all([addNode(), addLicences(), addEngines(), addCommand()]);
if (process.argv.includes('--parts')) process.exit(0);
execFileSync(process.execPath, [join(app, 'node_modules/@tauri-apps/cli/tauri.js'), 'build'], { cwd: core, env, stdio: 'inherit' });
const bundle = join(core, 'target/release/bundle/nsis');
for (const name of readdirSync(bundle).filter((n) => n.endsWith('.exe'))) {
  const file = join(bundle, name);
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  const sum = hash.digest('hex');
  // GitHub takes files of up to 2 GB in a release.
  if (statSync(file).size > 1.95e9) throw new Error(`${name} is too large for a release: ${(statSync(file).size / 1e9).toFixed(2)} GB.`);
  // Published next to the installer, so anyone can check their copy.
  writeFileSync(`${file}.sha256`, `${sum}  ${name}\n`);
  console.log(`${file}\n${(statSync(file).size / 1e6).toFixed(1)} MB, SHA-256 ${sum}`);
}
