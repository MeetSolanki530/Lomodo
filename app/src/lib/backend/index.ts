import { httpChat } from './sse.ts';
import type { Backend, Calls } from './types.ts';

/** Talks to the local service that serves this page. */
export function createBackend(): Backend {
  const call = (name: string) => async (...args: unknown[]) => {
    const response = await fetch(`/app/call/${name}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(args),
    });
    const body = await response.json();
    if (!response.ok) throw new Error(body.error?.message ?? `The app service answered with status ${response.status}.`);
    return body.result;
  };
  const calls = new Proxy({} as Calls, { get: (_, name) => call(String(name)) });
  const own: Pick<Backend, 'onEvent' | 'streamChat' | 'speak' | 'tryApi' | 'transcribe'> = {
    onEvent(listener) {
      const source = new EventSource('/app/events');
      source.onmessage = (message) => listener(JSON.parse(message.data));
      return () => source.close();
    },
    streamChat: httpChat('/app/chat'),
    async speak(input) {
      const response = await fetch('/app/speech', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ input }) });
      if (response.ok) return response.blob();
      const detail = await response.json().catch(() => null);
      throw new Error(detail?.error?.message ?? `The model server answered with status ${response.status}.`);
    },
    async tryApi(request, signal) {
      const response = await fetch('/app/try', { method: 'POST', signal, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(request) });
      if (!response.ok) throw new Error((await response.json().catch(() => null))?.error?.message ?? `The app service answered with status ${response.status}.`);
      return { status: Number(response.headers.get('x-api-status')), type: response.headers.get('content-type') ?? '', body: response.body! };
    },
    async transcribe(sound, signal) {
      const response = await fetch('/app/transcribe', { method: 'POST', signal, headers: { 'Content-Type': 'audio/wav' }, body: sound });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error?.message ?? `The model server answered with status ${response.status}.`);
      return body.text;
    },
  };
  return new Proxy(own as Backend, { get: (target, name) => Reflect.get(target, name) ?? Reflect.get(calls, name) });
}
