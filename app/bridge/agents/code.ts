import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { CodeFault, CodeTool } from '../../src/lib/backend/agents.ts';
import { signatureOf } from '../../src/lib/agents/functions.ts';
import { misses } from '../../src/lib/tools.ts';
import type { Box, Job } from '../box.ts';

/** Calls the function with the values by their names, and says what it gives back. */
const PYTHON = (name: string) => `import asyncio, inspect, json, os, sys, traceback
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
given = json.loads(sys.stdin.buffer.read() or b"{}")
import function
try:
    result = getattr(function, ${JSON.stringify(name)})(**given)
    if inspect.isawaitable(result):
        async def wait(): return await result
        result = asyncio.run(wait())
except Exception as error:
    lines = [f.lineno for f in traceback.extract_tb(error.__traceback__) if f.filename.endswith("function.py")]
    sys.exit(f"{type(error).__name__}: {error}" + (f" (line {lines[-1]} of the code)" if lines else ""))
if result is not None:
    print(result if isinstance(result, str) else json.dumps(result, ensure_ascii=False, default=str))
`;
const NODE = (names: string[], whole: boolean) => `import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
// For code in the older form, with require and module.exports. The code may also make a 'require' of its own.
globalThis.require = createRequire(import.meta.url);
globalThis.module = { exports: {} };
globalThis.exports = globalThis.module.exports;
const given = JSON.parse(readFileSync(0, 'utf8') || '{}');
const { lomodoFunction: run } = await import('./function.mjs');
const result = await Promise.resolve().then(() => run(${whole ? 'given' : names.map((n) => `given[${JSON.stringify(n)}]`).join(', ')})).catch((error) => {
  const line = /function\\.mjs:(\\d+)/.exec(error?.stack ?? '')?.[1];
  console.error(\`\${error}\${line ? \` (line \${line} of the code)\` : ''}\`);
  process.exit(1);
});
if (result !== undefined && result !== null) console.log(typeof result === 'string' ? result : JSON.stringify(result));
`;

/** Runs a function that the user wrote, in the box (bridge/box.ts). */
export async function runFunction(box: Pick<Box, 'run' | 'install'>, tool: CodeTool, input: Record<string, unknown>, save: Job['save'], signal: AbortSignal): Promise<string> {
  const known = signatureOf(tool.language, tool.code, tool.name);
  if (!known) throw new Error(`There is no function ${tool.name} in the code of this tool.`);
  const missing = known.values.find((v) => v.required && (input[v.name] === undefined || input[v.name] === null));
  if (missing) throw new Error(`The value ${missing.name} is missing.`);
  // Only what the function takes. A model now and then adds something of its own, or writes a number as text.
  const given = Object.fromEntries(known.values.flatMap(({ name }) => {
    const value = input[name];
    if (value === undefined || value === null) return [];
    const type = tool.values.find((v) => v.name === name)?.type;
    if (type === 'number' && typeof value === 'string' && value.trim() && Number.isFinite(Number(value))) return [[name, Number(value)]];
    if (type === 'boolean' && typeof value === 'string' && /^(true|false|yes|no)$/i.test(value.trim())) return [[name, /^(true|yes)$/i.test(value.trim())]];
    // A list or an object comes as text, because a model only knows texts, numbers and yes or no here.
    if (known.lists.includes(name) && typeof value === 'string') {
      try { const read = JSON.parse(value) as unknown; if (read && typeof read === 'object') return [[name, read]]; } catch { /* Not JSON: parts with commas. */ }
      return [[name, value.split(',').map((p) => p.trim()).filter(Boolean).map((p) => (Number.isFinite(Number(p)) ? Number(p) : p))]];
    }
    return [[name, value]];
  }));
  const folder = mkdtempSync(join(tmpdir(), 'lomodo-function-'));
  try {
    mkdirSync(folder, { recursive: true });
    const python = tool.language === 'python';
    writeFileSync(join(folder, python ? 'function.py' : 'function.mjs'), python ? tool.code : `${tool.code}\nexport { ${tool.name} as lomodoFunction };\n`);
    const start = python ? 'call.py' : 'call.mjs';
    writeFileSync(join(folder, start), python ? PYTHON(tool.name) : NODE(known.values.map((v) => v.name), known.whole));
    const go = () => box.run({ skill: folder, path: start, args: [], input: JSON.stringify(given), given: [], save }, signal);
    return await go().catch(async (error: Error) => {
      // All packages may have been deleted in the settings since it was saved.
      const wanted = misses(error.message) ? (tool.packages.length ? tool.packages : python ? ['python'] : []) : [];
      if (!wanted.length) throw error;
      await box.install(tool.language, wanted, signal);
      return go();
    });
  } finally { rmSync(folder, { recursive: true, force: true }); }
}

const LOOK_PYTHON = `import json, os
at = os.path.join(os.path.dirname(os.path.abspath(__file__)), "function.py")
try:
    compile(open(at, encoding="utf-8").read(), "function.py", "exec")
    print("null")
except SyntaxError as error:
    print(json.dumps({"line": error.lineno or 1, "message": error.msg}))
`;
const LOOK_NODE = `import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const { status, stderr } = spawnSync(process.execPath, ['--check', fileURLToPath(new URL('function.mjs', import.meta.url))], { encoding: 'utf8' });
console.log(JSON.stringify(status ? { line: Number(/function\\.mjs:(\\d+)/.exec(stderr)?.[1] ?? 1), message: /^SyntaxError: (.+)$/m.exec(stderr)?.[1] ?? 'This can’t be read.' } : null));
`;
/** Python or Node.js reads the code without running it. Null when it is right, or when there is no Python yet. */
export async function checkCode(box: Pick<Box, 'run'>, language: CodeTool['language'], code: string, signal: AbortSignal): Promise<CodeFault | null> {
  if (!code.trim()) return null;
  const folder = mkdtempSync(join(tmpdir(), 'lomodo-check-'));
  const python = language === 'python';
  try {
    writeFileSync(join(folder, python ? 'function.py' : 'function.mjs'), code);
    writeFileSync(join(folder, python ? 'look.py' : 'look.mjs'), python ? LOOK_PYTHON : LOOK_NODE);
    return JSON.parse(await box.run({ skill: folder, path: python ? 'look.py' : 'look.mjs', args: [], input: '', given: [], save: () => '' }, signal)) as CodeFault | null;
  } catch (error) {
    if (misses((error as Error).message)) return null;
    throw error;
  } finally { rmSync(folder, { recursive: true, force: true }); }
}
