import type { Language } from './examples.ts';

/** The packages that the shown code needs, in the versions that were installed and tried with it on 2026-12-31. By the name in the import. */
const PYTHON: Record<string, string[]> = {
  openai: ['openai==3.77.0'], anthropic: ['anthropic==2.25.0'], typesafe_sdk: ['typesafe-sdk==0.7.6'], requests: ['requests==2.34.2'], websockets: ['websockets==17.4'],
  agents: ['openai-agents==0.30.0'], google: ['google-adk==2.17.1'], mcp: ['mcp'],
};
const NODE: Record<string, string> = { openai: 'openai@7.83.0', '@anthropic-ai/sdk': '@anthropic-ai/sdk@1.25.0', '@typesafe-ai/sdk': '@typesafe-ai/sdk@0.7.0', ws: 'ws@8.23.4' };
/** The oldest Python or Node.js that all of these packages run on. */
export const RUNTIMES = { Python: 'Python 3.11', JavaScript: 'Node.js 22' } as const;

/** The line that installs what a piece of code imports. Empty when it needs nothing but the language itself. */
export function installOf(code: string, language: Exclude<Language, 'curl'>): string {
  if (language === 'JavaScript') {
    const names = [...code.matchAll(/^import .* from "([^"]+)";?$/gm)].map((m) => NODE[m[1]!]).filter(Boolean);
    return names.length ? `npm install ${[...new Set(names)].join(' ')}` : '';
  }
  const names = [...code.matchAll(/^(?:from|import) (\w+)/gm)].flatMap((m) => PYTHON[m[1]!] ?? []);
  // The agent packages bring these along, in the version that fits them.
  const own = [...new Set(names)].filter((name) => name !== 'mcp' && !(name.startsWith('openai==') && names.some((n) => n.startsWith('openai-agents'))));
  return own.length ? `pip install ${own.join(' ')}` : '';
}
