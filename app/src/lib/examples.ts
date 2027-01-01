import { type EndpointId, groups } from './endpoints.ts';

export type Language = 'Python' | 'JavaScript' | 'curl';
export const languages: Language[] = ['Python', 'JavaScript', 'curl'];
export type Body = Record<string, unknown>;
/** Live voice is a WebSocket, which needs a whole program. */
export type Shown = Exclude<EndpointId, 'realtime'>;
/** No package knows these calls, so the code sends plain requests. */
const plain: Shown[] = ['voices', 'agents', 'makeAgent', 'runAgent', 'runs', 'run', 'approve', 'characters', 'makeCharacter', 'character', 'removeCharacter'];
const endpoint = (id: Shown) => groups.flatMap((g) => g.endpoints).find((e) => e.id === id)!;
const isAnthropic = (id: EndpointId) => id === 'messages' || id === 'countTokens';

/** Python refuses fields that a package does not know. They travel in extra_body. Read from openai 3.76, anthropic 2.25 and typesafe-sdk 0.7. */
const common = 'model stream temperature tools tool_choice metadata service_tier';
const named: Partial<Record<Shown, string>> = {
  chat: `${common} messages audio frequency_penalty logit_bias logprobs max_completion_tokens max_tokens modalities n parallel_tool_calls prediction presence_penalty reasoning_effort response_format seed stop store stream_options top_logprobs top_p user verbosity`,
  responses: `${common} input instructions previous_response_id reasoning store max_output_tokens parallel_tool_calls text include conversation background truncation top_p top_logprobs stream_options user prompt max_tool_calls`,
  messages: `${common} messages max_tokens system thinking output_config stop_sequences container cache_control`,
  countTokens: 'model messages system tools tool_choice thinking output_config cache_control',
  embeddings: 'model input dimensions encoding_format user', decide: 'model state questions',
  speech: 'model voice input response_format instructions speed stream_format',
  image: 'prompt background model moderation n output_compression output_format partial_images quality response_format size stream style user',
  editImage: 'prompt background input_fidelity mask model n output_compression output_format partial_images quality response_format size stream user',
  transcription: 'model response_format timestamp_granularities language prompt stream temperature include', upload: 'purpose',
};

/** The recording of the test is too long to show, so the code reads one from a file. */
const SAMPLE = 'SAMPLE';
const PICTURE = 'PICTURE';
const files = { [SAMPLE]: { name: 'sound', file: 'speech.wav' }, [PICTURE]: { name: 'picture', file: 'picture.jpg' } } as const;
/** The files that the code has to open. */
const opens = (body: Body) => (Object.keys(files) as (keyof typeof files)[]).filter((word) => new RegExp(`[",]${word}"`).test(JSON.stringify(body)));
/** Values as they are written in each language, in the order of the request. Short ones stay on one line. */
function write(value: unknown, language: 'Python' | 'JavaScript', indent = 0): string {
  const python = language === 'Python';
  if (value === null) return python ? 'None' : 'null';
  if (typeof value === 'boolean') return python ? (value ? 'True' : 'False') : String(value);
  const word = typeof value === 'string' && (value === SAMPLE || value === PICTURE || /^data:[^,]*,(SAMPLE|PICTURE)$/.test(value)) ? (value.endsWith(SAMPLE) ? SAMPLE : PICTURE) : null;
  if (word) {
    const before = (value as string).slice(0, -word.length);
    const { name } = files[word];
    return before ? (python ? `f"${before}{${name}}"` : `\`${before}\${${name}}\``) : name;
  }
  if (typeof value !== 'object') return JSON.stringify(value);
  const list = Array.isArray(value);
  const [open, close] = list ? '[]' : '{}';
  const inner = (at: number) => (list ? value.map((v) => write(v, language, at)) : Object.entries(value).map(([k, v]) => `${python || !/^[A-Za-z_$][\w$]*$/.test(k) ? JSON.stringify(k) : k}: ${write(v, language, at)}`));
  const short = inner(indent);
  if (!short.length) return `${open}${close}`;
  const line = `${open}${list || python ? '' : ' '}${short.join(', ')}${list || python ? '' : ' '}${close}`;
  if (line.length + indent <= 76 && !line.includes('\n')) return line;
  const pad = ' '.repeat(indent + (python ? 4 : 2));
  return `${open}\n${inner(pad.length).map((v) => `${pad}${v},\n`).join('')}${' '.repeat(indent)}${close}`;
}

