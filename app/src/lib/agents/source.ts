import { signatureOf } from './functions.ts';
import type { Agent, CodeTool, HttpTool, Toolbox, ToolUse } from '../backend/agents.ts';

/** The packages in which a whole agent can be written down. */
export type Maker = 'agents' | 'adk';

/** A name that Python accepts. */
const plain = (name: string) => name.replace(/\W+/g, '_').replace(/^(\d)/, '_$1');
const text = (value: string) => JSON.stringify(value);
/** Long instructions stay readable over several lines. */
const long = (value: string) => (!value.includes('\n') ? text(value) : `"""${value.replaceAll('\\', '\\\\').replaceAll('"""', '\\"\\"\\"').replace(/"$/, '\\"')}"""`);
const raw = (path: string) => text(path.replaceAll('\\', '/'));
const indent = (code: string, by = 4) => code.split('\n').map((l) => (l ? ' '.repeat(by) + l : l)).join('\n');

/** A function of the user, in a space of its own so that its names do not meet those of the program. */
function coded(tool: CodeTool): ReturnType<typeof web> & { waits: boolean } {
  const waits = signatureOf('python', tool.code, tool.name)?.waits ?? false;
  const kinds = { string: 'str', number: 'float', boolean: 'bool' };
  const values = [...tool.values].sort((a, b) => Number(b.required) - Number(a.required));
  return {
    head: values.map((v) => `${v.name}: ${kinds[v.type]}${v.required ? '' : ' | None = None'}`).join(', '),
    about: [tool.description, ...values.filter((v) => v.about).map((v) => `${v.name}: ${v.about}`)].join('\n'),
    body: `space = {"__name__": "${tool.name}"}\nexec(${text(tool.code)}, space)\ngiven = {${values.map((v) => `${text(v.name)}: ${v.name}`).join(', ')}}\nresult = ${waits ? 'await ' : ''}space[${text(tool.name)}](**{name: value for name, value in given.items() if value is not None})\nreturn result if isinstance(result, str) else json.dumps(result, ensure_ascii=False, default=str)`,
    ask: `"use ${tool.name}"`, waits,
  };
}

/** The tools of the app in a few lines of Python. 'uses' are the modules they need. */
const own: Record<string, { uses: string[]; head: string; about: string; body: string; ask?: string }> = {
  current_time: { uses: ['from datetime import datetime'], head: '', about: 'Gives the date and time of this computer.', body: 'return datetime.now().strftime("%A, %d %B %Y, %H:%M")' },
  calculate: { uses: ['import re'], head: 'sum: str', about: 'Works out a sum, for example (3 + 4) * 2^3.', body: 'if not re.fullmatch(r"[\\d\\s.+\\-*/^%()]{1,200}", sum):\n    return "Only numbers and + - * / ^ % ( ) are possible."\nreturn str(eval(sum.replace("^", "**")))' },
  list_folder: { uses: [], head: 'path: str = "."', about: 'Lists the files in a folder. Use . for the main folder.', body: 'return "\\n".join(f"{f.name}/" if f.is_dir() else f.name for f in sorted(inside(path).iterdir()))' },
  read_file: { uses: [], head: 'path: str', about: 'Reads a text file.', body: 'return inside(path).read_text(encoding="utf-8")' },
  search_files: { uses: [], head: 'words: str', about: 'Finds words in the names and lines of all text files.', body: `found = []
for file in FOLDER.rglob("*"):
    if not file.is_file():
        continue
    if words.lower() in file.name.lower():
        found.append(str(file.relative_to(FOLDER)))
    for number, line in enumerate(file.read_text(encoding="utf-8", errors="ignore").splitlines(), 1):
        if words.lower() in line.lower():
            found.append(f"{file.relative_to(FOLDER)}:{number}: {line.strip()}")
return "\\n".join(found[:50]) or "Nothing found."` },
  write_file: { uses: [], head: 'path: str, text: str', about: 'Saves a text file. Replaces a file that has the same name.', body: 'inside(path).write_text(text, encoding="utf-8")\nreturn f"Saved {path}."', ask: 'f"write {path}:\\n{text}\\n"' },
  read_web_page: { uses: ['import re', 'import requests'], head: 'url: str', about: 'Opens a web page and gives its text.', body: 'page = requests.get(url, timeout=30).text\npage = re.sub(r"(?s)<(script|style).*?</\\1>|<[^>]+>", " ", page)\nreturn re.sub(r"\\s+", " ", page)[:12000]', ask: 'f"open {url}"' },
  run_command: { uses: ['import subprocess'], head: 'command: str', about: 'Runs a command in Windows PowerShell and gives its output.', body: 'done = subprocess.run(["powershell", "-NoProfile", "-Command", command], capture_output=True, text=True, timeout=60)\nreturn (done.stdout + done.stderr).strip() or "Done, without output."', ask: 'f"run {command}"' },
};
const files = ['list_folder', 'read_file', 'search_files', 'write_file'];

