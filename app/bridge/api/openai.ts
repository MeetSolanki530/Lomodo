/*
 * Where the engine differs from the documentation of OpenAI, the request and the answer are changed here.
 * Checked with the guides on structured outputs and function calling of 2026-12-26.
 */
type Item = Record<string, unknown>;
type Tool = { type?: string; name?: string; description?: string; format?: { type?: string; syntax?: string; definition?: string }; function?: { name?: string } };

/** A request that cannot be answered, with the reason for the person who wrote it. */
export class Unsupported extends Error {}

const listOf = <T = Item>(value: unknown) => (Array.isArray(value) ? value : []) as T[];
const nameOf = (tool: Tool) => tool.function?.name ?? tool.name;

/** With a JSON schema, some models think although it is turned off. No room for thoughts stops that. */
function quiet(body: Item): Item {
  const off = (body.chat_template_kwargs as Item | null | undefined)?.enable_thinking === false || body.reasoning_effort === 'none';
  return off ? { thinking_budget_tokens: 0, ...body } : body;
}

/** The one tool that must be called. */
export function onlyTool(tools: Tool[], name: unknown): Tool[] {
  const found = tools.filter((tool) => nameOf(tool) === name);
  if (!found.length) throw new Unsupported(`'${name}' in tool_choice is not one of the tools.`);
  return found;
}

/**
 * 'none' is as if no tools were sent. The engine still shows them to the model, which then writes a call into its text.
 * A choice of one tool, or 'allowed_tools', leaves only these for this request.
 * The engine does not know the second, and calls any tool for the first.
 */
function onlyAllowed(body: Item): Item {
  const choice = body.tool_choice as (Tool & { mode?: string; tools?: Tool[]; allowed_tools?: { mode?: string; tools?: Tool[] }; custom?: { name?: string } }) | string | null | undefined;
  if (choice === 'none') {
    const { tools: _, tool_choice: __, parallel_tool_calls: ___, ...rest } = body;
    return rest;
  }
  if (!choice || typeof choice === 'string') return body;
  const given = listOf<Tool>(body.tools);
  if (choice.type === 'function' || choice.type === 'custom') {
    const tools = onlyTool(given, choice.custom?.name ?? nameOf(choice));
    return { ...body, tools, tool_choice: 'required', parallel_tool_calls: false };
  }
  if (choice.type !== 'allowed_tools') return body;
  const { mode = 'auto', tools } = choice.allowed_tools ?? choice;
  const names = listOf<Tool>(tools).map(nameOf);
  const missing = names.find((name) => !given.some((tool) => nameOf(tool) === name));
  if (!names.length || missing) throw new Unsupported(missing ? `'${missing}' in tool_choice is not one of the tools.` : 'allowed_tools needs at least one tool.');
  return { ...body, tools: given.filter((tool) => names.includes(nameOf(tool))), tool_choice: mode };
}

/**
 * When a tool must be called, the engine does not let the model end without one. A model that wants none
 * then writes invisible characters or empty lines until its memory is full. This ends the answer there.
 */
export const ENDLESS = ['\u200b'.repeat(4), '\n'.repeat(8)];
function withEnd(body: Item): Item {
  return body.tool_choice === 'required' ? { ...body, stop: [body.stop ?? []].flat().concat(ENDLESS) } : body;
}

export const chatRequest = (body: Item): Item => withEnd(quiet(onlyAllowed(body)));

const isCustom = (tool: Tool) => tool?.type === 'custom' && typeof tool.name === 'string';
export const customNames = (body: Item): Set<string> => new Set(listOf<Tool>(body.tools).filter(isCustom).map((tool) => tool.name!));

/** A custom tool takes plain text. The engine only knows functions, so the text becomes their one argument. */
function asFunction(tool: Tool): Tool | Item {
  if (!isCustom(tool)) return tool;
  const { syntax, definition } = tool.format ?? {};
  const rule = definition ? `\nThe input must follow this ${syntax ?? ''} grammar:\n${definition}` : '';
  return { type: 'function', name: tool.name, description: `${tool.description ?? ''}${rule}`, parameters: { type: 'object', properties: { input: { type: 'string', description: 'Plain text for the tool' } }, required: ['input'], additionalProperties: false } };
}