/** The arguments of a call. 'file' is the recording that goes with it. */
function pass(id: Shown, language: 'Python' | 'JavaScript', body: Body, file = false): string {
  const python = language === 'Python';
  const fields = Object.entries(body).map(([name, value]) => (name.endsWith('[]') ? [name.slice(0, -2), [value].flat()] : [name, value]) as [string, unknown]);
  if (!python) {
    const lines = fields.map(([name, value]) => `  ${/^[A-Za-z_$][\w$]*$/.test(name) ? name : JSON.stringify(name)}: ${write(value, language, 2)},\n`);
    return `({\n${file ? '  file: createReadStream("speech.wav"),\n' : ''}${lines.join('')}})`;
  }
  const knows = (name: string) => named[id]!.split(' ').includes(name);
  const extra = Object.fromEntries(fields.filter(([name]) => !knows(name)));
  const all = [...fields.filter(([name]) => knows(name)), ...(Object.keys(extra).length ? [['extra_body', extra] as [string, unknown]] : [])];
  return `(\n${file ? '    file=open("speech.wav", "rb"),\n' : ''}${all.map(([name, value]) => `    ${name}=${write(value, language, 4)},\n`).join('')})`;
}

type Code = { python: string; javascript: string };
/** The method of the package, and how its answer is read. What is read depends on the request. */
function call(id: Shown, name: string, body: Body): Code {
  const make = (python: string, javascript: string, file = false): Code => ({ python: `${python}${pass(id, 'Python', body, file)}`, javascript: `await ${javascript}${pass(id, 'JavaScript', body, file)}` });
  const stream = body.stream === true;
  const tools = Array.isArray(body.tools) && body.tools.length > 0;
  const both = ({ python, javascript }: Code, variable: string, py: string, js: string): Code => ({ python: `${variable} = ${python}\n${py}`, javascript: `const ${variable} = ${javascript};\n${js}` });
  switch (id) {
    case 'voices': case 'agents': case 'makeAgent': case 'runAgent': case 'runs': case 'run': case 'approve': case 'characters': case 'makeCharacter': case 'character': case 'removeCharacter': return { python: '', javascript: '' };
    case 'chat': return both(make('client.chat.completions.create', 'client.chat.completions.create'), 'reply',
      stream ? `for part in reply:\n    for choice in part.choices:\n        print(${tools ? 'choice.delta.tool_calls or ' : ''}choice.delta.content or "", end="", flush=True)` : tools ? 'message = reply.choices[0].message\nprint(message.tool_calls or message.content)' : 'print(reply.choices[0].message.content)',
      stream ? `for await (const part of reply) {\n  for (const { delta } of part.choices) process.stdout.write(${tools ? 'delta.tool_calls ? JSON.stringify(delta.tool_calls) : ' : ''}delta.content ?? "");\n}` : tools ? 'const { message } = reply.choices[0];\nconsole.log(message.tool_calls ?? message.content);' : 'console.log(reply.choices[0].message.content);');
    case 'responses': return both(make('client.responses.create', 'client.responses.create'), 'reply',
      stream ? `for event in reply:\n    if event.type == "response.output_text.delta":\n        print(event.delta, end="", flush=True)${tools ? '\n    elif event.type == "response.output_item.done" and event.item.type == "function_call":\n        print(event.item.name, event.item.arguments)' : ''}` : tools ? 'for item in reply.output:\n    if item.type == "function_call":\n        print(item.name, item.arguments)\nprint(reply.id, reply.output_text)' : 'print(reply.id, reply.output_text)',
      stream ? `for await (const event of reply) {\n  if (event.type === "response.output_text.delta") process.stdout.write(event.delta);${tools ? '\n  if (event.type === "response.output_item.done" && event.item.type === "function_call") console.log(event.item.name, event.item.arguments);' : ''}\n}` : tools ? 'for (const item of reply.output) {\n  if (item.type === "function_call") console.log(item.name, item.arguments);\n}\nconsole.log(reply.id, reply.output_text);' : 'console.log(reply.id, reply.output_text);');
    case 'messages': return both(make('client.messages.create', 'client.messages.create'), 'reply',
      stream ? `for event in reply:\n    if event.type == "content_block_delta" and event.delta.type == "text_delta":\n        print(event.delta.text, end="", flush=True)${tools ? '\n    elif event.type == "content_block_delta" and event.delta.type == "input_json_delta":\n        print(event.delta.partial_json, end="", flush=True)' : ''}` : `for block in reply.content:\n    if block.type == "text":\n        print(block.text)${tools ? '\n    elif block.type == "tool_use":\n        print(block.name, block.input)' : ''}`,
      stream ? `for await (const event of reply) {\n  if (event.type !== "content_block_delta") continue;\n  if (event.delta.type === "text_delta") process.stdout.write(event.delta.text);${tools ? '\n  if (event.delta.type === "input_json_delta") process.stdout.write(event.delta.partial_json);' : ''}\n}` : `for (const block of reply.content) {\n  if (block.type === "text") console.log(block.text);${tools ? '\n  if (block.type === "tool_use") console.log(block.name, block.input);' : ''}\n}`);
    case 'countTokens': return both(make('client.messages.count_tokens', 'client.messages.countTokens'), 'count', 'print(count.input_tokens)', 'console.log(count.input_tokens);');
    case 'embeddings': return both(make('client.embeddings.create', 'client.embeddings.create'), 'result', 'for item in result.data:\n    print(len(item.embedding), item.embedding[:5])', 'for (const { embedding } of result.data) console.log(embedding.length, embedding.slice(0, 5));');
    case 'decide': return both(make('client.system_one', 'client.systemOne'), 'reply', 'for name, answer in reply.answers.items():\n    print(name, answer)', 'console.log(reply.answers);');
    case 'speech': {
      const file = `speech.${body.response_format ?? 'mp3'}`;
      return both(make('client.audio.speech.create', 'client.audio.speech.create'), 'speech', `speech.write_to_file("${file}")`, `await writeFile("${file}", Buffer.from(await speech.arrayBuffer()));`);
    }
    case 'transcription': {
      const plain = ['text', 'srt', 'vtt'].includes(String(body.response_format));
      const words = [body['timestamp_granularities[]'], body.timestamp_granularities].flat().includes('word');
      return both(make('client.audio.transcriptions.create', 'client.audio.transcriptions.create', true), 'text',
        stream ? 'for event in text:\n    if event.type == "transcript.text.delta":\n        print(event.delta, end="", flush=True)' : plain ? 'print(text)' : words ? 'for word in text.words:\n    print(word.start, word.end, word.word)' : 'print(text.text)',
        stream ? 'for await (const event of text) {\n  if (event.type === "transcript.text.delta") process.stdout.write(event.delta);\n}' : plain ? 'console.log(text);' : words ? 'for (const { start, end, word } of text.words) console.log(start, end, word);' : 'console.log(text.text);');
    }
    case 'image': case 'editImage': {
      const type = String(body.output_format ?? 'png');
      const edits = id === 'editImage';
      const made = make(`client.images.${edits ? 'edit' : 'generate'}`, `client.images.${edits ? 'edit' : 'generate'}`);
      if (edits) { made.python = made.python.replace('(\n', '(\n    image=open("picture.png", "rb"),\n'); made.javascript = made.javascript.replace('({\n', '({\n  image: await toFile(createReadStream("picture.png"), null, { type: "image/png" }),\n'); }
      const done = `${edits ? 'image_edit' : 'image_generation'}.completed`;
      return both(made, 'result',
        stream ? `for event in result:\n    if event.type == "${done}":\n        with open("image.${type}", "wb") as file:\n            file.write(base64.b64decode(event.b64_json))` : `for number, image in enumerate(result.data):\n    with open(f"image-{number}.${type}", "wb") as file:\n        file.write(base64.b64decode(image.b64_json))`,
        stream ? `for await (const event of result) {\n  if (event.type === "${done}") await writeFile("image.${type}", Buffer.from(event.b64_json, "base64"));\n}` : `for (const [number, { b64_json }] of result.data.entries()) await writeFile(\`image-\${number}.${type}\`, Buffer.from(b64_json, "base64"));`);
    }
    case 'upload': return both(make('client.files.create', 'client.files.create', true), 'uploaded', 'print(uploaded.id)', 'console.log(uploaded.id);');
    case 'response': return { python: `reply = client.responses.retrieve("${name}")\nprint(reply.output_text)`, javascript: `const reply = await client.responses.retrieve("${name}");\nconsole.log(reply.output);` };
    case 'removeResponse': return { python: `client.responses.delete("${name}")`, javascript: `await client.responses.delete("${name}");` };
    case 'files': return { python: 'for file in client.files.list():\n    print(file.id, file.filename)', javascript: 'for await (const file of client.files.list()) {\n  console.log(file.id, file.filename);\n}' };
    case 'file': return { python: `print(client.files.retrieve("${name}"))`, javascript: `console.log(await client.files.retrieve("${name}"));` };
    case 'removeFile': return { python: `client.files.delete("${name}")`, javascript: `await client.files.delete("${name}");` };
    case 'skills': return { python: 'for skill in client.skills.list():\n    print(skill.id, skill.description)', javascript: 'for await (const skill of client.skills.list()) {\n  console.log(skill.id, skill.description);\n}' };
    case 'makeSkill': return { python: 'with open("my-skill.zip", "rb") as file:\n    skill = client.skills.create(files=[file])\nprint(skill.id)', javascript: 'const skill = await client.skills.create({ files: [createReadStream("my-skill.zip")] });\nconsole.log(skill.id);' };
    case 'skill': return { python: `print(client.skills.retrieve("${name}"))`, javascript: `console.log(await client.skills.retrieve("${name}"));` };
    case 'removeSkill': return { python: `client.skills.delete("${name}")`, javascript: `await client.skills.delete("${name}");` };
    case 'models': return { python: 'for model in client.models.list():\n    print(model.id)', javascript: 'for await (const model of client.models.list()) {\n  console.log(model.id);\n}' };
    case 'model': return { python: `print(client.models.retrieve("${name}"))`, javascript: `console.log(await client.models.retrieve("${name}"));` };
  }
}

