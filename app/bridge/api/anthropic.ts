import type { Item } from './gateway.ts';
import { ENDLESS, Unsupported, onlyTool } from './openai.ts';

/**
 * The engine has its own version of Anthropic's Messages API. This corrects what differs from the documentation
 * (platform.claude.com/docs/en/api/messages/create and /build-with-claude/streaming, read on 2026-12-26).
 */

type Block = Item & { type?: string };

function checkBlocks(blocks: unknown): unknown {
  if (!Array.isArray(blocks)) return blocks;
  return blocks.map((block: Block) => {
    const source = (block?.source ?? {}) as { type?: string; data?: string };
    // The engine leaves these out without a word, and the model then answers as if they were never sent.
    if (block?.type === 'document') {
      if (source.type !== 'text') throw new Unsupported('Only plain text documents can be read. Send the text of a PDF instead.');
      return { type: 'text', text: [block.title, source.data].filter(Boolean).join('\n') };
    }
    if (block?.type === 'image' && !['base64', 'url'].includes(source.type ?? '')) throw new Unsupported("An image needs a source of the type 'base64' or 'url'.");
    if (block?.type !== 'tool_result') return block;
    const content = checkBlocks(block.content);
    if (!block.is_error) return { ...block, content };
    return { ...block, content: [{ type: 'text', text: 'Error: ' }, ...(Array.isArray(content) ? content : [{ type: 'text', text: String(content ?? '') }])] };
  });
}

/** The request in the form that the engine follows. */
export function toEngine(body: Item): Item {
  if (!Array.isArray(body.messages) || !body.messages.length) throw new Unsupported("'messages' must be a list with at least one message.");
  const thinking = (body.thinking as { type?: string } | null | undefined)?.type;
  const choice = body.tool_choice as { type?: string; name?: string; disable_parallel_tool_use?: boolean } | null | undefined;
  const format = (body.output_config as { format?: { type?: string; schema?: unknown } | null } | null | undefined)?.format;
  const extra: Item = {};
  // Local models think unless told otherwise. Apps that did not ask for it expect the text first.
  const how = (body.chat_template_kwargs ?? { enable_thinking: thinking === 'enabled' || thinking === 'adaptive' }) as Item;
  if (how.enable_thinking === false) extra.thinking_budget_tokens = 0;
  // The engine would call any tool.
  const one = choice?.type === 'tool' ? { tools: onlyTool(Array.isArray(body.tools) ? body.tools : [], choice.name), tool_choice: { type: 'any' } } : choice?.type === 'none' ? { tools: undefined, tool_choice: undefined } : {};
  if (choice?.disable_parallel_tool_use || choice?.type === 'tool') extra.parallel_tool_calls = false;
  if (choice?.type === 'any' || choice?.type === 'tool') extra.stop = [...(Array.isArray(body.stop_sequences) ? body.stop_sequences : []), ...ENDLESS];
  if (format?.type === 'json_schema') extra.response_format = { type: 'json_schema', json_schema: { name: 'answer', schema: format.schema } };
  return {
    ...body, ...one,
    messages: body.messages.map((m: Item) => ({ ...m, content: checkBlocks(m?.content) })),
    chat_template_kwargs: how,
    ...(Object.keys(extra).length ? { extra_params: { ...(body.extra_params as Item | undefined), ...extra } } : {}),
  };
}

/** The beginning of the answer, when the app wrote it itself. */
function startOf(body: Item): string {
  const last = (body.messages as Item[]).at(-1);
  if (last?.role !== 'assistant') return '';
  if (typeof last.content === 'string') return last.content;
  return Array.isArray(last.content) ? last.content.filter((b: Block) => b?.type === 'text').map((b: Block) => b.text).join('') : '';
}

/** The engine does not name a stop sequence as the reason. Our own ones are no news for the app. */
function reason(sequence: unknown): Item {
  if (ENDLESS.includes(String(sequence))) return { stop_reason: 'end_turn', stop_sequence: null };
  return sequence ? { stop_reason: 'stop_sequence' } : {};
}

const newId = (id: unknown) => String(id).replace(/^chatcmpl-/, 'msg_');

/** A whole answer. */
export function fromEngine(message: Item, body: Item): Item {
  const start = startOf(body);
  let first = true;
  const content = ((message.content ?? []) as Block[]).map((block) => {
    if (block.type !== 'text' || !first) return block;
    first = false;
    const text = String(block.text);
    // An answer goes on after the given beginning, and does not repeat it.
    return start && text.startsWith(start) ? { ...block, text: text.slice(start.length) } : block;
  });
  return { ...message, id: newId(message.id), content, ...reason(message.stop_sequence) };
}

/**
 * The events of a streamed answer. The engine starts a block before it ends the one before,
 * and sends the signature of the thinking at the very end.
 */
export class EventOrder {
  #open: { index: number; type: unknown } | null = null;

  next(event: Item): Item[] {
    if (event.error && event.type !== 'error') {
      return [{ type: 'error', error: { type: 'api_error', message: String((event.error as Item).message ?? 'The engine stopped.') } }];
    }
    if (event.type === 'message_start') {
      const message = event.message as Item;
      return [{ ...event, message: { ...message, id: newId(message.id) } }];
    }
    if (event.type === 'content_block_start') {
      const block = event.content_block as Block;
      const before = this.#end();
      this.#open = { index: Number(event.index), type: block.type };
      const filled = block.type === 'tool_use' ? { ...block, input: block.input ?? {} } : block.type === 'thinking' ? { ...block, signature: '' } : block;
      return [...before, { ...event, content_block: filled }];
    }
    if (event.type === 'content_block_delta') {
      const isSignature = (event.delta as Item).type === 'signature_delta';
      return isSignature || this.#open?.index !== event.index ? [] : [event];
    }
    if (event.type === 'content_block_stop') return this.#open?.index === event.index ? this.#end() : [];
    if (event.type !== 'message_delta') return [event];
    const delta = event.delta as Item;
    return [...this.#end(), { ...event, delta: { ...delta, ...reason(delta.stop_sequence) } }];
  }

  #end(): Item[] {
    const open = this.#open;
    this.#open = null;
    if (!open) return [];
    const { index, type } = open;
    // Local models sign nothing, but the event belongs to the end of thinking.
    return [...(type === 'thinking' ? [{ type: 'content_block_delta', index, delta: { type: 'signature_delta', signature: '' } }] : []), { type: 'content_block_stop', index }];
  }
}
