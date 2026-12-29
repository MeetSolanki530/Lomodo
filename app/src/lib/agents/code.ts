/** Python programs that use an agent, each with one package. All of them were run (tests/real/agents_code.mjs). */
export type Kit = 'openai' | 'anthropic' | 'agents' | 'adk' | 'requests';
export const kits: Record<Kit, { name: string; install: string }> = {
  openai: { name: 'OpenAI', install: 'pip install openai' },
  anthropic: { name: 'Anthropic', install: 'pip install anthropic' },
  agents: { name: 'OpenAI Agents SDK', install: 'pip install openai-agents' },
  adk: { name: 'Google ADK', install: 'pip install google-adk anthropic' },
  requests: { name: 'Requests, with steps', install: 'pip install requests' },
};

/** 'address' has no /v1 at the end. */
export function agentCode(kit: Kit, { name, address, key, question }: { name: string; address: string; key: string; question: string }): string {
  const model = `agent/${name}`;
  const text = JSON.stringify(question);
  switch (kit) {
    case 'openai': return `from openai import OpenAI

client = OpenAI(base_url="${address}/v1", api_key="${key}")

answer = client.responses.create(model="${model}", input=${text})
print(answer.output_text)

# Goes on with the same conversation
more = client.responses.create(
    model="${model}",
    input="Say that again in five words.",
    previous_response_id=answer.id,
)
print(more.output_text)`;
    case 'anthropic': return `from anthropic import Anthropic

client = Anthropic(base_url="${address}", api_key="${key}")

with client.messages.stream(
    model="${model}",
    max_tokens=1000,
    messages=[{"role": "user", "content": ${text}}],
) as stream:
    for words in stream.text_stream:
        print(words, end="", flush=True)`;
    case 'agents': return `from agents import Agent, Runner, OpenAIResponsesModel, set_tracing_disabled
from openai import AsyncOpenAI

# Tracing would send your data to OpenAI
set_tracing_disabled(True)
client = AsyncOpenAI(base_url="${address}/v1", api_key="${key}")

helper = Agent(
    name="${name}",
    model=OpenAIResponsesModel(model="${model}", openai_client=client),
)
result = Runner.run_sync(helper, ${text})
print(result.final_output)`;
    case 'adk': return `import asyncio

from anthropic import AsyncAnthropic
from google.adk.agents import LlmAgent
from google.adk.models.anthropic_llm import AnthropicLlm
from google.adk.runners import InMemoryRunner

client = AsyncAnthropic(base_url="${address}", api_key="${key}")

helper = LlmAgent(
    name="${name.replaceAll('-', '_')}",
    model=AnthropicLlm(model="${model}", client=client),
)

async def main():
    events = await InMemoryRunner(agent=helper).run_debug(${text}, quiet=True)
    print(events[-1].content.parts[0].text)

asyncio.run(main())`;
    case 'requests': return `import requests

reply = requests.post(
    "${address}/v1/agents/${name}/runs",
    headers={"Authorization": "Bearer ${key}"},
    json={"input": ${text}},
)
reply.raise_for_status()
run = reply.json()

for step in run["steps"]:
    print(step["type"], step["name"], step["status"])
print(run["output"])`;
  }
}
