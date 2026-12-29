/* Follows the answer of any call of the API while it arrives. */
type Json = Record<string, any>;

/** Sound and pictures inside JSON would fill the screen. */
const short = (text: string) => text.replace(/"([A-Za-z0-9+/_=-]{300,})"/g, (_, data: string) => `"${data.slice(0, 40)}… (${data.length} characters)"`);

export class Answer {
  thinking = '';
  text = '';
  /** Tool calls, as name(arguments). */
  tools: { name: string; input: string }[] = [];
  /** The answer as it was sent. */
  raw = '';
  events = 0;
  /** Milliseconds until the first words. */
  first = 0;
  error = '';
  rate = 24_000;
  #sound: Uint8Array[] = [];
  #pending = '';

  /** 'streamed' has one event in each data line. Otherwise the whole answer is one JSON text or plain text. */
  constructor(readonly streamed: boolean, readonly now: () => number) {}

  add(piece: string) {
    this.#pending += piece;
    if (!this.streamed) return;
    const lines = this.#pending.split('\n');
    this.#pending = lines.pop()!;
    this.raw += lines.map((line) => `${short(line)}\n`).join('');
    for (const line of lines) {
      if (!line.startsWith('data: {')) continue;
      this.events++;
      this.#event(JSON.parse(line.slice(6)));
      if (!this.first && (this.text || this.thinking || this.tools.length || this.#sound.length)) this.first = this.now();
    }
  }

  end() {
    if (this.streamed) return void (this.raw += short(this.#pending));
    try {
      const body = JSON.parse(this.#pending);
      this.raw = short(JSON.stringify(body, null, 2));
      this.#whole(body);
    } catch { this.raw = this.#pending; }
  }

  /** Live voice sends its sound in pieces. */
  get sound(): Float32Array | null {
    if (!this.#sound.length) return null;
    const bytes = new Uint8Array(this.#sound.reduce((n, p) => n + p.length, 0));
    let at = 0;
    for (const piece of this.#sound) { bytes.set(piece, at); at += piece.length; }
    return Float32Array.from(new Int16Array(bytes.buffer, 0, bytes.length >> 1), (v) => v / 32768);
  }

  #tool(name: string, input: string) { this.tools.push({ name, input }); }
  /** A new object each time, or the page would not draw it again. */
  #more(input: string) { const last = this.tools.pop(); if (last) this.tools.push({ ...last, input: last.input + input }); }

  #event(e: Json) {
    if (e.error || e.type === 'error') this.error = (e.error ?? e).message ?? '';
    // The run of an agent
    if (e.type === 'step.delta') { this.thinking += e.thinking ?? ''; this.text += e.text ?? ''; return; }
    // Chat completions
    const delta = e.choices?.[0]?.delta;
    if (delta) {
      this.thinking += delta.reasoning_content ?? '';
      this.text += delta.content ?? '';
      for (const call of delta.tool_calls ?? []) { if (call.function?.name) this.#tool(call.function.name, call.function.arguments ?? ''); else this.#more(call.function?.arguments ?? ''); }
      return;
    }
    const added = typeof e.delta === 'string' ? e.delta : '';
    switch (e.type) {
      // Responses, live voice and speech to text
      case 'response.output_text.delta': case 'response.output_audio_transcript.delta': case 'transcript.text.delta': this.text += added; break;
      case 'response.reasoning_text.delta': case 'response.reasoning_summary_text.delta': this.thinking += added; break;
      case 'response.output_item.added': if (e.item?.type === 'function_call') this.#tool(e.item.name, ''); break;
      case 'response.function_call_arguments.delta': this.#more(added); break;
      case 'response.output_audio.delta': this.#sound.push(Uint8Array.from(atob(added), (c) => c.charCodeAt(0))); break;
      case 'session.created': case 'session.updated': this.rate = e.session?.audio?.output?.format?.rate ?? this.rate; break;
      // Anthropic
      case 'content_block_start': if (e.content_block?.type === 'tool_use') this.#tool(e.content_block.name, ''); break;
      case 'content_block_delta': this.text += e.delta.text ?? ''; this.thinking += e.delta.thinking ?? ''; this.#more(e.delta.partial_json ?? ''); break;
    }
  }

  #whole(body: Json) {
    const message = body.choices?.[0]?.message;
    if (message) {
      this.thinking = message.reasoning_content ?? '';
      this.text = message.content ?? '';
      for (const call of message.tool_calls ?? []) this.#tool(call.function.name, call.function.arguments);
    } else if (body.object === 'run') {
      this.text = body.output ?? body.error?.message ?? '';
      for (const step of body.steps ?? []) if (step.type === 'tool') this.#tool(step.name, JSON.stringify(step.input));
    } else if (Array.isArray(body.output)) {
      for (const item of body.output) {
        if (item.type === 'function_call') this.#tool(item.name, item.arguments);
        else for (const part of item.content ?? []) { if (item.type === 'reasoning') this.thinking += part.text ?? ''; else this.text += part.text ?? ''; }
      }
    } else if (Array.isArray(body.content)) {
      for (const block of body.content) {
        if (block.type === 'tool_use') this.#tool(block.name, JSON.stringify(block.input));
        this.thinking += block.thinking ?? '';
        this.text += block.text ?? '';
      }
    } else if (body.answers) {
      const percent = (n: number) => `${Math.round(n * 100)}%`;
      this.text = Object.entries(body.answers as Json).map(([name, a]) => `${name}: ${a.type === 'noul' ? `yes ${percent(a.noul)}, no ${percent(1 - a.noul)}`
        : Object.entries(a.probabilities as Record<string, number>).map(([key, n]) => `${a.legend?.[key] ?? key} ${percent(n)}`).join(', ')}`).join('\n');
    } else if (typeof body.text === 'string') this.text = body.text;
  }
}
