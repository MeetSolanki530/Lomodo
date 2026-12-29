// Runs the Python code that the app shows for an agent: node tests/real/agents_code.mjs <address without /v1> <key> <model name> <python with the packages>
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { agentCode, kits } from '../../src/lib/agents/code.ts';
const [address, key, model, python] = process.argv.slice(2);
const headers = { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' };
const folder = mkdtempSync(join(tmpdir(), 'agents-code-'));
const made = await fetch(`${address}/v1/agents`, { method: 'POST', headers, body: JSON.stringify({ name: 'code-check', model, temperature: 0, instructions: 'Use calculate for every sum. Answer in one short sentence.', tools: [{ name: 'calculate' }] }) });
if (!made.ok) throw new Error(await made.text());
let bad = 0;
try {
  for (const kit of Object.keys(kits)) {
    const file = join(folder, `${kit}_example.py`);
    writeFileSync(file, agentCode(kit, { name: 'code-check', address, key, question: 'A crate holds 48 bottles. How many are in 37 crates?' }));
    const began = Date.now();
    let said, ok = false;
    try { said = execFileSync(python, ['-X', 'utf8', file], { encoding: 'utf8', timeout: 90_000, stdio: ['ignore', 'pipe', 'pipe'] }); ok = /1[,. ]?776/.test(said); } catch (error) { said = String(error.stderr ?? error.message).slice(-600); }
    if (!ok) bad++;
    console.log(ok ? 'ok  ' : 'FAIL', kits[kit].name, `| ${((Date.now() - began) / 1000).toFixed(1)} s |`, said.trim().replace(/\s*\n\s*/g, ' / ').slice(0, ok ? 160 : 600));
  }
} finally {
  await fetch(`${address}/v1/agents/code-check`, { method: 'DELETE', headers });
  rmSync(folder, { recursive: true, force: true });
}
console.log(bad ? `\n${bad} failed` : '\nall right');
process.exitCode = bad ? 1 : 0;
