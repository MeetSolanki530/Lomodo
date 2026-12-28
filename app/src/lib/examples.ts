import { type EndpointId, complaint, groups, question } from './endpoints.ts';

export type Language = 'Python' | 'JavaScript' | 'curl';
export const languages: Language[] = ['Python', 'JavaScript', 'curl'];
/** Live voice is a WebSocket, which needs a whole program. */
type Shown = Exclude<EndpointId, 'realtime'>;
const isAnthropic = (id: EndpointId) => id === 'messages' || id === 'countTokens';

/** The model for calls about a model, or the response id for calls about a response. */
type Make = (name: string) => string;
const python: Record<Shown, Make> = {
  chat: (model) => `reply = client.chat.completions.create(
    model="${model}",
    messages=[{"role": "user", "content": "${question}"}],
)
print(reply.choices[0].message.content)`,
  responses: (model) => `reply = client.responses.create(
    model="${model}",
    input="${question}",
)
print(reply.id, reply.output_text)`,
  response: (id) => `reply = client.responses.retrieve("${id}")
print(reply.output_text)`,
  removeResponse: (id) => `client.responses.delete("${id}")`,
  messages: (model) => `reply = client.messages.create(
    model="${model}",
    max_tokens=1000,
    messages=[{"role": "user", "content": "${question}"}],
)
print(reply.content[0].text)`,
  countTokens: (model) => `count = client.messages.count_tokens(
    model="${model}",
    messages=[{"role": "user", "content": "${question}"}],
)
print(count.input_tokens)`,
  embeddings: (model) => `result = client.embeddings.create(
    model="${model}",
    input=["How do I reset my password?", "Opening hours"],
)
for item in result.data:
    print(len(item.embedding), item.embedding[:5])`,
  decide: (model) => `answer = client.system_one(
    model="${model}",
    state="${complaint}",
    questions={
        "angry": Noul(instructions="Is the customer angry?"),
        "team": Choice(instructions="Who should handle this?", criteria={"billing": None, "shipping": None}),
    },
)
print(answer.nouls["angry"].noul, answer.choices["team"].choice)`,
  speech: (model) => `speech = client.audio.speech.create(
    model="${model}",
    voice="alloy",
    input="Hello from my own PC.",
    response_format="wav",
)
speech.write_to_file("speech.wav")`,
  transcription: (model) => `with open("speech.wav", "rb") as file:
    text = client.audio.transcriptions.create(model="${model}", file=file)
print(text.text)`,
  upload: () => `with open("speech.wav", "rb") as file:
    uploaded = client.files.create(file=file, purpose="user_data")
print(uploaded.id)`,
  files: () => `for file in client.files.list():
    print(file.id, file.filename)`,
  file: (id) => `print(client.files.retrieve("${id}"))`,
  removeFile: (id) => `client.files.delete("${id}")`,
  models: () => `for model in client.models.list():
    print(model.id)`,
  model: (model) => `print(client.models.retrieve("${model}"))`,
};
const javascript: Record<Shown, Make> = {
  chat: (model) => `const reply = await client.chat.completions.create({
  model: "${model}",
  messages: [{ role: "user", content: "${question}" }],
});
console.log(reply.choices[0].message.content);`,
  responses: (model) => `const reply = await client.responses.create({
  model: "${model}",
  input: "${question}",
});
console.log(reply.id, reply.output_text);`,
  response: (id) => `const reply = await client.responses.retrieve("${id}");
console.log(reply.output);`,
  removeResponse: (id) => `await client.responses.delete("${id}");`,
  messages: (model) => `const reply = await client.messages.create({
  model: "${model}",
  max_tokens: 1000,
  messages: [{ role: "user", content: "${question}" }],
});
console.log(reply.content[0].text);`,
  countTokens: (model) => `const count = await client.messages.countTokens({
  model: "${model}",
  messages: [{ role: "user", content: "${question}" }],
});
console.log(count.input_tokens);`,
  embeddings: (model) => `const result = await client.embeddings.create({
  model: "${model}",
  input: ["How do I reset my password?", "Opening hours"],
});
for (const { embedding } of result.data) console.log(embedding.length, embedding.slice(0, 5));`,
  decide: (model) => `const { answers } = await client.systemOne({
  model: "${model}",
  state: "${complaint}",
  questions: {
    angry: noul("Is the customer angry?"),
    team: choice("Who should handle this?", { billing: null, shipping: null }),
  },
});
console.log(answers.angry.noul, answers.team.choice);`,
  speech: (model) => `const speech = await client.audio.speech.create({
  model: "${model}",
  voice: "alloy",
  input: "Hello from my own PC.",
  response_format: "wav",
});
await writeFile("speech.wav", Buffer.from(await speech.arrayBuffer()));`,
  transcription: (model) => `const text = await client.audio.transcriptions.create({
  model: "${model}",
  file: createReadStream("speech.wav"),
});
console.log(text.text);`,
  upload: () => `const uploaded = await client.files.create({
  file: createReadStream("speech.wav"),
  purpose: "user_data",
});
console.log(uploaded.id);`,
  files: () => `for await (const file of client.files.list()) {
  console.log(file.id, file.filename);
}`,
  file: (id) => `console.log(await client.files.retrieve("${id}"));`,
  removeFile: (id) => `await client.files.delete("${id}");`,
  models: () => `for await (const model of client.models.list()) {
  console.log(model.id);
}`,
  model: (model) => `console.log(await client.models.retrieve("${model}"));`,
};
const nodeImports: Partial<Record<Shown, string>> = {
  speech: 'import { writeFile } from "node:fs/promises";\n', transcription: 'import { createReadStream } from "node:fs";\n', upload: 'import { createReadStream } from "node:fs";\n',
};

