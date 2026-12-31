<script lang="ts">
  import { looks, tints } from '../lib/accent.ts';
  import { languageName } from '../lib/call/languages.ts';
  import { heardBy, writerFor } from '../lib/heard.ts';
  import { type Snippet, onMount } from 'svelte';
  import Choice from '../components/Choice.svelte';
  import Progress from '../components/Progress.svelte';
  import Colours from '../components/Colours.svelte';
  import EngineInfo from '../components/EngineInfo.svelte';
  import Logs from '../components/Logs.svelte';
  import Icon from '../components/Icon.svelte';
  import Sign from '../components/Sign.svelte';
  import { type App, PARTS } from '../lib/app.svelte.ts';
  import type { Settings } from '../lib/backend/types.ts';
  import { gigabytes, thousands } from '../lib/format.ts';
  import { release, version } from '../lib/releases.ts';
  import { CONTEXTS, RUN_ON } from '../lib/room.ts';
  import { strings } from '../lib/strings.ts';
  import { iconOf } from '../lib/agents/graph.ts';
  import { aboutOf, labelOf, useOf } from '../lib/tools.ts';

  let { app }: { app: App } = $props();
  const text = strings.settings;
  /** Something was rated, so there is something to save. */
  let rated = $state(false);
  let saved = $state('');
  onMount(() => void app.attempt(async () => { rated = (await app.backend.ratings()).length > 0; }));
  const s = $derived(app.settings);
  const speak = strings.dictation;
  const tool = strings.tools;
  const writers = $derived(app.models.filter((m) => m.transcribes));
  /** The same choice as in bridge/dictation.ts. */
  const usual = $derived(writerFor(writers, '', s?.dictationLanguage)?.id);
  const spokenOnes = $derived([...new Set([...heardBy(writers.find((m) => m.id === s?.dictationModel) ?? writers.find((m) => m.id === usual), app.models), ...(s?.dictationLanguage ? [s.dictationLanguage] : [])])]);
  const update = $derived(app.update);
  const news = text.updates;
  const about = $derived(
    update.state === 'checking' ? news.checking : update.state === 'current' ? news.current : update.state === 'verifying' ? news.verifying
    : update.state === 'found' ? news.found(update.version!, gigabytes(update.total!)) : update.state === 'downloading' ? news.loading(update.version!)
    : update.state === 'ready' ? news.ready(update.version!) : update.state === 'failed' ? update.error! : '');
  const day = new Intl.DateTimeFormat('en-GB', { dateStyle: 'long' });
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
  {#if !app.part}
    <div class="scroll"><ul class="parts" aria-label={strings.nav.settings}>
      {#each PARTS as one, i (one)}<li><button class="plain" aria-label={text.parts[one]} aria-describedby={`about-${one}`} onclick={() => (app.part = one)}><Sign of={`settings/${one}`} wait={i * 60} /><span class="name">{text.parts[one]}<span class="muted" id={`about-${one}`}>{text.about[one]}</span></span><Icon name="right" /></button></li>{/each}
    </ul></div>
  {:else}<div class="topic">
  <header><button class="plain icon" aria-label={text.back} title={text.back} onclick={() => (app.part = '')}><Icon name="back" /></button><Sign of={`settings/${app.part}`} /><h1>{text.parts[app.part]}</h1></header>
  {#if app.part === 'logs'}<Logs {app} />
  {:else if app.part === 'engine'}<div class="scroll"><div class="page"><EngineInfo {app} /></div></div>
  {:else}{#key app.part}<div class="scroll"><div class="page">
    {#if app.part === 'models'}<section>
      {@render row(text.context, 'context', text.contextHelp, context)}
      {@render row(text.runOn, 'run-on', strings.runOn[s!.runOn][1], runOn)}
      {@render row(text.think, 'think', text.thinkHelp, think)}
      {@render row(text.idle, 'idle', text.idleHelp, unload)}
      {@render row(text.folder, 'folder', '', folder, true)}
    </section>
    {:else if app.part === 'sound'}<section>
      {@render row(strings.talk.hearing, '', strings.talk.hearingHelp[s.hearing], hearing)}
      {#if app.status?.voices.length}
        {@render row(text.voice, 'voice', '', voice)}
        {@render row(text.readAloud, 'aloud', '', aloud)}
      {/if}
    </section>
    {:else if app.part === 'dictation'}<section>
      {@render row(speak.on, 'dictation', speak.onHelp, dictation)}
      {#if s.dictation}
        {@render row(speak.keys, 'dictation-keys', '', keys)}
        {@render row(speak.model, 'dictation-model', speak.modelHelp, writer)}
        {@render row(speak.language, 'dictation-language', '', spoken)}
      {/if}
    </section>
    {:else if app.part === 'tools'}<section>
      {@render row(tool.ask, 'tools-ask', s.toolsAsk ? tool.askHelp : tool.askOff, toolsAsk)}
    </section>
    <section>
      <h1>{tool.byItself}</h1>
      {#each app.tools.filter((t) => t.from === 'own') as one (one.key)}
        <label class="row"><span class="about tool"><Icon name={iconOf(useOf(one.key))} vivid /><span><span>{labelOf(one.key)}</span><span class="muted">{aboutOf(one)}</span></span></span>
          <input type="checkbox" role="switch" aria-label={tool.turn(labelOf(one.key))} checked={s.chatTools.includes(one.key)} onchange={(e) => app.change({ chatTools: e.currentTarget.checked ? [...s.chatTools, one.key] : s.chatTools.filter((key) => key !== one.key) })} /></label>
      {/each}
      <p class="muted more">{tool.more}</p>
    </section>
    {:else if app.part === 'ratings'}<section>
      {@render row(strings.ratings.learn, 'learn', strings.ratings.learnHelp, learn)}
      {#if rated}{@render row(strings.ratings.export, '', saved ? strings.ratings.exported(saved) : strings.ratings.exportHelp, training)}{/if}
    </section>
    {:else if app.part === 'apps'}<section>
      {@render row(text.apiStart, 'api-start', s.apiStart ? text.apiStartHelp : text.apiWaitHelp, apiStart)}
      {@render row(text.auto, 'auto', s.autoLoad ? text.autoLoadHelp : text.autoRefuseHelp, auto)}
      {@render row(text.closing, 'closing', s.tray || s.dictation ? text.stayHelp : text.stopHelp, closing)}
      {@render row(speak.startup, 'startup', speak.startupHelp, startup)}
    </section>
    {:else if app.part === 'look'}<section>
      {@render row(text.userName, 'user-name', text.userNameHelp, userName)}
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
    {:else}<section>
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
      <p class="muted facts" data-content>{day.format(new Date(release.date))}. {app.status?.engine || text.missing}</p>
      <ul data-content>{#each release.changes as change}<li>{change}</li>{/each}</ul>
    </section>{/if}
  </div></div>{/key}{/if}
  </div>{/if}
{/if}

{#snippet context()}
  <select id="context" aria-describedby="context-help" value={s!.context} onchange={(e) => app.change({ context: Number(e.currentTarget.value) })}>
    {#each CONTEXTS as n}<option value={n}>{text.tokens(thousands(n))}</option>{/each}
  </select>
{/snippet}
{#snippet runOn()}
  <select id="run-on" aria-describedby="run-on-help" value={s!.runOn} onchange={(e) => app.change({ runOn: e.currentTarget.value as Settings['runOn'] })}>
    {#each RUN_ON as one}<option value={one} disabled={one === 'gpu' && !app.status?.memoryTotal}>{strings.runOn[one][0]}</option>{/each}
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
{#snippet aloud()}<input id="aloud" type="checkbox" role="switch" checked={s!.readAloud} onchange={(e) => app.change({ readAloud: e.currentTarget.checked })} />{/snippet}
{#snippet dictation()}<input id="dictation" type="checkbox" role="switch" aria-describedby="dictation-help" checked={s!.dictation} onchange={(e) => app.change({ dictation: e.currentTarget.checked })} />{/snippet}
{#snippet keys()}<select id="dictation-keys" value={s!.dictationKeys} onchange={(e) => app.change({ dictationKeys: e.currentTarget.value as Settings['dictationKeys'] })}>{#each Object.entries(speak.keysOf) as [value, name] (value)}<option {value}>{name}</option>{/each}</select>{/snippet}
{#snippet writer()}
  {#if writers.length}<select id="dictation-model" aria-describedby="dictation-model-help" value={writers.some((m) => m.id === s!.dictationModel) ? s!.dictationModel : usual} onchange={(e) => app.change({ dictationModel: e.currentTarget.value })}>{#each writers as m (m.id)}<option value={m.id}>{m.name}</option>{/each}</select>
  {:else}<button onclick={() => app.findModels('speech')}>{speak.find}</button>{/if}
{/snippet}
{#snippet spoken()}<select id="dictation-language" value={s!.dictationLanguage} onchange={(e) => app.change({ dictationLanguage: e.currentTarget.value })}><option value="">{speak.anyLanguage}</option>{#each spokenOnes as code (code)}<option value={code}>{languageName(code)}</option>{/each}</select>{/snippet}
{#snippet toolsAsk()}<input id="tools-ask" type="checkbox" role="switch" aria-describedby="tools-ask-help" checked={s!.toolsAsk} onchange={(e) => app.change({ toolsAsk: e.currentTarget.checked })} />{/snippet}
{#snippet learn()}<input id="learn" type="checkbox" role="switch" aria-describedby="learn-help" checked={s!.learn} onchange={(e) => app.change({ learn: e.currentTarget.checked })} />{/snippet}
{#snippet training()}<button onclick={() => app.attempt(async () => { saved = await app.backend.exportRatings(); })}>{strings.ratings.exportNow}</button>{/snippet}
{#snippet startup()}<input id="startup" type="checkbox" role="switch" aria-describedby="startup-help" checked={s!.startup} onchange={(e) => app.change({ startup: e.currentTarget.checked })} />{/snippet}
{#snippet apiStart()}
  <select id="api-start" aria-describedby="api-start-help" value={s!.apiStart ? 'on' : 'off'} onchange={(e) => app.change({ apiStart: e.currentTarget.value === 'on' })}>
    <option value="on">{text.apiStarts.on}</option>
    <option value="off">{text.apiStarts.off}</option>
  </select>
{/snippet}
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
{#snippet look()}<input id="look" type="checkbox" role="switch" aria-describedby="look-help" checked={s!.updates} onchange={(e) => app.change({ updates: e.currentTarget.checked })} />{/snippet}
{#snippet closing()}
  <select id="closing" aria-describedby="closing-help" disabled={s!.dictation} value={s!.tray || s!.dictation ? 'tray' : 'stop'} onchange={(e) => app.change({ tray: e.currentTarget.value === 'tray' })}>
    <option value="stop">{text.stopAll}</option>
    <option value="tray">{text.stay}</option>
  </select>
{/snippet}
{#snippet userName()}<input id="user-name" aria-describedby="user-name-help" maxlength="40" autocomplete="off" spellcheck="false" value={s!.userName} onchange={(e) => { const name = e.currentTarget.value.trim().split(/\s+/)[0]!; e.currentTarget.value = name; void app.change({ userName: name }); }} />{/snippet}
{#snippet theme()}<Choice label={text.theme} options={['system', 'light', 'dark']} names={text.themes} value={s!.theme} onpick={(name) => app.change({ theme: name })} />{/snippet}

<style>
  .scroll { flex: 1; min-width: 0; }
  /* All topics, in the middle. */
  .parts { user-select: none; list-style: none; max-width: 680px; margin: 0 auto; padding: 28px 24px 40px; }
  .parts li { margin: 0; }
  .parts li + li { border-top: 1px solid var(--line); }
  .parts button { display: flex; align-items: center; gap: 16px; width: 100%; min-height: 62px; padding: 8px 12px; border: 0; text-align: left; white-space: normal; }
  .parts button:focus-visible { outline-offset: -2px; }
  .parts .name { flex: 1; min-width: 0; font-weight: 600; }
  .parts .muted { display: block; font-size: 13px; font-weight: 400; }
  .parts button > :global(svg) { flex: none; color: var(--muted); }
  /* One topic, with the way back above it. */
  .topic { flex: 1; min-width: 0; min-height: 0; display: flex; flex-direction: column; }
  header { flex: none; display: flex; align-items: center; gap: 10px; min-height: 48px; padding: 0 14px 0 8px; border-bottom: 1px solid var(--line); }
  header h1 { margin: 0; font-size: 16px; }
  .page { max-width: 820px; margin: 0 auto; padding: 12px 32px 48px; container-type: inline-size; }
  section > .row:first-child { border-top: 0; }
  section + section { margin-top: 36px; }
  h1 { margin-bottom: 8px; }
  .row { display: flex; align-items: center; justify-content: space-between; gap: 12px 32px; min-height: 60px; padding: 12px 0; border-top: 1px solid var(--line); }
  .about { flex: 1 1 260px; min-width: 0; }
  .about p { margin-top: 2px; font-size: 13px; }
  .tool { display: flex; align-items: center; gap: 14px; }
  .tool > :global(svg) { flex: none; }
  .tool > span { display: grid; }
  .tool .muted, .more { font-size: 13px; }
  .more { padding-top: 14px; border-top: 1px solid var(--line); }
  .control { flex: none; display: flex; align-items: center; gap: 8px; }
  .control select, #user-name { width: 210px; }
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
  /* A switch stays beside its words. Only what is wide goes below them. */
  @container (max-width: 520px) { .row:not(:has([role='switch'])) { flex-direction: column; align-items: stretch; } .row:not(:has([role='switch'])) .about, .wide .about { flex: none; } }
</style>
