import { type EndpointId, groups } from './endpoints.ts';

export type Language = 'Python' | 'JavaScript' | 'curl';
export const languages: Language[] = ['Python', 'JavaScript', 'curl'];
export type Body = Record<string, unknown>;
/** Live voice is a WebSocket, which needs a whole program. */
type Shown = Exclude<EndpointId, 'realtime'>;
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
  transcription: 'model response_format timestamp_granularities language prompt stream temperature include', upload: 'purpose',
};

/** The recording of the test is too long to show, so the code reads one from a file. */
const SAMPLE = 'SAMPLE';
const hasSample = (body: Body) => JSON.stringify(body).includes(SAMPLE);
/** Values as they are written in each language, in the order of the request. Short ones stay on one line. */
function write(value: unknown, language: 'Python' | 'JavaScript', indent = 0): string {
  const python = language === 'Python';
  if (value === null) return python ? 'None' : 'null';
  if (typeof value === 'boolean') return python ? (value ? 'True' : 'False') : String(value);
  if (typeof value === 'string' && value.endsWith(SAMPLE)) {
    const before = value.slice(0, -SAMPLE.length);
    return before ? (python ? `f"${before}{sound}"` : `\`${before}\${sound}\``) : 'sound';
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
    case 'upload': return both(make('client.files.create', 'client.files.create', true), 'uploaded', 'print(uploaded.id)', 'console.log(uploaded.id);');
    case 'response': return { python: `reply = client.responses.retrieve("${name}")\nprint(reply.output_text)`, javascript: `const reply = await client.responses.retrieve("${name}");\nconsole.log(reply.output);` };
    case 'removeResponse': return { python: `client.responses.delete("${name}")`, javascript: `await client.responses.delete("${name}");` };
    case 'files': return { python: 'for file in client.files.list():\n    print(file.id, file.filename)', javascript: 'for await (const file of client.files.list()) {\n  console.log(file.id, file.filename);\n}' };
    case 'file': return { python: `print(client.files.retrieve("${name}"))`, javascript: `console.log(await client.files.retrieve("${name}"));` };
    case 'removeFile': return { python: `client.files.delete("${name}")`, javascript: `await client.files.delete("${name}");` };
    case 'models': return { python: 'for model in client.models.list():\n    print(model.id)', javascript: 'for await (const model of client.models.list()) {\n  console.log(model.id);\n}' };
    case 'model': return { python: `print(client.models.retrieve("${name}"))`, javascript: `console.log(await client.models.retrieve("${name}"));` };
  }
}

/** PowerShell form: curl.exe, because "curl" is another command in Windows PowerShell. */
function curl(id: Shown, address: string, key: string, name: string, body: Body): string {
  const { method, path, body: sends } = groups.flatMap((g) => g.endpoints).find((e) => e.id === id)!;
  const url = `${address}/v1${path.replace(':id', name)}`;
  const sign = isAnthropic(id) ? `x-api-key: ${key}` : `Authorization: Bearer ${key}`;
  if (!sends) return `curl.exe ${method === 'GET' ? '' : `-X ${method} `}${url} \`\n  -H "${sign}"`;
  if (id === 'transcription' || id === 'upload') {
    const fields = Object.entries(body).flatMap(([field, value]) => [value].flat().map((one) => `  -F '${field}=${String(one).replaceAll("'", "''")}' \`\n`));
    return `curl.exe ${url} \`\n  -H "${sign}" \`\n${fields.join('')}  -F "file=@speech.wav"`;
  }
  // Windows PowerShell sends other letters as question marks, so they are written as numbers.
  const text = JSON.stringify(body, null, 2).replace(/[\u0080-\uffff]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);
  const sound = hasSample(body);
  return `${sound ? '$sound = [Convert]::ToBase64String([IO.File]::ReadAllBytes("$PWD\\speech.wav"))\n' : ''}$body = @'
${text}
'@${sound ? `.Replace("${SAMPLE}", $sound)` : ''}
$body | curl.exe ${body.stream === true ? '-N ' : ''}${url} \`
  -H "${sign}" \`
  -H "Content-Type: application/json" \`
  --data-binary "@-"${id === 'speech' ? ` -o speech.${body.response_format ?? 'mp3'}` : ''}`;
}

/**
 * The request as code that a developer can paste. Python and JavaScript use the official packages of OpenAI, Anthropic and TypeSafe.
 * 'address' has no /v1 at the end. 'name' is the id in the address, where the call needs one.
 */
export function example(language: Language, id: Shown, address: string, key: string, name: string, body: Body = {}): string {
  if (language === 'curl') return curl(id, address, key, name, body);
  const { maker, python, javascript } = id === 'decide' ? { maker: 'TypeSafeClient', python: 'typesafe_sdk', javascript: '@typesafe-ai/sdk' }
    : isAnthropic(id) ? { maker: 'Anthropic', python: 'anthropic', javascript: '@anthropic-ai/sdk' } : { maker: 'OpenAI', python: 'openai', javascript: 'openai' };
  // The packages of Anthropic and TypeSafe add /v1 themselves.
  const base = maker === 'OpenAI' ? `${address}/v1` : address;
  const sound = hasSample(body);
  const code = call(id, name, body);
  if (language === 'Python') return `${sound ? 'import base64\n' : ''}from ${python} import ${maker}

client = ${maker}(
    base_url="${base}",
    api_key="${key}",
)
${sound ? 'with open("speech.wav", "rb") as file:\n    sound = base64.b64encode(file.read()).decode()\n' : ''}${code.python}`;
  const uses = [...(sound ? ['import { readFile } from "node:fs/promises";\n'] : []), ...(id === 'speech' ? ['import { writeFile } from "node:fs/promises";\n'] : []), ...(id === 'transcription' || id === 'upload' ? ['import { createReadStream } from "node:fs";\n'] : [])];
  return `${uses.join('')}import ${id === 'decide' ? `{ ${maker} }` : maker} from "${javascript}";

const client = new ${maker}({
  baseURL: "${base}",
  apiKey: "${key}",
});
${sound ? 'const sound = await readFile("speech.wav", "base64");\n' : ''}${code.javascript}`;
}