function web(tool: HttpTool): { head: string; about: string; body: string; ask: string } {
  const kinds = { string: 'str', number: 'float', boolean: 'bool' };
  const values = [...tool.values].sort((a, b) => Number(b.required) - Number(a.required));
  const inPath = values.filter((v) => tool.url.includes(`{${v.name}}`));
  const rest = values.filter((v) => !inPath.includes(v));
  const given = `{${rest.map((v) => `${text(v.name)}: ${v.name}`).join(', ')}}`;
  return {
    head: values.map((v) => `${v.name}: ${kinds[v.type]}${v.required ? '' : ' | None = None'}`).join(', '),
    about: [tool.description, ...values.filter((v) => v.about).map((v) => `${v.name}: ${v.about}`)].join('\n'),
    body: `reply = requests.request(\n    ${text(tool.method)},\n    ${inPath.length ? `f${text(tool.url.replace(/\{(\w+)\}/g, (_, n: string) => `{quote(str(${n}))}`))}` : text(tool.url)},\n${rest.length ? `    ${tool.method === 'GET' ? 'params' : 'json'}=${given},\n` : ''}${Object.keys(tool.headers).length ? `    headers={${Object.keys(tool.headers).map((h) => `${text(h)}: "..."`).join(', ')}},  # Put in your own values\n` : ''}    timeout=30,\n)\nreturn reply.text[:12000]`,
    ask: `"use ${tool.name}"`,
  };
}

/**
 * A program that builds the agent anew: with its instructions, its tools and the agents it uses. Only the model runs in Lomodo.
 * 'team' has the agent first, then everything it can reach. 'model' gives the short name of the model of an agent.
 */
