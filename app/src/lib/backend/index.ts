import { httpChat, httpReader, httpVoice } from './sse.ts';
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
  const own: Pick<Backend, 'onEvent' | 'logs' | 'streamChat' | 'speak' | 'speakLive' | 'tryApi' | 'transcribe' | 'openLine' | 'readAloud' | 'readText' | 'pack'> = {
    onEvent(listener) {
      const source = new EventSource('/app/events');
      source.onmessage = (message) => listener(JSON.parse(message.data));
      return () => source.close();
    },
    logs(listener) {
      const source = new EventSource('/app/logs');
      source.onmessage = (message) => listener(JSON.parse(message.data));
      return () => source.close();
    },
    streamChat: httpChat('/app/chat'),
    openLine(onEvent, onLost) {
      const socket = new WebSocket(`${location.origin.replace('http', 'ws')}/app/live`);
      let open = true;
      const lost = () => { if (open) { open = false; onLost(); } };
      socket.onopen = () => onEvent({ type: 'open' });
      socket.onmessage = ({ data }) => { if (open) onEvent(JSON.parse(data)); };
      socket.onclose = lost;
      return {
        send(event) { if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(event)); },
        close() { open = false; socket.close(); },
      };
    },
    async readAloud(text, voice) {
      const response = await fetch('/app/voice', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text, voice }) });
      if (!response.ok) throw new Error((await response.json().catch(() => null))?.error?.message ?? `The app service answered with status ${response.status}.`);
      return response.arrayBuffer();
    },
    speakLive: httpVoice('/app/speech'),
    readText: httpReader('/app/read'),
    async pack(wav) {
      const response = await fetch('/app/pack', { method: 'POST', headers: { 'Content-Type': 'audio/wav' }, body: wav });
      if (!response.ok) throw new Error((await response.json().catch(() => null))?.error?.message ?? `The app service answered with status ${response.status}.`);
      return response.blob();
    },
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
    async transcribe(sound, signal, language = '') {
      const response = await fetch('/app/transcribe', { method: 'POST', signal, headers: { 'Content-Type': 'audio/wav', ...(language ? { 'X-Language': language } : {}) }, body: sound });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error?.message ?? `The model server answered with status ${response.status}.`);
      return body.text;
    },
  };
  return new Proxy(own as Backend, { get: (target, name) => Reflect.get(target, name) ?? Reflect.get(calls, name) });
}
