<script lang="ts">
  import { complaint } from '../../lib/endpoints.ts';
  import type { Body } from '../../lib/examples.ts';
  import type { Once, Request } from '../../lib/playground.svelte.ts';
  import { strings } from '../../lib/strings.ts';
  import CallAnswer from '../CallAnswer.svelte';
  import Fold from './Fold.svelte';

  /** Typed questions about a text. */
  let { once, request = $bindable() }: { once: Once; request: Request | null } = $props();
  const text = strings.api.play;
  type Kind = 'noul' | 'choice' | 'score';
  let wanted = $state('');
  let kind = $state<Kind>('noul');
  let subject = $state(complaint);
  const samples: Record<Kind, [string, string]> = text.questions;
  let question = $state<string>(text.questions.noul[0]);
  let answers = $state('');
  const all = $derived(once.models('decides'));
  const model = $derived(once.pick('decides', wanted));
  const able = $derived(model !== null && ((once.app.usable && model.id === once.app.model?.id) || once.app.settings?.autoLoad === true));
  const lines = $derived(answers.split('\n').map((l) => l.trim()).filter(Boolean));
  // "returns: Broken goods" gives the answer a meaning.
  const criteria = $derived(kind === 'score' ? lines : Object.fromEntries(lines.map((l) => { const [, name, meaning] = /^([^:]+):\s*(.*)$/.exec(l) ?? [, l, '']; return [name!.trim(), meaning || null]; })));
  const body = $derived<Body>({ model: model?.short ?? '', state: subject, questions: { answer: { type: kind, instructions: question, ...(kind === 'noul' ? {} : { criteria }) } } });
  const ready = $derived(able && subject.trim() !== '' && question.trim() !== '' && (kind === 'noul' || lines.length > 1));
  $effect(() => { request = { id: 'decide', body }; });
  function choose(next: Kind) {
    const untouched = Object.values(samples).some(([q]) => q === question);
    kind = next;
    if (untouched) [question, answers] = samples[next];
  }
</script>

<div class="settings scroll">
  <Fold title={text.model}><label class="line">{text.name}<select value={model?.short ?? ''} onchange={(e) => (wanted = e.currentTarget.value)}>{#each all as one (one.id)}<option value={one.short}>{one.name}</option>{:else}<option value="">{text.noModels}</option>{/each}</select></label></Fold>
  <Fold id="question" title={text.question}>
    <label class="line">{text.kind}<select value={kind} onchange={(e) => choose(e.currentTarget.value as Kind)}>{#each Object.entries(text.kinds) as [id, name] (id)}<option value={id}>{name}</option>{/each}</select></label>
    <textarea aria-labelledby="question" bind:value={question}></textarea>
    {#if kind !== 'noul'}<label class="field">{kind === 'score' ? text.levels : text.choices}<textarea bind:value={answers}></textarea></label>{/if}
  </Fold>
</div>
<div class="main"><div class="scroll result">
  <label class="field">{text.about}<textarea class="text" bind:value={subject}></textarea></label>
  <div class="send">
    {#if once.running}<button onclick={() => once.close()}>{strings.api.stop}</button>{:else}<button class="primary" disabled={!ready} onclick={() => once.send('/systemone', $state.snapshot(body))}>{strings.api.send}</button>{/if}
    <span class="muted">{!able ? strings.api.needs.decides : model!.id !== once.app.model?.id || !once.app.usable ? strings.api.loads(model!.name) : ''}</span>
  </div>
  <CallAnswer tester={once} />
</div></div>