/**
 * Code a developer can paste. Python and JavaScript use the official packages of OpenAI, Anthropic and TypeSafe.
 * 'address' has no /v1 at the end. 'name' is a model, or a response id where the call needs one.
 */
export function example(language: Language, id: Shown, address: string, key: string, name: string): string {
  const { maker, python: from, javascript: npm } = id === 'decide' ? { maker: 'TypeSafeClient', python: 'typesafe_sdk import Choice, Noul,', javascript: '@typesafe-ai/sdk' }
    : isAnthropic(id) ? { maker: 'Anthropic', python: 'anthropic import', javascript: '@anthropic-ai/sdk' } : { maker: 'OpenAI', python: 'openai import', javascript: 'openai' };
  // The packages of Anthropic and TypeSafe add /v1 themselves.
  const base = maker === 'OpenAI' ? `${address}/v1` : address;
  if (language === 'Python') return `from ${from} ${maker}

client = ${maker}(
    base_url="${base}",
    api_key="${key}",
)
${python[id](name)}`;
  if (language === 'JavaScript') return `${nodeImports[id] ?? ''}import ${id === 'decide' ? `{ choice, noul, ${maker} }` : maker} from "${npm}";

const client = new ${maker}({
  baseURL: "${base}",
  apiKey: "${key}",
});
${javascript[id](name)}`;
  // PowerShell form: curl.exe, because "curl" is another command in Windows PowerShell.
  const { method, path, body } = groups.flatMap((g) => g.endpoints).find((e) => e.id === id)!;
  const url = `${address}/v1${path.replace(':id', name)}`;
  const sign = isAnthropic(id) ? `x-api-key: ${key}` : `Authorization: Bearer ${key}`;
  if (!body) return `curl.exe ${method === 'GET' ? '' : `-X ${method} `}${url} \`
  -H "${sign}"`;
  if (id === 'transcription') return `curl.exe ${url} \`
  -H "${sign}" \`
  -F "model=${name}" \`
  -F "file=@speech.wav"`;
  if (id === 'upload') return `curl.exe ${url} \`
  -H "${sign}" \`
  -F "purpose=user_data" \`
  -F "file=@speech.wav"`;
  return `$body = @'
${JSON.stringify(body(name), null, 2)}
'@
$body | curl.exe ${url} \`
  -H "${sign}" \`
  -H "Content-Type: application/json" \`
  --data-binary "@-"${id === 'speech' ? ' -o speech.wav' : ''}`;
}