/** Items of an earlier turn, in the only form that the engine reads. */
function inputItems(items: Item[]): Item[] {
  return items.flatMap((item): Item[] => {
    if (item?.role === 'assistant' && !item.type) return [{ ...item, type: 'message' }];
    if (item?.type === 'custom_tool_call') return [{ type: 'function_call', call_id: item.call_id, name: item.name, arguments: JSON.stringify({ input: item.input }) }];
    if (item?.type === 'custom_tool_call_output') return [{ ...item, type: 'function_call_output' }];
    // Thoughts without their text, for example of another service, mean nothing to the model.
    if (item?.type === 'reasoning' && !listOf(item.content).length) return [];
    return [item];
  });
}

export function responsesRequest(body: Item): Item {
  const effort = (body.reasoning as { effort?: string } | null | undefined)?.effort;
  // OpenAI's way to turn thinking off. The models here only know on and off.
  const how = effort ? { chat_template_kwargs: body.chat_template_kwargs ?? { enable_thinking: !['none', 'minimal'].includes(effort) } } : {};
  const { tools, ...rest } = onlyAllowed(body);
  return withEnd(quiet({
    ...rest, ...how,
    ...(Array.isArray(body.input) ? { input: inputItems(body.input) } : {}),
    ...(tools === undefined ? {} : { tools: Array.isArray(tools) ? tools.map(asFunction) : tools }),
  }));
}

/** What a custom tool gets. */
function textOf(args: unknown): string {
  try { return String(JSON.parse(String(args)).input ?? ''); } catch { return String(args); }
}

export function customCalls<T extends { output?: unknown }>(response: T, names: Set<string>): T {
  return names.size ? { ...response, output: listOf(response.output).map((item) => customCall(item, names)) } : response;
}
function customCall(item: Item, names: Set<string>): Item {
  if (item.type !== 'function_call' || !names.has(String(item.name))) return item;
  const { arguments: args, ...rest } = item;
  return { ...rest, type: 'custom_tool_call', input: args ? textOf(args) : '' };
}

/** The events of a streamed response. Adds the numbers that OpenAI gives them, and the calls of custom tools. */
export class ResponseEvents {
  #count = 0;
  readonly #custom = new Set<unknown>();
  constructor(readonly names: Set<string>) {}

  next(event: Item): Item[] {
    return this.#change(event).map((e) => ({ ...e, sequence_number: this.#count++ }));
  }

  #change(event: Item): Item[] {
    const error = event.error as { code?: unknown; message?: unknown } | undefined;
    if (!event.type && error) return [{ type: 'error', code: String(error.code ?? 'engine_error'), message: error.message, param: null }];
    if (event.response) return [{ ...event, response: customCalls(event.response as { output?: unknown }, this.names) }];
    const item = event.item as Item | undefined;
    if (item) {
      const changed = customCall(item, this.names);
      if (changed !== item) this.#custom.add(item.id);
      return [{ ...event, item: changed }];
    }
    if (!this.#custom.has(event.item_id)) return [event];
    // The text is inside JSON, so it is only known at the end.
    if (event.type !== 'response.function_call_arguments.done') return [];
    const { arguments: args, type: _, ...rest } = event;
    const input = textOf(args);
    return [{ ...rest, type: 'response.custom_tool_call_input.delta', delta: input }, { ...rest, type: 'response.custom_tool_call_input.done', input }];
  }
}

/**
 * The engine refuses a JSON schema together with tools. OpenAI and Anthropic allow it: the model calls a tool, or answers by the schema.
 * So it is asked with the tools first, and only when it calls none, again for the answer. Returns null when one request is enough.
 */
export function inTwoSteps(path: string, body: Item): { withTools: Item; withSchema: Item } | null {
  const extra = (body.extra_params ?? {}) as Item;
  const choice = extra.tool_choice ?? body.tool_choice;
  if (!listOf(body.tools).length || choice === 'none') return null;
  const wants = (format: unknown) => ['json_schema', 'json_object'].includes(String((format as { type?: string } | null | undefined)?.type));
  if (path === '/v1/messages') {
    if (!wants(extra.response_format)) return null;
    const { response_format: _, ...others } = extra;
    return { withTools: { ...body, extra_params: others }, withSchema: { ...body, extra_params: { ...extra, tool_choice: 'none' } } };
  }
  const { text, response_format: format, ...rest } = body;
  if (!wants(path === '/v1/responses' ? (text as { format?: unknown } | undefined)?.format : format)) return null;
  return { withTools: rest, withSchema: { ...body, tool_choice: 'none' } };
}

/** Whether an answer, or a piece of a stream, holds a tool call. Inside a text the quotes would be escaped. */
export const callsTool = (answer: string) => /"tool_calls"\s*:\s*\[\s*\{|"type"\s*:\s*"(function_call|tool_use)"/.test(answer);
