import { randomUUID } from 'node:crypto';
import { statSync } from 'node:fs';
import { isAbsolute } from 'node:path';
import { functionsIn, signatureOf } from '../../src/lib/agents/functions.ts';
import type { Agent, CodeTool, HttpTool, McpServer } from '../../src/lib/backend/agents.ts';

export const NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const TOOL_NAME = /^[a-zA-Z][a-zA-Z0-9_]{0,63}$/;
const VALUE_NAME = /^[a-zA-Z_][a-zA-Z0-9_]{0,40}$/;
const wrong = (message: string): never => { throw new Error(message); };

export const newAgent = (fields: Partial<Agent> = {}): Agent => ({
  id: randomUUID(), name: '', description: '', kind: 'model', model: '', instructions: '', effort: '', temperature: null, tools: [], agents: [], folder: '', schema: null, saveAs: '',
  mustUse: false, maxTurns: 10, rounds: 3, place: {}, updated: Date.now(), ...fields,
});

/** Every agent that a run of this one can reach, itself first. */
export function team(agent: Agent, all: Agent[]): Agent[] {
  const found = [agent];
  for (const one of found) for (const { id } of one.agents) {
    const next = found.some((a) => a.id === id) ? undefined : all.find((a) => a.id === id);
    if (next) found.push(next);
  }
  return found;
}

/** Refuses an agent that could not run, with the reason. */
export function checkAgent(agent: Agent, others: Agent[]) {
  if (!NAME.test(agent.name) || agent.name.length > 50) wrong('The name needs small letters and digits, with dashes between the words, such as price-finder.');
  if (others.some((a) => a.id !== agent.id && a.name === agent.name)) wrong(`Another agent is already called ${agent.name}.`);
  if (!['model', 'sequence', 'loop'].includes(agent.kind)) wrong('This kind of agent does not exist.');
  if (!Number.isInteger(agent.maxTurns) || agent.maxTurns < 1 || agent.maxTurns > 50) wrong('The number of turns must be from 1 to 50.');
  if (!Number.isInteger(agent.rounds) || agent.rounds < 1 || agent.rounds > 20) wrong('The number of rounds must be from 1 to 20.');
  if (agent.temperature !== null && !(agent.temperature >= 0 && agent.temperature <= 2)) wrong('The temperature must be from 0 to 2.');
  if (agent.saveAs && !VALUE_NAME.test(agent.saveAs)) wrong('The name for the answer can have letters, digits and _, and starts with a letter.');
  if (agent.schema !== null && (typeof agent.schema !== 'object' || Array.isArray(agent.schema) || agent.schema.type !== 'object')) wrong('The JSON schema must describe an object ("type": "object").');
  if (agent.folder && !(isAbsolute(agent.folder) && statSync(agent.folder, { throwIfNoEntry: false })?.isDirectory())) wrong(`There is no folder ${agent.folder}. Write the whole address, such as C:\\Users\\Me\\Notes.`);
  if (agent.tools.some((t) => t.pinned !== undefined && typeof t.pinned !== 'string')) wrong('A fixed answer must be text.');
  for (const { id, how } of agent.agents) {
    if (!others.some((a) => a.id === id) && id !== agent.id) wrong('One of its agents no longer exists.');
    if ((agent.kind === 'model') === (how === 'step')) wrong(how === 'step' ? 'Only an agent that runs others in order can have steps.' : 'An agent that runs others in order cannot hand over or use them as a tool.');
  }
  // Handing over in a circle is normal. A job inside a job inside itself would never end.
  const all = [...others.filter((a) => a.id !== agent.id), agent];
  const inside = (id: string, path: string[]): void => {
    if (path.includes(id)) wrong(`${path.concat(id).map((p) => all.find((a) => a.id === p)?.name).join(' uses ')}, which would never end.`);
    for (const next of all.find((a) => a.id === id)?.agents ?? []) if (next.how !== 'handoff') inside(next.id, [...path, id]);
  };
  inside(agent.id, []);
}

export function checkServer(server: McpServer) {
  if (!server.name.trim()) wrong('The server needs a name.');
  if (server.url ? !/^https?:\/\/\S+$/.test(server.url) : !server.command?.trim()) wrong('Give the command that starts the server, or its address.');
}

type Named = Pick<HttpTool, 'id' | 'name' | 'description'>;
/** What counts for every tool of the user. */
function checkTool(tool: Named, others: Named[]) {
  if (!TOOL_NAME.test(tool.name)) wrong('The name can have letters, digits and _, and starts with a letter.');
  if (others.some((t) => t.id !== tool.id && t.name.toLowerCase() === tool.name.toLowerCase())) wrong(`Another tool is already called ${tool.name}.`);
  if (!tool.description.trim()) wrong('Describe what it does. The model decides by this text when to use it.');
}
export function checkCodeTool(tool: CodeTool, others: Named[]) {
  checkTool(tool, others);
  if (tool.language !== 'python' && tool.language !== 'node') wrong('A function is written in Python or JavaScript.');
  if (!tool.code.trim()) wrong('Write the function, or open a file with it.');
  if (tool.code.length > 200_000) wrong('The code is too long. 200,000 letters are possible.');
  const all = functionsIn(tool.language, tool.code);
  if (!all.includes(tool.name)) wrong(all.length ? `The code has no function ${tool.name}. It has: ${all.slice(0, 8).join(', ')}. Name the tool like the function that is to be called.` : `The code has no function yet. Begin one with: ${tool.language === 'python' ? `def ${tool.name}(…):` : `function ${tool.name}(…) {`}`);
  if (!signatureOf(tool.language, tool.code, tool.name)) wrong(`The brackets of ${tool.name}(…) are not closed.`);
}

export function checkHttpTool(tool: HttpTool, others: Named[]) {
  checkTool(tool, others);
  // A model may fill in values, but never choose where the request goes.
  if (!/^https?:\/\/[^/{}?#\s]+([/?#]\S*)?$/.test(tool.url)) wrong('The address must start with http:// or https://, with values only after the name of the site.');
  for (const { name } of tool.values) if (!VALUE_NAME.test(name)) wrong(`'${name}' is no name for a value. Use letters, digits and _.`);
  const missing = [...tool.url.matchAll(/\{(\w+)\}/g)].find(([, name]) => !tool.values.some((v) => v.name === name));
  if (missing) wrong(`The address uses {${missing[1]}}, which is not in the list of values.`);
}
