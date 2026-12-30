<script lang="ts">
  import { looks, tints } from '../lib/accent.ts';
  import { languageName } from '../lib/call/languages.ts';
  import { type Snippet, onMount } from 'svelte';
  import Choice from '../components/Choice.svelte';
  import Progress from '../components/Progress.svelte';
  import Colours from '../components/Colours.svelte';
  import type { App } from '../lib/app.svelte.ts';
  import type { Settings } from '../lib/backend/types.ts';
  import { gigabytes, thousands } from '../lib/format.ts';
  import { releases, version } from '../lib/releases.ts';
  import { strings } from '../lib/strings.ts';

  let { app }: { app: App } = $props();
  const text = strings.settings;
  /** Something was rated, so there is something to save. */
  let rated = $state(false);
  let saved = $state('');
  onMount(() => void app.attempt(async () => { rated = (await app.backend.ratings()).length > 0; }));
  const s = $derived(app.settings);
  const speak = strings.dictation;
  const writers = $derived(app.models.filter((m) => m.transcribes));
  /** The same choice as in bridge/dictation.ts. */
  const usual = $derived((['base', 'small', 'tiny'].map((size) => writers.find((m) => m.short.startsWith(`whisper-${size}`))).find(Boolean) ?? writers[0])?.id);
  const spokenOnes = ['ar', 'zh', 'nl', 'en', 'fr', 'de', 'gu', 'hi', 'it', 'ja', 'ko', 'mr', 'pl', 'pt', 'pa', 'ru', 'es', 'ta', 'te', 'tr', 'uk', 'ur'].sort((a, b) => languageName(a).localeCompare(languageName(b)));
  const update = $derived(app.update);
  const news = text.updates;
  const about = $derived(
    update.state === 'checking' ? news.checking : update.state === 'current' ? news.current : update.state === 'verifying' ? news.verifying
    : update.state === 'found' ? news.found(update.version!, gigabytes(update.total!)) : update.state === 'downloading' ? news.loading(update.version!)
    : update.state === 'ready' ? news.ready(update.version!) : update.state === 'failed' ? update.error! : '');
  const day = new Intl.DateTimeFormat('en-GB', { dateStyle: 'long' });
  const [newest, ...older] = releases;
  const idle = $derived([...new Set([1, 2, 5, 10, 15, 30, 60, ...(s?.idleMinutes ? [s.idleMinutes] : [])])].sort((a, b) => a - b));
</script>

