import type { Call } from './call.svelte.ts';
import type { VoiceView } from './view.ts';
import { captionOf } from './view.ts';

const CHANNEL = 'lomodo-call';
/** What the small window shows, sent with every piece of the microphone. */
export interface Shown { name: string; seconds: number; state: Call['state']; muted: boolean; said: string; coming: string; you: number[]; model: number[] }
export type Order = 'mute' | 'interrupt' | 'hangUp' | 'show' | 'hello';

/** Tells the small window about the call, and does what is pressed there. */
export function shareCall(call: Call, onshow: () => void): () => void {
  const line = new BroadcastChannel(CHANNEL);
  const tell = () => {
    const { said, coming } = captionOf(call);
    line.postMessage({ name: call.model.name, seconds: call.seconds, state: call.state, muted: call.muted, said, coming, you: [...(call.spectrum('you') ?? [])], model: [...(call.spectrum('model') ?? [])] } satisfies Shown);
  };
  line.onmessage = ({ data }: MessageEvent<{ order?: Order }>) => {
    if (data.order === 'mute') call.mute();
    else if (data.order === 'interrupt') call.interrupt();
    else if (data.order === 'hangUp') call.hangUp();
    else if (data.order === 'show') onshow();
    if (data.order) tell();
  };
  call.onbeat = tell;
  return () => { tell(); call.onbeat = null; line.close(); };
}

/** The call as the small window knows it. */
export class FarCall implements VoiceView {
  #line = new BroadcastChannel(CHANNEL);
  now = $state.raw<Shown | null>(null);
  constructor() {
    this.#line.onmessage = ({ data }) => { if ('state' in data) this.now = data; };
    this.#send('hello');
  }
  #send(order: Order) { this.#line.postMessage({ order }); }
  get state() { return this.now?.state ?? 'connecting'; }
  get muted() { return this.now?.muted ?? false; }
  spectrum(who: 'you' | 'model') { return Float32Array.from(this.now?.[who] ?? []); }
  mute() { this.#send('mute'); }
  interrupt() { this.#send('interrupt'); }
  hangUp() { this.#send('hangUp'); }
  show() { this.#send('show'); }
  close() { this.#line.close(); }
}
