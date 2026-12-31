<script lang="ts">
  import { onMount } from 'svelte';
  import Halves from '../components/Halves.svelte';
  import SoundPlayer from '../components/SoundPlayer.svelte';
  import Suggest from '../components/Suggest.svelte';
  import ToolCode from '../components/ToolCode.svelte';
  import type { App } from '../lib/app.svelte.ts';
  import { languageName } from '../lib/call/languages.ts';
  import { clock } from '../lib/format.ts';
  import { strings } from '../lib/strings.ts';

  /** Reads any text aloud, with a small model of its own beside the one in use, or with a voice of Windows. */
  let { app }: { app: App } = $props();
  const text = strings.speech;
  const aloud = $derived(app.aloud);
  onMount(() => void app.findVoices());
  const nameOf = ({ name, sex }: (typeof aloud.speakers)[number]) => (sex ? `${name}, ${text.sexes[sex]}` : name);
  const groups = $derived((['en-US', 'en-GB'] as const).map((accent) => ({ name: text.accents[accent], voices: aloud.speakers.filter((s) => s.accent === accent) })).filter((g) => g.voices.length));
  const speeds = [0.6, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 2];
  const slow = $derived(app.status?.voice?.state !== 'off' && app.status?.voice?.place === 'cpu');
  const letters = $derived(aloud.text.trim().length);
  const body = $derived({ model: aloud.model?.short ?? 'kokoro', voice: aloud.byWindows ? 'af_heart' : aloud.chosen, input: aloud.text.trim().replace(/\s+/g, ' ').slice(0, 200) || text.example, response_format: 'mp3', ...(aloud.speed !== 1 && aloud.hasSpeed ? { speed: aloud.speed } : {}) });
</script>

<Halves busy={false} onsubmit={() => void aloud.start()}>
  {#snippet input()}
    <div class="set">
      <label class="name wide" for="voice-model">{text.model}</label>
      <span class="pick"><select id="voice-model" aria-describedby="voice-reads" value={aloud.model?.id ?? 'windows'} onchange={(e) => aloud.choose({ from: e.currentTarget.value })}>
        {#each aloud.models as one (one.id)}<option value={one.id}>{one.name}</option>{/each}<option value="windows">{text.windows}</option>
      </select><button type="button" class="plain" onclick={() => app.findModels('voices')}>{strings.tool.others}</button></span>
      <p id="voice-reads" class="muted wide">{aloud.byWindows ? text.winReads : text.reads(aloud.languages.map(languageName))}{#if app.reader && app.reader.id === aloud.model?.id}<span class="held">{app.status?.voice?.place === 'cpu' ? text.heldCpu : text.heldCard}{#if !aloud.busy}<button type="button" class="plain" aria-label={`${strings.memory.unload}: ${app.reader.name}`} onclick={() => app.stopVoice()}>{strings.memory.unload}</button>{/if}</span>{/if}</p>
      <label class={['name', { wide: !aloud.hasSpeed }]} for="voice-of">{text.voice}</label>
      {#if aloud.hasSpeed}<label class="name" for="voice-speed">{text.speed}</label>{/if}
      <select id="voice-of" class={{ wide: !aloud.hasSpeed }} value={aloud.chosen} disabled={!aloud.speakers.length} onchange={(e) => aloud.choose({ voice: e.currentTarget.value })}>
        {#if groups.length}{#each groups as group (group.name)}<optgroup label={group.name}>{#each group.voices as one (one.id)}<option value={one.id}>{nameOf(one)}</option>{/each}</optgroup>{/each}
        {:else}{#each aloud.speakers as one (one.id)}<option value={one.id}>{nameOf(one)}</option>{/each}{/if}
      </select>
      {#if aloud.hasSpeed}<select id="voice-speed" value={aloud.speed} onchange={(e) => aloud.choose({ speed: Number(e.currentTarget.value) })}>
        {#each speeds as one}<option value={one}>{text.times(one)}</option>{/each}
      </select>{/if}
    </div>
    <div class="grow"><label class="name" for="read-this">{text.text}</label><textarea id="read-this" spellcheck="false" placeholder={text.hint} bind:value={aloud.text}></textarea></div>
  {/snippet}
  {#snippet foot()}
    {#if aloud.busy}<button type="button" onclick={() => aloud.stop()}>{text.stop}</button>
    {:else}<button class="primary" disabled={!letters || !aloud.chosen || Boolean(aloud.wrong) || app.talking}>{text.start}</button>
      {#if !aloud.text}<button type="button" class="plain" onclick={() => (aloud.text = text.example)}>{text.fill}</button>{/if}{/if}
    <span class={['note', aloud.wrong ? 'error' : 'muted']} role="status">{app.talking ? text.call : aloud.wrong || (letters ? text.letters(letters) : '')}</span>
  {/snippet}
  {#snippet bar()}<span>{text.result}</span>{#if aloud.sound}<span><button type="button" class="plain" onclick={() => aloud.save('mp3')}>{text.save('MP3')}</button><button type="button" class="plain" onclick={() => aloud.save('wav')}>{text.save('WAV')}</button></span>{/if}{/snippet}
  {#snippet code()}<ToolCode {app} id="speech" {body} />{/snippet}
  {#snippet result()}
    {#if aloud.problem}<p class="error" role="alert">{aloud.problem}</p>{/if}
    {#if aloud.state === 'starting'}<p class="muted">{text.starting}</p>
    {:else if aloud.state === 'reading' || aloud.state === 'playing'}<p class="now">{aloud.state === 'reading' ? text.making(clock(aloud.seconds)) : text.playing}</p>{#if !aloud.byWindows && slow}<p class="muted">{text.onCpu}</p>{/if}
    {:else if aloud.sound}{#if aloud.older}<p class="muted older">{text.before}</p>{/if}<div class="have"><SoundPlayer src={aloud.sound.url} /></div>
    {:else if !aloud.problem}<p class="muted hint">{text.how}</p>{#if app.status && !aloud.models.length}<div class="some"><Suggest {app} ids={['kokoro', 'pocket', 'soprano']} /></div>{/if}{/if}
  {/snippet}
</Halves>

<style>
  .held { margin-left: 6px; }
  .held button { min-height: 24px; margin-left: 4px; padding: 0 6px; border: 0; color: var(--action); }
  .set { display: grid; grid-template-columns: minmax(0, 1fr) 120px; gap: 6px 12px; padding: 0 20px 14px; }
  .wide { grid-column: 1 / -1; }
  .pick { grid-column: 1 / -1; display: flex; align-items: center; gap: 8px; }
  .pick select { flex: 1; min-width: 0; }
  .set p { font-size: 13px; }
  .set .name { padding: 12px 0 0 !important; }
  .set select { width: 100%; }
  .note { font-size: 13px; }
  .now { font-size: 16px; font-variant-numeric: tabular-nums; }
  .now + p { margin-top: 4px; font-size: 13px; }
  .have { max-width: 460px; }
  .older { margin-bottom: 8px; font-size: 13px; }
  .error { margin-bottom: 12px; }
</style>