function request(language: 'Python' | 'JavaScript', id: Shown, address: string, key: string, name: string, body: Body): string {
  const { method, path, body: sends } = endpoint(id);
  const url = `${address}/v1${path.replace(':id', name)}`;
  const stream = body.stream === true;
  const read = { agents: ['["data"]', '.data'], characters: ['["data"]', '.data'], runs: ['["data"]', '.data'], runAgent: ['["output"]', '.output'] }[id as string] ?? ['', ''];
  if (language === 'Python') return `import requests

reply = requests.${method.toLowerCase()}(
    "${url}",
    headers={"Authorization": "Bearer ${key}"},
${sends ? `    json=${write(body, 'Python', 4)},\n` : ''}${stream ? '    stream=True,\n' : ''})
${stream ? 'for line in reply.iter_lines(decode_unicode=True):\n    if line.startswith("data: "):\n        print(line[6:])' : `if not reply.ok:\n    raise SystemExit(reply.text)\nprint(reply.json()${read[0]})`}`;
  return `const reply = await fetch("${url}", {
${method === 'GET' ? '' : `  method: "${method}",\n`}  headers: { Authorization: "Bearer ${key}"${sends ? ', "Content-Type": "application/json"' : ''} },
${sends ? `  body: JSON.stringify(${write(body, 'JavaScript', 2)}),\n` : ''}});
${stream ? 'for await (const chunk of reply.body.pipeThrough(new TextDecoderStream())) process.stdout.write(chunk);' : `if (!reply.ok) throw new Error(await reply.text());\nconsole.log((await reply.json())${read[1]});`}`;
}

