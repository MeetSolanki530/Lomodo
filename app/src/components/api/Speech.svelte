<script lang="ts">
  import { onDestroy } from 'svelte';
  import { record, speechWav } from '../../lib/audio.ts';
  import type { Body } from '../../lib/examples.ts';
  import type { Once, Request } from '../../lib/playground.svelte.ts';
  import { strings } from '../../lib/strings.ts';
  import CallAnswer from '../CallAnswer.svelte';
  import Choice from '../Choice.svelte';
  import Icon from '../Icon.svelte';
  import SoundPlayer from '../SoundPlayer.svelte';
  import Fold from './Fold.svelte';

  /** Speech to text and text to speech. */
  let { once, request = $bindable() }: { once: Once; request: Request | null } = $props();
  const text = strings.api.play;
  let what = $state<'write' | 'read'>('write');
  let wanted = $state('');
  let format = $state('json');
  let language = $state('');
  let words = $state('');
  let times = $state(false);
  let stream = $state(false);
  let said = $state<string>(text.samples.read);
  let sound = $state<{ name: string; url: string } | null>(null);
  let recording = $state<Awaited<ReturnType<typeof record>> | null>(null);
  let note = $state('');
  let picker = $state<HTMLInputElement>();
  const need = $derived(what === 'write' ? 'hears' : 'speaks');
  const all = $derived(once.models(need));
  const model = $derived(once.pick(need, wanted));
  const whisper = $derived(model?.whisper ?? false);
  const able = $derived(model !== null && ((once.app.usable && model.id === once.app.model?.id) || once.app.settings?.autoLoad === true));
  const kind = $derived(whisper ? format : ['json', 'text'].includes(format) ? format : 'json');
  const body = $derived<Body>(what === 'read' ? { model: model?.short ?? '', input: said, response_format: 'wav' }
    : { model: model?.short ?? '', response_format: times && whisper ? 'verbose_json' : kind, ...(times && whisper ? { 'timestamp_granularities[]': 'word' } : {}), ...(language.trim() ? { language: language.trim() } : {}), ...(words.trim() ? { prompt: words.trim() } : {}), ...(stream ? { stream: true } : {}) });
  $effect(() => { request = { id: what === 'read' ? 'speech' : 'transcription', body }; });
  onDestroy(() => void recording?.stop().catch(() => {}));

  const read = (file: Blob) => new Promise<string>((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(reader.result as string); reader.onerror = () => reject(reader.error); reader.readAsDataURL(file); });
  async function take(file: Blob, name: string) { note = ''; await speechWav(file).then(read).then((url) => { sound = { name, url }; once.close(); }, () => (note = strings.chat.badSound)); }
  async function toggle() {
    if (recording) { const done = recording; recording = null; return void done.stop().then((blob) => take(blob, text.recorded)); }
    note = '';
    try { recording = await record(); } catch { note = strings.chat.noMicrophone; }
  }
  function send() {
    if (!able || once.running) return;
    void once.send(what === 'read' ? '/audio/speech' : '/audio/transcriptions', what === 'read' ? $state.snapshot(body) : { ...$state.snapshot(body), ...(sound ? { file: sound.url } : {}) });
  }
</script>

<div class="settings scroll">
  <Fold title={text.task}><span class="own"><Choice label={text.task} options={['write', 'read']} names={text.tasks} value={what} onpick={(v) => { what = v; once.close(); }} /></span></Fold>
  <Fold title={text.model}>
    <label class="line">{text.name}<select value={model?.short ?? ''} onchange={(e) => (wanted = e.currentTarget.value)}>{#each all as one (one.id)}<option value={one.short}>{one.name}</option>{:else}<option value="">{text.noModels}</option>{/each}</select></label>
    {#if what === 'write'}
      <label class="line">{text.answer}<select bind:value={() => kind, (v) => (format = v)} disabled={times && whisper}>{#each whisper ? ['json', 'text', 'srt', 'vtt'] : ['json', 'text'] as one (one)}<option value={one}>{text.formats[one]}</option>{/each}</select></label>
      {#if whisper}
        <label class="line">{text.language}<input bind:value={language} maxlength="2" placeholder={text.findsOut} title={text.languageHelp} /></label>
        <label class="line">{text.times}<input type="checkbox" role="switch" bind:checked={times} /></label>
      {/if}
      <label class="line">{text.stream}<input type="checkbox" role="switch" bind:checked={stream} /></label>
    {/if}
  </Fold>
  {#if what === 'write' && whisper}<Fold id="words" title={text.words}><textarea aria-labelledby="words" placeholder={text.wordsHint} bind:value={words}></textarea></Fold>{/if}
</div>
<div class="main">
  <div class="scroll result">
    {#if what === 'read'}<textarea class="text" aria-label={text.toRead} bind:value={said}></textarea>
    {:else}
      <!-- svelte-ignore a11y_no_static_element_interactions (the buttons do the same) -->
      <div class="drop" ondragover={(e) => e.preventDefault()} ondrop={(e) => { e.preventDefault(); const file = e.dataTransfer?.files[0]; if (file) void take(file, file.name); }}>
        {#if sound}<strong data-content>{sound.name}</strong><SoundPlayer src={sound.url} /><button class="plain icon" aria-label={strings.chat.removeSound} title={strings.chat.removeSound} onclick={() => { sound = null; once.close(); }}><Icon name="close" /></button>
        {:else}<button onclick={() => picker!.click()}>{text.choose}</button><button class="opener" onclick={toggle}><Icon name={recording ? 'square' : 'microphone'} />{recording ? strings.chat.stopRecording : strings.chat.record}</button><span class="muted">{text.drop}</span>{/if}
      </div>
      <input type="file" hidden accept="audio/*,video/*" bind:this={picker} onchange={() => { const file = picker!.files?.[0]; if (file) void take(file, file.name); picker!.value = ''; }} />
    {/if}
    {#if note}<p class="error" role="status">{note}</p>{/if}
    <div class="send">
      {#if once.running}<button onclick={() => once.close()}>{strings.api.stop}</button>{:else}<button class="primary" disabled={!able || (what === 'read' && !said.trim())} onclick={send}>{strings.api.send}</button>{/if}
      <span class="muted">{!model || !able ? strings.api.needs[need] : what === 'write' && !sound ? strings.api.sample : model.id !== once.app.model?.id || !once.app.usable ? strings.api.loads(model.name) : ''}</span>
    </div>
    <CallAnswer tester={once} />
  </div>
</div>