export function sourceOf(maker: Maker, team: Agent[], { toolbox, model, address, key, question }: { toolbox: Toolbox | null; model: (agent: Agent) => string; address: string; key: string; question: string }): string {
  const root = team[0]!;
  const sdk = maker === 'agents';
  const name = (agent: Agent) => plain(agent.name);
  const links = (agent: Agent, how: string) => agent.agents.filter((l) => l.how === how && !l.off).flatMap((l) => team.filter((a) => a.id === l.id));
  const tools = (agent: Agent) => agent.tools.filter((t) => !t.off);
  // Only what the agent can reach without the parts that are switched off.
  const used: Agent[] = [];
  const visit = (agent: Agent) => { if (used.includes(agent)) return; used.push(agent); for (const how of ['tool', 'handoff', 'step']) links(agent, how).forEach(visit); };
  visit(root);
  // Whoever is used by another agent must be written before it.
  const order: Agent[] = [];
  const place = (agent: Agent, path: Agent[]) => { if (order.includes(agent) || path.includes(agent)) return; for (const how of ['tool', 'step', ...(sdk ? [] : ['handoff'])]) links(agent, how).forEach((a) => place(a, [...path, agent])); order.push(agent); };
  used.forEach((a) => place(a, []));

  const uses = new Set<string>();
  const parts: string[] = [];
  const functions = new Map<string, string>();
  const notes: string[] = [];
  const servers = new Map<string, { agent: Agent; variable: string; tools: ToolUse[] }>();
  const folder = used.find((a) => a.folder)?.folder ?? '';
  const steps = used.some((a) => a.kind !== 'model');
  const loops = used.some((a) => a.kind === 'loop');
  let asks = false;

  const write = (key_: string, title: string, { head, about, body, ask, waits }: { head: string; about: string; body: string; ask?: string; waits?: boolean }, asking: boolean) => {
    if (functions.has(key_)) return;
    if (asking) asks = true;
    functions.set(key_, `${sdk ? '@function_tool\n' : ''}${waits ? 'async ' : ''}def ${title}(${head}) -> str:\n    """${about.replaceAll('"""', "'''")}"""\n${asking ? `    if not allowed(${ask ?? text(`use ${title}`)}):\n        return "The user did not agree, so nothing was done."\n` : ''}${indent(body)}`);
  };
  const listOf = (agent: Agent): string[] => {
    const all: string[] = [];
    for (const use of tools(agent)) {
      if (use.from === 'own') {
        const mine = own[use.name];
        if (!mine) { notes.push(`${agent.name} also uses ${use.name}, which only Lomodo has.`); continue; }
        mine.uses.forEach((u) => uses.add(u));
        if (files.includes(use.name) && agent.folder !== folder) notes.push(`${agent.name} works in another folder: ${agent.folder}`);
        write(use.name, use.name, mine, use.ask);
        all.push(use.name);
      } else if (use.from === 'skill') { continue;
      } else if (use.from === 'code') {
        const tool = toolbox?.code.find((t) => t.name === use.name);
        if (!tool) continue;
        if (tool.language !== 'python') { notes.push(`${agent.name} also uses ${use.name}, a function in JavaScript, which only Lomodo runs.`); continue; }
        if (tool.packages.length) notes.push(`${use.name} needs these packages too: ${tool.packages.join(' ')}`);
        uses.add('import json');
        write(`code/${use.name}`, use.name, coded(tool), use.ask);
        all.push(use.name);
      } else if (use.from === 'http') {
        const tool = toolbox?.http.find((t) => t.name === use.name);
        if (!tool) continue;
        uses.add('import requests');
        if (/\{\w+\}/.test(tool.url)) uses.add('from urllib.parse import quote');
        write(`http/${use.name}`, use.name, web(tool), use.ask);
        all.push(use.name);
      } else {
        const id = `${agent.id}/${use.from}`;
        const known = servers.get(id);
        if (known) known.tools.push(use);
        else servers.set(id, { agent, variable: `${plain(toolbox?.servers.find((s) => `mcp:${s.id}` === use.from)?.name ?? 'server')}_${name(agent)}`, tools: [use] });
      }
    }
    return all;
  };

  const definitions = order.filter((a) => a.kind === 'model').map((agent) => {
    const mine = listOf(agent);
    const helpers = links(agent, 'tool').filter((a) => a.kind === 'model');
    const next = links(agent, 'handoff').filter((a) => a.kind === 'model');
    for (const other of [...links(agent, 'tool'), ...links(agent, 'handoff')]) if (other.kind !== 'model') notes.push(`${agent.name} also uses ${other.name}, which runs other agents in order. Call it yourself.`);
    const inLoop = used.some((a) => a.kind === 'loop' && links(a, 'step').includes(agent));
    const skills = tools(agent).filter((t) => t.from === 'skill').flatMap((t) => toolbox?.skills?.find((s) => s.name === t.name) ?? []);
    const instructions = [agent.instructions, ...skills.map((s) => `\nSkill ${s.name}. ${s.description}\n${s.text}`), agent.schema ? `Answer only with JSON that follows this schema: ${JSON.stringify(agent.schema)}` : ''].filter(Boolean).join('\n');
    const filled = steps && /\{\w+\??\}/.test(instructions);
    const theirs = [...servers.values()].filter((s) => s.agent === agent);
    if (sdk) {
      const settings = [...(agent.temperature === null ? [] : [`temperature=${agent.temperature}`]), ...(agent.mustUse && (mine.length || helpers.length || next.length) ? ['tool_choice="required"'] : [])];
      const list = [...mine, ...(inLoop ? ['finish_loop'] : []), ...helpers.map((h) => `${name(h)}.as_tool("${name(h)}", ${text(h.description || `The agent ${h.name}.`)})`)];
      return `${name(agent)} = Agent(\n    name=${text(name(agent))},\n${agent.description ? `    handoff_description=${text(agent.description)},\n` : ''}${instructions ? `    instructions=${filled ? `filled(${long(instructions)})` : long(instructions)},\n` : ''}    model=model(${text(model(agent))}),\n${settings.length ? `    model_settings=ModelSettings(${settings.join(', ')}),\n` : ''}${list.length ? `    tools=[${list.join(', ')}],\n` : ''}${theirs.length ? `    mcp_servers=[${theirs.map((s) => s.variable).join(', ')}],\n` : ''})`;
    }
    const list = [...mine, ...(inLoop ? ['finish_loop'] : []), ...helpers.map((h) => `AgentTool(${name(h)})`), ...theirs.map((s) => s.variable)];
    return `${name(agent)} = LlmAgent(\n    name=${text(name(agent))},\n${agent.description ? `    description=${text(agent.description)},\n` : ''}${instructions ? `    instruction=${filled ? `filled(${long(instructions)})` : `lambda context: ${long(instructions)}`},\n` : ''}    model=model(${text(model(agent))}),\n${agent.effort === 'off' ? '' : '    planner=BuiltInPlanner(thinking_config=ThinkingConfig(include_thoughts=True, thinking_budget=1024)),\n'}${list.length ? `    tools=[${list.join(', ')}],\n` : ''}${next.length ? `    sub_agents=[${next.filter((n) => order.indexOf(n) < order.indexOf(agent)).map(name).join(', ')}],\n` : ''})`;
  });
  // After all of them exist, so that they can hand over in a circle.
  const handing = sdk ? order.filter((a) => a.kind === 'model' && links(a, 'handoff').some((o) => o.kind === 'model')).map((a) => `${name(a)}.handoffs = [${links(a, 'handoff').filter((o) => o.kind === 'model').map(name).join(', ')}]`) : [];

  /** Agents in order and in rounds are plain Python in both packages. */
  const ask = (agent: Agent, input: string): string => (agent.kind === 'model' ? `await run(${name(agent)}, ${input}${sdk && agent.maxTurns !== 10 ? `, ${agent.maxTurns}` : ''})` : `await ${name(agent)}(${input})`);
  const chains = order.filter((a) => a.kind !== 'model').map((agent) => {
    const all = links(agent, 'step');
    const step = (a: Agent) => `text = ${ask(a, 'text')}${a.saveAs ? `\nvalues[${text(a.saveAs)}] = text` : ''}`;
    const result = agent.kind === 'loop' ? all.findLast((a) => a.saveAs) : undefined;
    const back = `return ${result ? `values.get(${text(result.saveAs)}, text)` : 'text'}`;
    if (agent.kind === 'sequence') return `async def ${name(agent)}(text):\n${indent([...all.map(step), back].join('\n'))}`;
    return `async def ${name(agent)}(text):\n    values.pop("finished", None)\n    for _ in range(${agent.rounds}):\n${indent(all.map((a) => `${step(a)}\nif values.get("finished"):\n    break`).join('\n'), 8)}\n    ${back}`;
  });

  for (const { variable, tools: list } of servers.values()) {
    const server = toolbox?.servers.find((s) => `mcp:${s.id}` === list[0]!.from);
    const wanted = `[${list.map((t) => text(t.name)).join(', ')}]`;
    if (!server) continue;
    if (list.some((t) => t.ask)) notes.push(`The tools of ${server.name} run here without asking first.`);
    const env = Object.keys(server.env ?? {});
    const start = server.url ? '' : `command=${text(server.command ?? '')}, args=[${(server.args ?? []).map(text).join(', ')}]${env.length ? `, env={${env.map((e) => `${text(e)}: "..."`).join(', ')}}` : ''}`;
    const heads = Object.keys(server.headers ?? {});
    const headers = heads.length ? `, headers={${heads.map((h) => `${text(h)}: "..."`).join(', ')}}` : '';
    if (sdk) {
      uses.add(`from agents.mcp import ${server.url ? 'MCPServerStreamableHttp' : 'MCPServerStdio'}, create_static_tool_filter`);
      const params = server.url ? `{"url": ${text(server.url)}${headers.replace(', headers=', ', "headers": ')}}` : `{"command": ${text(server.command ?? '')}, "args": [${(server.args ?? []).map(text).join(', ')}]${env.length ? `, "env": {${env.map((e) => `${text(e)}: "..."`).join(', ')}}` : ''}}`;
      parts.push(`${variable} = ${server.url ? 'MCPServerStreamableHttp' : 'MCPServerStdio'}(\n    params=${params},\n    tool_filter=create_static_tool_filter(allowed_tool_names=${wanted}),\n    client_session_timeout_seconds=180,\n)`);
    } else {
      uses.add(`from google.adk.tools.mcp_tool import McpToolset, ${server.url ? 'StreamableHTTPConnectionParams' : 'StdioConnectionParams'}`);
      if (!server.url) uses.add('from mcp import StdioServerParameters');
      parts.push(`${variable} = McpToolset(\n    connection_params=${server.url ? `StreamableHTTPConnectionParams(url=${text(server.url)}${headers})` : `StdioConnectionParams(server_params=StdioServerParameters(${start}), timeout=180)`},\n    tool_filter=${wanted},\n)`);
    }
  }

  const needsFolder = [...functions.keys()].some((f) => files.includes(f));
  const needsFill = definitions.some((d) => d.includes('filled('));
  if (needsFolder) uses.add('from pathlib import Path');
  if (needsFill) uses.add('import re');
  uses.add('import asyncio');
  const settings = definitions.some((d) => d.includes('ModelSettings('));
  if (sdk) { uses.add(`from agents import Agent, ${settings ? 'ModelSettings, ' : ''}OpenAIResponsesModel, Runner, ${functions.size || loops ? 'function_tool, ' : ''}set_tracing_disabled`); uses.add('from openai import AsyncOpenAI'); }
  else {
    uses.add('from anthropic import AsyncAnthropic'); uses.add('from google.adk.agents import LlmAgent'); uses.add('from google.adk.models.anthropic_llm import AnthropicLlm'); uses.add('from google.adk.runners import InMemoryRunner');
    if (definitions.some((d) => d.includes('BuiltInPlanner('))) { uses.add('from google.adk.planners import BuiltInPlanner'); uses.add('from google.genai.types import ThinkingConfig'); }
    if (definitions.some((d) => d.includes('AgentTool('))) uses.add('from google.adk.tools.agent_tool import AgentTool');
  }
  const standard = ['asyncio', 're', 'subprocess', 'datetime', 'pathlib', 'urllib.parse'];
  const isStandard = (line: string) => standard.includes(/^(?:import|from) ([\w.]+)/.exec(line)![1]!);
  const sorted = [...uses].sort((a, b) => Number(a.startsWith('from')) - Number(b.startsWith('from')) || a.localeCompare(b));
  const mcp = [...servers.values()].map((s) => s.variable);

  return [
    `${sorted.filter(isStandard).join('\n')}\n\n${sorted.filter((l) => !isStandard(l)).join('\n')}`,
    ...(notes.length ? [[...new Set(notes)].map((n) => `# ${n}`).join('\n')] : []),
    sdk ? `# Tracing would send your data to OpenAI\nset_tracing_disabled(True)\nclient = AsyncOpenAI(base_url="${address}/v1", api_key="${key}")` : `client = AsyncAnthropic(base_url="${address}", api_key="${key}")`,
    `def model(name):\n    return ${sdk ? 'OpenAIResponsesModel(model=name, openai_client=client)' : 'AnthropicLlm(model=name, client=client)'}`,
    ...(needsFolder ? [`FOLDER = Path(${raw(folder || '.')}).resolve()\n\ndef inside(path):\n    """Only files in this folder can be opened."""\n    full = (FOLDER / path).resolve()\n    if not full.is_relative_to(FOLDER):\n        raise ValueError("This is outside of the folder.")\n    return full`] : []),
    ...(asks ? ['def allowed(what):\n    return input(f"May the agent {what}? (y/n) ").strip().lower() == "y"'] : []),
    ...(steps ? ['# Answers that later agents read in their instructions\nvalues = {}'] : []),
    ...(needsFill ? [`def filled(instructions):\n    return lambda ${sdk ? 'context, agent' : 'context'}: re.sub(r"\\{(\\w+)\\??\\}", lambda m: values.get(m[1], ""), instructions)`] : []),
    ...functions.values(),
    ...(loops ? [`${sdk ? '@function_tool\n' : ''}def finish_loop() -> str:\n    """Ends the work, because the result is good enough. Call it only when nothing has to change any more."""\n    values["finished"] = "yes"\n    return "Done."`] : []),
    ...parts, ...definitions, ...(handing.length ? [handing.join('\n')] : []),
    sdk ? `async def run(agent, text, turns=10):\n    result = await Runner.run(agent, text, max_turns=turns)\n    return result.final_output` : `async def run(agent, text):\n    events = await InMemoryRunner(agent=agent).run_debug(text, quiet=True)\n    words = [p.text for e in events if e.content for p in e.content.parts or [] if p.text and not p.thought]\n    return words[-1] if words else ""`,
    ...chains,
    `async def main():\n    question = ${text(question)}\n${steps ? '    values["input"] = question\n' : ''}${mcp.length ? (sdk ? `    async with ${mcp.join(', ')}:\n        print(${ask(root, 'question')})` : `    try:\n        print(${ask(root, 'question')})\n    finally:\n${mcp.map((m) => `        await ${m}.close()`).join('\n')}`) : `    print(${ask(root, 'question')})`}`,
    'asyncio.run(main())',
  ].join('\n\n');
}