/** PowerShell form: curl.exe, because "curl" is another command in Windows PowerShell. */
function curl(id: Shown, address: string, key: string, name: string, body: Body): string {
  const { method, path, body: sends } = endpoint(id);
  const url = `${address}/v1${path.replace(':id', name)}`;
  const sign = isAnthropic(id) ? `x-api-key: ${key}` : `Authorization: Bearer ${key}`;
  if (!sends) return `curl.exe ${method === 'GET' ? '' : `-X ${method} `}${url} \`\n  -H "${sign}"`;
  if (id === 'makeSkill') return `curl.exe ${url} \`\n  -H "${sign}" \`\n  -F "files[]=@my-skill.zip"`;
  if (id === 'editImage') return `curl.exe ${url} \`\n  -H "${sign}" \`\n${Object.entries(body).map(([field, value]) => `  -F '${field}=${String(value).replaceAll("'", "''")}' \`\n`).join('')}  -F "image=@picture.png" -o answer.json`;
  if (id === 'transcription' || id === 'upload') {
    const fields = Object.entries(body).flatMap(([field, value]) => [value].flat().map((one) => `  -F '${field}=${String(one).replaceAll("'", "''")}' \`\n`));
    return `curl.exe ${url} \`\n  -H "${sign}" \`\n${fields.join('')}  -F "file=@speech.wav"`;
  }
  // Windows PowerShell sends other letters as question marks, so they are written as numbers.
  const text = JSON.stringify(body, null, 2).replace(/[\u0080-\uffff]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);
  const all = opens(body);
  return `${all.map((w) => `$${files[w].name} = [Convert]::ToBase64String([IO.File]::ReadAllBytes("$PWD\\${files[w].file}"))\n`).join('')}$body = @'
${text}
'@${all.map((w) => `.Replace("${w}", $${files[w].name})`).join('')}
$body | curl.exe ${body.stream === true ? '-N ' : ''}${url} \`
  -H "${sign}" \`
  -H "Content-Type: application/json" \`
  --data-binary "@-"${id === 'speech' ? ` -o speech.${body.response_format ?? 'mp3'}` : id === 'image' ? ' -o answer.json' : ''}`;
}

