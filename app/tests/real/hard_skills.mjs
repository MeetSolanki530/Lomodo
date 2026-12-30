// Takes skills that other people published through every door. Needs one step first:
// npx rolldown tests/real/hard_skills.mjs --file <out.mjs> --platform node, then node <out.mjs> <folder with skills>
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { Skills, readHead } from '../../bridge/skills.ts';
import { Store } from '../../bridge/store.ts';
import { readZip, writeZip } from '../../src/lib/zip.ts';
const root = process.argv[2]; const home = mkdtempSync(join(tmpdir(), 'hard-')); mkdirSync(join(home, 'own'));
const store = new Store(join(home, 'a.db'), { folder: home }); const skills = new Skills(join(home, 'own'), join(home, 'none'), store);
const walk = (at) => readdirSync(at, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(at, e.name)) : [join(at, e.name)]));
let bad = 0;
for (const name of readdirSync(root)) {
  const at = join(root, name); if (!statSync(at).isDirectory()) continue;
  const files = walk(at).map((f) => ({ path: `${name}/${relative(at, f).replaceAll('\\', '/')}`, data: readFileSync(f) }));
  const line = { name, files: files.length };
  try {
    const folder = await skills.look(files.map((f) => ({ path: f.path, data: f.data.toString('base64') })));
    const zipped = await skills.look([{ path: `${name}.zip`, data: Buffer.from(writeZip(files)).toString('base64') }]);
    if (JSON.stringify({ ...folder, id: 0 }) !== JSON.stringify({ ...zipped, id: 0 })) throw new Error('folder and ZIP differ');
    skills.add(zipped.id, true);
    const kept = skills.use(folder.name);
    // Nothing got lost: every file has the same bytes after the way through the app and out again.
    const back = await readZip(skills.pack(folder.name), { files: 600, bytes: 1e8 });
    for (const f of files) { const same = back.find((b) => b.path === `${folder.name}/${f.path.slice(name.length + 1)}`); if (!same || !Buffer.from(same.data).equals(f.data)) throw new Error(`${f.path} changed`); }
    const before = readHead(files.find((f) => f.path === `${name}/SKILL.md`).data.toString('utf8'));
    skills.save(folder.name, { name: folder.name, description: kept.description, text: `${kept.text}\n\nOne more line.` });
    const after = skills.use(folder.name);
    if (after.licence !== kept.licence || after.description !== kept.description || !after.text.endsWith('One more line.')) throw new Error('changing it lost something');
    const brief = skills.brief([folder.name], 2000);
    Object.assign(line, { tokens: kept.tokens, programs: folder.files.filter((f) => f.program).length, about: kept.description.length, told: brief.length, head: Object.keys(before.head).join(',') });
  } catch (error) { line.problem = error.message; }
  if (line.problem) bad++;
  console.log(line.problem ? 'BAD ' : 'ok  ', JSON.stringify(line));
}
store.close(); rmSync(home, { recursive: true, force: true }); console.log(bad ? `${bad} with a problem` : 'all good');
