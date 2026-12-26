import type { Endpoint } from './backend/types.ts';

export type Language = 'Python' | 'JavaScript' | 'curl';
export const languages: Language[] = ['Python', 'JavaScript', 'curl'];
export const paths: Record<Endpoint, string> = { chat: '/chat/completions', responses: '/responses', models: '/models', speech: '/audio/speech', transcription: '/audio/transcriptions', embeddings: '/embeddings' };
const question = 'Say hello in one short sentence.';

const python: Record<Endpoint, (model: string) => string> = {
  chat: (model) => `reply = client.chat.completions.create(
    model="${model}",
    messages=[{"role": "user", "content": "${question}"}],
)
print(reply.choices[0].message.content)`,
  responses: (model) => `reply = client.responses.create(
    model="${model}",
    input="${question}",
)
print(reply.output_text)`,
  models: () => `for model in client.models.list():
    print(model.id)`,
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
  embeddings: (model) => `result = client.embeddings.create(
    model="${model}",
    input=["How do I reset my password?", "Opening hours"],
)
for item in result.data:
    print(len(item.embedding), item.embedding[:5])`,
};
const javascript: Record<Endpoint, (model: string) => string> = {
  chat: (model) => `const reply = await client.chat.completions.create({
  model: "${model}",
  messages: [{ role: "user", content: "${question}" }],
});
console.log(reply.choices[0].message.content);`,
  responses: (model) => `const reply = await client.responses.create({
  model: "${model}",
  input: "${question}",
});
console.log(reply.output_text);`,
  models: () => `for await (const model of client.models.list()) {
  console.log(model.id);
}`,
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
  embeddings: (model) => `const result = await client.embeddings.create({
  model: "${model}",
  input: ["How do I reset my password?", "Opening hours"],
});
for (const { embedding } of result.data) console.log(embedding.length, embedding.slice(0, 5));`,
};
const nodeImports: Partial<Record<Endpoint, string>> = {
  speech: 'import { writeFile } from "node:fs/promises";\n', transcription: 'import { createReadStream } from "node:fs";\n',
};
const body: Record<'chat' | 'responses' | 'speech' | 'embeddings', string> = {
  chat: `messages = @(@{ role = "user"; content = "${question}" })`,
  responses: `input = "${question}"`,
  speech: 'input = "Hello from my own PC."',
  embeddings: 'input = @("How do I reset my password?", "Opening hours")',
};

/** Code a developer can paste. Python and JavaScript use the official OpenAI packages. */
export function example(language: Language, endpoint: Endpoint, base: string, key: string, model: string): string {
  if (language === 'Python') return `from openai import OpenAI

client = OpenAI(
    base_url="${base}",
    api_key="${key}",
)
${python[endpoint](model)}`;
  if (language === 'JavaScript') return `${nodeImports[endpoint] ?? ''}import OpenAI from "openai";

const client = new OpenAI({
  baseURL: "${base}",
  apiKey: "${key}",
});
${javascript[endpoint](model)}`;
  // PowerShell form: curl.exe, because "curl" is another command in Windows PowerShell.
  if (endpoint === 'models') return `curl.exe ${base}/models -H "Authorization: Bearer ${key}"`;
  if (endpoint === 'transcription') return `curl.exe ${base}/audio/transcriptions \`
  -H "Authorization: Bearer ${key}" \`
  -F "model=${model}" \`
  -F "file=@speech.wav"`;
  return `$body = @{
  model = "${model}"
  ${body[endpoint]}
} | ConvertTo-Json -Depth 4
$body | curl.exe ${base}${paths[endpoint]} \`
  -H "Authorization: Bearer ${key}" \`
  -H "Content-Type: application/json" \`
  --data-binary "@-"${endpoint === 'speech' ? ' -o speech.wav' : ''}`;
}