<!-- One line: its name with an explanation on the left, and what can be changed on the right. -->
{#snippet row(name: string, id: string, help: string, control: Snippet, wide = false)}
  <div class={['row', { wide }]}>
    <div class="about">
      {#if id}<label for={id}>{name}</label>{:else}<span>{name}</span>{/if}
      {#if help}<p id={id ? `${id}-help` : undefined} class="muted">{help}</p>{/if}
    </div>
    <div class="control">{@render control()}</div>
  </div>
{/snippet}

{#if s}
  <div class="scroll"><div class="page">
    <section>
      <h1>{text.groups.models}</h1>
      {@render row(text.context, 'context', text.contextHelp, context)}
      {@render row(text.think, 'think', text.thinkHelp, think)}
      {@render row(text.idle, 'idle', text.idleHelp, unload)}
      {@render row(text.folder, 'folder', '', folder, true)}
    </section>
    <section>
      <h1>{text.groups.sound}</h1>
      {@render row(strings.talk.hearing, '', strings.talk.hearingHelp[s.hearing], hearing)}
      {#if app.status?.voices.length}
        {@render row(text.voice, 'voice', '', voice)}
        {@render row(text.readAloud, 'aloud', '', aloud)}
      {/if}
    </section>
    <section>
      <h1>{speak.name}</h1>
      {@render row(speak.on, 'dictation', speak.onHelp, dictation)}
      {#if s.dictation}
        {@render row(speak.keys, 'dictation-keys', '', keys)}
        {@render row(speak.model, 'dictation-model', speak.modelHelp, writer)}
        {@render row(speak.language, 'dictation-language', '', spoken)}
      {/if}
    </section>
    <section>
      <h1>{strings.ratings.heading}</h1>
      {@render row(strings.ratings.learn, 'learn', strings.ratings.learnHelp, learn)}
      {#if rated}{@render row(strings.ratings.export, '', saved ? strings.ratings.exported(saved) : strings.ratings.exportHelp, training)}{/if}
    </section>
    <section>
      <h1>{text.groups.apps}</h1>
      {@render row(text.auto, 'auto', s.autoLoad ? text.autoLoadHelp : text.autoRefuseHelp, auto)}
      {@render row(text.closing, 'closing', s.tray || s.dictation ? text.stayHelp : text.stopHelp, closing)}
      {@render row(speak.startup, 'startup', speak.startupHelp, startup)}
    </section>
    <section>
      <h1>{text.groups.look}</h1>
      {@render row(text.theme, '', '', theme)}
      {@render row(text.accent, '', '', colour)}
      {@render row(text.tint, '', '', tint)}
      {@render row(text.contrast, 'contrast', text.contrastHelp, contrast)}
      {@render row(text.font, 'font', text.fontHelp, font)}
      {@render row(text.textSize, '', text.textSizeHelp, textSize)}
      {@render row(text.chatWidth, '', '', chatWidth)}
      {@render row(text.messageStyle, '', '', messageStyle)}
      {@render row(text.times, 'times', text.timesHelp, times)}
      {@render row(text.iconAccent, '', text.iconHelp, iconColour)}
      {@render row(text.cliAccent, '', '', cliColour)}
    </section>
    <section id="updates">
      <h1>{news.name}</h1>
      <div class="row">
        <div class="about" role="status">
          <span data-content>Lomodo {version}</span>
          {#if about}<p class={['muted', { error: update.state === 'failed' }]}>{about}</p>{/if}
          {#if update.state === 'found' && update.page}<a href={update.page} target="_blank" rel="noopener noreferrer">{news.page}</a>{/if}
        </div>
        <div class="control">
          {#if update.state === 'found'}<button class="primary" onclick={() => app.attempt(() => app.backend.getUpdate())}>{news.get}</button>
          {:else if update.state === 'downloading'}
            <span class="muted amount">{strings.engine.amount(update.done!, update.total!)}</span><div class="slot"><Progress value={update.done} max={update.total} label={about} /></div>
            <button onclick={() => app.attempt(() => app.backend.stopUpdate())}>{news.stop}</button>
          {:else if update.state === 'ready'}<button class="primary" onclick={() => app.attempt(() => app.backend.installUpdate())}>{news.install}</button>
          {:else if update.state === 'failed' && update.version}<button onclick={() => app.attempt(() => app.backend.getUpdate())}>{news.again}</button>
          {:else}<button disabled={update.state === 'checking' || update.state === 'verifying'} onclick={() => app.attempt(() => app.backend.checkUpdate())}>{news.check}</button>{/if}
        </div>
      </div>
      {@render row(news.auto, 'look', news.autoHelp, look)}
    </section>
    <section>
      <h1>{text.changes}</h1>
      <p class="muted facts" data-content>{day.format(new Date(newest!.date))}. {app.status?.engine || text.missing}</p>
      <ul data-content>{#each newest!.changes as change}<li>{change}</li>{/each}</ul>
      <div data-content>
        {#each older as release (release.version)}
          <details>
            <summary>{release.version}, {day.format(new Date(release.date))}</summary>
            <ul>{#each release.changes as change}<li>{change}</li>{/each}</ul>
          </details>
        {/each}
      </div>
    </section>
  </div></div>
{/if}

{#snippet context()}
  <select id="context" aria-describedby="context-help" value={s!.context} onchange={(e) => app.change({ context: Number(e.currentTarget.value) })}>
    {#each [4096, 8192, 16384, 32768, 65536] as n}<option value={n}>{text.tokens(thousands(n))}</option>{/each}
  </select>
{/snippet}
{#snippet think()}
  <select id="think" aria-describedby="think-help" value={s!.thinkTokens} onchange={(e) => app.change({ thinkTokens: Number(e.currentTarget.value) })}>
    {#each [256, 1024, 4096] as n}<option value={n}>{text.tokens(n.toLocaleString('en'))}</option>{/each}
    <option value={0}>{text.noLimit}</option>
  </select>
{/snippet}
{#snippet unload()}
  <select id="idle" aria-describedby="idle-help" value={s!.idleMinutes} onchange={(e) => app.change({ idleMinutes: Number(e.currentTarget.value) })}>
    {#each idle as n}<option value={n}>{text.minutes(n)}</option>{/each}
    <option value={0}>{text.never}</option>
  </select>
{/snippet}
{#snippet folder()}
  <input id="folder" spellcheck="false" value={s!.folder} onchange={(e) => app.change({ folder: e.currentTarget.value.trim() })} />
  <button onclick={() => app.attempt(() => app.backend.openFolder())}>{text.open}</button>
{/snippet}
{#snippet hearing()}<Choice label={strings.talk.hearing} options={['low', 'normal', 'high']} names={strings.talk.hearings} value={s!.hearing} onpick={(level) => app.setHearing(level)} />{/snippet}
{#snippet voice()}
  <select id="voice" value={s!.voice || app.status!.voices[0]} onchange={(e) => app.change({ voice: e.currentTarget.value })}>
    {#each app.status!.voices as name}<option value={name}>{name}</option>{/each}
  </select>
{/snippet}
{#snippet aloud()}<input id="aloud" type="checkbox" checked={s!.readAloud} onchange={(e) => app.change({ readAloud: e.currentTarget.checked })} />{/snippet}
{#snippet dictation()}<input id="dictation" type="checkbox" role="switch" aria-describedby="dictation-help" checked={s!.dictation} onchange={(e) => app.change({ dictation: e.currentTarget.checked })} />{/snippet}
{#snippet keys()}<select id="dictation-keys" value={s!.dictationKeys} onchange={(e) => app.change({ dictationKeys: e.currentTarget.value as Settings['dictationKeys'] })}>{#each Object.entries(speak.keysOf) as [value, name] (value)}<option {value}>{name}</option>{/each}</select>{/snippet}
{#snippet writer()}
  {#if writers.length}<select id="dictation-model" aria-describedby="dictation-model-help" value={writers.some((m) => m.id === s!.dictationModel) ? s!.dictationModel : usual} onchange={(e) => app.change({ dictationModel: e.currentTarget.value })}>{#each writers as m (m.id)}<option value={m.id}>{m.name}</option>{/each}</select>
  {:else}<button onclick={() => app.findModels('speech')}>{speak.find}</button>{/if}
{/snippet}
{#snippet spoken()}<select id="dictation-language" value={s!.dictationLanguage} onchange={(e) => app.change({ dictationLanguage: e.currentTarget.value })}><option value="">{speak.anyLanguage}</option>{#each spokenOnes as code (code)}<option value={code}>{languageName(code)}</option>{/each}</select>{/snippet}
{#snippet learn()}<input id="learn" type="checkbox" role="switch" aria-describedby="learn-help" checked={s!.learn} onchange={(e) => app.change({ learn: e.currentTarget.checked })} />{/snippet}
{#snippet training()}<button onclick={() => app.attempt(async () => { saved = await app.backend.exportRatings(); })}>{strings.ratings.exportNow}</button>{/snippet}
{#snippet startup()}<input id="startup" type="checkbox" role="switch" aria-describedby="startup-help" checked={s!.startup} onchange={(e) => app.change({ startup: e.currentTarget.checked })} />{/snippet}
{#snippet auto()}
  <select id="auto" aria-describedby="auto-help" value={s!.autoLoad ? 'load' : 'refuse'} onchange={(e) => app.change({ autoLoad: e.currentTarget.value === 'load' })}>
    <option value="load">{text.autoLoad}</option>
    <option value="refuse">{text.autoRefuse}</option>
  </select>
{/snippet}
{#snippet iconColour()}<Colours same label={text.iconAccent} value={s!.iconAccent} onpick={(iconAccent) => app.change({ iconAccent })} />{/snippet}
{#snippet cliColour()}<Colours same label={text.cliAccent} value={s!.cliAccent} onpick={(cliAccent) => app.change({ cliAccent })} />{/snippet}
{#snippet colour()}<Colours label={text.accent} value={s!.accent} onpick={(accent) => app.change({ accent })} />{/snippet}
{#snippet tint()}<Choice label={text.tint} options={tints} names={text.tints} value={s!.tint} onpick={(tint) => app.change({ tint })} />{/snippet}
{#snippet contrast()}<input id="contrast" type="checkbox" role="switch" aria-describedby="contrast-help" checked={s!.contrast} onchange={(e) => app.change({ contrast: e.currentTarget.checked })} />{/snippet}
{#snippet font()}<select id="font" aria-describedby="font-help" value={s!.font} onchange={(e) => app.change({ font: e.currentTarget.value as Settings['font'] })}>{#each looks.font as one (one)}<option value={one} data-font={one}>{text.fonts[one]}</option>{/each}</select>{/snippet}
{#snippet textSize()}<Choice label={text.textSize} options={looks.textSize} names={text.textSizes} value={s!.textSize} onpick={(textSize) => app.change({ textSize })} />{/snippet}
{#snippet chatWidth()}<Choice label={text.chatWidth} options={looks.chatWidth} names={text.chatWidths} value={s!.chatWidth} onpick={(chatWidth) => app.change({ chatWidth })} />{/snippet}
{#snippet messageStyle()}<Choice label={text.messageStyle} options={looks.messageStyle} names={text.messageStyles} value={s!.messageStyle} onpick={(messageStyle) => app.change({ messageStyle })} />{/snippet}
{#snippet times()}<input id="times" type="checkbox" role="switch" aria-describedby="times-help" checked={s!.times} onchange={(e) => app.change({ times: e.currentTarget.checked })} />{/snippet}
{#snippet look()}<input id="look" type="checkbox" aria-describedby="look-help" checked={s!.updates} onchange={(e) => app.change({ updates: e.currentTarget.checked })} />{/snippet}
{#snippet closing()}
  <select id="closing" aria-describedby="closing-help" disabled={s!.dictation} value={s!.tray || s!.dictation ? 'tray' : 'stop'} onchange={(e) => app.change({ tray: e.currentTarget.value === 'tray' })}>
    <option value="stop">{text.stopAll}</option>
    <option value="tray">{text.stay}</option>
  </select>
{/snippet}
{#snippet theme()}<Choice label={text.theme} options={['system', 'light', 'dark']} names={text.themes} value={s!.theme} onpick={(name) => app.change({ theme: name })} />{/snippet}

<style>
  .scroll { flex: 1; min-width: 0; }
  .page { max-width: 820px; margin: 0 auto; padding: 28px 32px 48px; container-type: inline-size; }
  section + section { margin-top: 36px; }
  h1 { margin-bottom: 8px; }
  .row { display: flex; align-items: center; justify-content: space-between; gap: 12px 32px; min-height: 60px; padding: 12px 0; border-top: 1px solid var(--line); }
  .about { flex: 1 1 260px; min-width: 0; }
  .about p { margin-top: 2px; font-size: 13px; }
  .control { flex: none; display: flex; align-items: center; gap: 8px; }
  .control select { width: 210px; }
  :global(:root[data-font='dyslexic']) .control select { width: 270px; }
  .about a { font-size: 13px; color: var(--action); }
  .amount { font-size: 13px; font-variant-numeric: tabular-nums; }
  .control .slot { width: 140px; }
  .wide .about { flex: 0 1 160px; }
  .wide .control { flex: 1; min-width: 0; }
  .wide input { flex: 1; min-width: 0; font-family: var(--mono); font-size: 13px; }
  .facts { padding-top: 12px; border-top: 1px solid var(--line); overflow-wrap: anywhere; }
  ul { margin: 10px 0 18px; padding-left: 20px; }
  li { margin-bottom: 5px; }
  summary { width: fit-content; padding: 4px 0; cursor: pointer; }
  @container (max-width: 520px) { .row { flex-direction: column; align-items: stretch; } .about, .wide .about { flex: none; } }
</style>