/**
 * The request as code that a developer can paste. Python and JavaScript use the official packages of OpenAI, Anthropic and TypeSafe.
 * 'address' has no /v1 at the end. 'name' is the id in the address, where the call needs one.
 */
export function example(language: Language, id: Shown, address: string, key: string, name: string, given: Body = {}): string {
  // The picture is sent as a file.
  const body = id === 'editImage' ? Object.fromEntries(Object.entries(given).filter(([field]) => field !== 'image')) : given;
  if (language === 'curl') return curl(id, address, key, name, body);
  if (plain.includes(id)) return request(language, id, address, key, name, body);
  const { maker, python, javascript } = id === 'decide' ? { maker: 'TypeSafeClient', python: 'typesafe_sdk', javascript: '@typesafe-ai/sdk' }
    : isAnthropic(id) ? { maker: 'Anthropic', python: 'anthropic', javascript: '@anthropic-ai/sdk' } : { maker: 'OpenAI', python: 'openai', javascript: 'openai' };
  // The packages of Anthropic and TypeSafe add /v1 themselves.
  const base = maker === 'OpenAI' ? `${address}/v1` : address;
  const all = opens(body);
  const code = call(id, name, body);
  if (language === 'Python') return `${all.length || id === 'image' || id === 'editImage' ? 'import base64\n' : ''}from ${python} import ${maker}

client = ${maker}(
    base_url="${base}",
    api_key="${key}",
)
${all.map((w) => `with open("${files[w].file}", "rb") as file:\n    ${files[w].name} = base64.b64encode(file.read()).decode()\n`).join('')}${code.python}`;
  const uses = [...(all.length ? ['import { readFile } from "node:fs/promises";\n'] : []), ...(['speech', 'image', 'editImage'].includes(id) ? ['import { writeFile } from "node:fs/promises";\n'] : []), ...(id === 'transcription' || id === 'upload' || id === 'makeSkill' || id === 'editImage' ? ['import { createReadStream } from "node:fs";\n'] : [])];
  return `${uses.join('')}import ${id === 'decide' ? `{ ${maker} }` : id === 'editImage' ? `${maker}, { toFile }` : maker} from "${javascript}";

const client = new ${maker}({
  baseURL: "${base}",
  apiKey: "${key}",
});
${all.map((w) => `const ${files[w].name} = await readFile("${files[w].file}", "base64");\n`).join('')}${code.javascript}`;
}

/** Live voice goes both ways over one connection, which curl cannot do. The events are those of the request. */
export function liveExample(language: Language, address: string, key: string, model: string, body: Body): string {
  const url = `${address.replace(/^http/, 'ws')}/v1/realtime?model=${model}`;
  const events = Array.isArray(body.events) ? body.events : [];
  const sound = opens({ events }).length > 0;
  if (language === 'Python') return `${sound ? 'import base64\n' : ''}import json
from websockets.sync.client import connect

${sound ? '# 16 bits, one channel, without the head of a WAV file\nwith open("speech.pcm", "rb") as file:\n    sound = base64.b64encode(file.read()).decode()\n' : ''}events = ${write(events, 'Python')}

with connect("${url}", additional_headers={"Authorization": "Bearer ${key}"}) as socket:
    for event in events:
        socket.send(json.dumps(event))
    for message in socket:
        event = json.loads(message)
        if event["type"].endswith(("text.delta", "transcript.delta")):
            print(event["delta"], end="", flush=True)
        elif event["type"] in ("response.done", "error"):
            print(event.get("error", ""))
            break`;
  if (language === 'JavaScript') return `${sound ? 'import { readFileSync } from "node:fs";\n' : ''}import WebSocket from "ws";

${sound ? '// 16 bits, one channel, without the head of a WAV file\nconst sound = readFileSync("speech.pcm").toString("base64");\n' : ''}const events = ${write(events, 'JavaScript')};

const socket = new WebSocket("${url}", { headers: { Authorization: "Bearer ${key}" } });
socket.on("open", () => events.forEach((event) => socket.send(JSON.stringify(event))));
socket.on("message", (message) => {
  const event = JSON.parse(message);
  if (/(text|transcript)\\.delta$/.test(event.type)) process.stdout.write(event.delta);
  if (event.type === "response.done" || event.type === "error") {
    console.log(event.error ?? "");
    socket.close();
  }
});`;
  return '';
}
