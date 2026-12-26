// Lists the model types that the engine in bridge/engine/builds.ts can run, from its own source code.
// Run it after changing the engine: node scripts/supported.mjs
import { writeFileSync } from 'node:fs';
import { RELEASE } from '../bridge/engine/builds.ts';

const read = async (path) => {
  const response = await fetch(`https://raw.githubusercontent.com/ggml-org/llama.cpp/${RELEASE}/${path}`);
  if (!response.ok) throw new Error(`${path}: status ${response.status}`);
  return response.text();
};
const names = (source, pattern) => [...source.matchAll(pattern)].map((m) => m[1]).filter((n) => !n.startsWith('('));
const models = names(await read('src/llama-arch.cpp'), /\{\s*LLM_ARCH_\w+,\s*"([^"]+)"/g);
const helpers = names(await read('tools/mtmd/mtmd-impl.h'), /\{\s*PROJECTOR_TYPE_\w+,\s*"([^"]+)"/g);
const decisions = names(await read('common/common.cpp'), /\{\s*COMMON_DECISION_TYPE_\w+,\s*"([^"]+)"/g);
if (models.length < 100 || helpers.length < 50 || decisions.length < 15) throw new Error('The source looks different now. Check the patterns in this script.');
writeFileSync(new URL('../bridge/models/supported.json', import.meta.url), `${JSON.stringify({ release: RELEASE, models, helpers, decisions }, null, 1)}\n`);
console.log(`${RELEASE}: ${models.length} model types, ${helpers.length} kinds of helper files, ${decisions.length} kinds of decision models`);
