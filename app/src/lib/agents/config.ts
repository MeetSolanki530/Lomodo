import type { HttpTool, McpServer } from '../backend/agents.ts';

/** Reads the settings that MCP servers show on their pages: { "mcpServers": { "name": { … } } }, or one part of it. */
export function serversFrom(text: string): Omit<McpServer, 'id'>[] | null {
  let given: unknown;
  // Often copied without the outer brackets.
  try { given = JSON.parse(text); } catch { try { given = JSON.parse(`{${text.trim().replace(/,$/, '')}}`); } catch { return null; } }
  if (!given || typeof given !== 'object') return null;
  const all = given as Record<string, unknown>;
  const map = (all.mcpServers ?? all.servers ?? (all.command || all.url ? { server: all } : all)) as Record<string, { command?: unknown; args?: unknown; env?: unknown; url?: unknown; serverUrl?: unknown; headers?: unknown } | null>;
  if (!map || typeof map !== 'object') return null;
  const texts = (value: unknown) => (value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).map(([k, v]) => [k, String(v)])) : undefined);
  const found = Object.entries(map).flatMap(([name, s]): Omit<McpServer, 'id'>[] => {
    const url = s?.url ?? s?.serverUrl;
    if (typeof url === 'string') return [{ name, url, headers: texts(s!.headers) ?? {} }];
    if (typeof s?.command === 'string') return [{ name, command: s.command, args: Array.isArray(s.args) ? s.args.map(String) : [], env: texts(s.env) ?? {} }];
    return [];
  });
  return found.length ? found : null;
}

/** "npx -y some-server "C:\My notes"" as a program and its parts. */
export function commandFrom(line: string): { command: string; args: string[] } {
  const [command = '', ...args] = [...line.matchAll(/"([^"]*)"|(\S+)/g)].map((m) => m[1] ?? m[2]!);
  return { command, args };
}
export const commandLine = ({ command = '', args = [] }: Pick<McpServer, 'command' | 'args'>) => [command, ...args].map((p) => (/\s/.test(p) || !p ? `"${p}"` : p)).join(' ').trim();

/** Lines such as TOKEN=abc or Authorization: Bearer abc. */
export function pairsFrom(text: string): Record<string, string> {
  return Object.fromEntries(text.split('\n').flatMap((line) => { const m = /^\s*([^\s=:]+)\s*[=:]\s*(.*?)\s*$/.exec(line); return m ? [[m[1]!, m[2]!]] : []; }));
}
export const pairsText = (pairs: Record<string, string> = {}, between = '=') => Object.entries(pairs).map(([k, v]) => `${k}${between}${v}`).join('\n');

const namesIn = (url: string) => [...new Set([...url.matchAll(/\{([a-zA-Z_]\w*)\}/g)].map((m) => m[1]!))];
/** The names in the address of a web request become values. One that was only half typed goes away again. */
export function valuesFor(url: string, known: HttpTool['values'], before = ''): HttpTool['values'] {
  const names = namesIn(url);
  const old = namesIn(before).filter((n) => !names.includes(n));
  return [...known.filter((v) => v.about || !old.includes(v.name)), ...names.filter((n) => !known.some((v) => v.name === n)).map((name) => ({ name, type: 'string' as const, about: '', required: true }))];
}

/** What a tool of the user takes, as a model reads it. */
export const schemaOf = (values: HttpTool['values']) => ({ type: 'object', properties: Object.fromEntries(values.map((v) => [v.name, { type: v.type, description: v.about }])), required: values.filter((v) => v.required).map((v) => v.name) });

export interface Field { name: string; type: string; about: string; required: boolean }
/** What a tool takes, from its JSON schema. */
export const fieldsOf = (schema: Record<string, unknown> = {}): Field[] => Object.entries((schema.properties ?? {}) as Record<string, { type?: unknown; description?: string }>)
  .map(([name, p]) => ({ name, type: String(p?.type ?? ''), about: p?.description ?? '', required: ((schema.required ?? []) as string[]).includes(name) }));
/** What was typed into the fields, as numbers, lists and so on where the tool wants those. */
export const inputFrom = (fields: Field[], given: Record<string, string>) => Object.fromEntries(fields.filter((f) => given[f.name]).map((f) => {
  const said = given[f.name]!;
  if (f.type === 'string') return [f.name, said];
  try { return [f.name, JSON.parse(said) as unknown]; } catch { return [f.name, said]; }
}));
export const typedFrom = (input: unknown): Record<string, string> => Object.fromEntries(Object.entries((input && typeof input === 'object' ? input : {}) as Record<string, unknown>).map(([k, v]) => [k, typeof v === 'string' ? v : JSON.stringify(v)]));
