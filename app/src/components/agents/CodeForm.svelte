<script lang="ts">
  import { colour } from '../../lib/code.ts';
  import type { App } from '../../lib/app.svelte.ts';
  import { functionsIn, packagesIn, packagesNow, valuesIn } from '../../lib/agents/functions.ts';
  import type { CodeFault, CodeTool } from '../../lib/backend/agents.ts';
  import { strings } from '../../lib/strings.ts';

  /** A function of the user. What it takes is read from its first line, so nothing is filled in twice. */
  let { app, tool, look, onsave }: { app: App; tool?: CodeTool; /** Python or Node.js reads the code. */ look: (language: CodeTool['language'], code: string) => Promise<CodeFault | null>; onsave: (tool: CodeTool) => Promise<void> } = $props();
  const text = strings.agents;
  /** Closed by mistake, such as with Esc, a new function is still there the next time. Cancel throws it away. */
  const NEW = 'tool new';
  $effect(() => { const now = { ...$state.snapshot(draft) as CodeTool, packages: listed() }; if (!tool && (now.code.trim() || now.description.trim())) app.forms.set(NEW, now); });
  // svelte-ignore state_referenced_locally
  const left = tool ? undefined : app.forms.get(NEW) as CodeTool | undefined;
  // svelte-ignore state_referenced_locally
  let draft = $state<CodeTool>(tool ? $state.snapshot(tool) as CodeTool : left ?? { id: crypto.randomUUID(), name: '', description: '', language: 'python', code: '', packages: [], values: [] });
  let packages = $state(draft.packages.join(' '));
  let failure = $state('');
  let fault = $state<CodeFault | null>(null);
  let gutter = $state<HTMLElement>();
  let colours = $state<HTMLElement>();
  const lines = $derived(draft.code.split('\n').length);
  // A moment after the last letter, or each half word would be a mistake.
  $effect(() => {
    const [language, code] = [draft.language, draft.code];
    let old = false;
    const timer = setTimeout(() => { look(language, code).then((found) => { if (!old) fault = found; }, () => {}); }, 700);
    return () => { old = true; clearTimeout(timer); };
  });
  let picker = $state<HTMLInputElement>();
  /** The name follows the code until somebody writes another one. */
  let named = $state(!!draft.name);

  const listed = () => packages.split(/[\s,]+/).filter(Boolean);
  function read(change: Partial<CodeTool>) {
    const before = $state.snapshot(draft) as CodeTool;
    Object.assign(draft, change);
    if (!named) draft.name = functionsIn(draft.language, draft.code)[0] ?? '';
    packages = packagesNow(listed(), packagesIn(before.language, before.code), packagesIn(draft.language, draft.code)).join(' ');
    draft.values = valuesIn($state.snapshot(draft) as CodeTool, valuesIn(before));
  }
  async function open(file?: File) {
    if (!file) return;
    if (file.size > 200_000) { failure = text.codeTooLong; return; }
    failure = '';
    read({ language: /\.py$/i.test(file.name) ? 'python' : 'node', code: (await file.text()).replaceAll('\r', '') });
  }
  /** Tab moves the line in, and a new line begins where the last one did. */
  function keys(event: KeyboardEvent & { currentTarget: HTMLTextAreaElement }) {
    const box = event.currentTarget;
    if (event.ctrlKey || event.altKey || event.shiftKey || (event.key !== 'Tab' && event.key !== 'Enter')) return;
    const line = box.value.slice(box.value.lastIndexOf('\n', box.selectionStart - 1) + 1, box.selectionStart);
    const step = draft.language === 'python' ? '    ' : '  ';
    event.preventDefault();
    box.setRangeText(event.key === 'Tab' ? step : `\n${/^\s*/.exec(line)![0]}${/[:{]\s*$/.test(line) ? step : ''}`, box.selectionStart, box.selectionEnd, 'end');
    read({ code: box.value });
  }
  async function save() {
    failure = '';
    try { await onsave({ ...$state.snapshot(draft) as CodeTool, name: draft.name.trim(), packages: listed() }); } catch (error) { failure = (error as Error).message; }
  }
</script>

<form id="tool-form" oninput={() => (failure = '')} onsubmit={(e) => { e.preventDefault(); void save(); }}>
  <div class="facts">
    <div class="two"><label>{text.codeLanguage}<select value={draft.language} onchange={(e) => read({ language: e.currentTarget.value as CodeTool['language'] })}><option value="python">Python</option><option value="node">Node.js</option></select></label>
    <label>{text.functionName}<input class="mono" spellcheck="false" value={draft.name} oninput={(e) => { named = !!e.currentTarget.value; read({ name: e.currentTarget.value }); }} /></label></div>
    <label>{text.requestAbout}<textarea class="scroll about" rows="2" placeholder={text.requestAboutHint} bind:value={draft.description}></textarea></label>
    <label>{text.packages}<input class="mono" spellcheck="false" placeholder={draft.code.trim() ? text.noPackages : text.readsPackages} bind:value={packages} /></label>
    <div class="values">
      <h3>{text.takes}</h3>
      <div class="list scroll">
      {#each draft.values as value (value.name)}
        <div class="value"><code data-content>{value.name}</code><input aria-label={text.meaningOf(value.name)} placeholder={text.valueAbout} bind:value={value.about} />
          <select aria-label={text.typeOf(value.name)} bind:value={value.type}>{#each ['string', 'number', 'boolean'] as const as type}<option value={type}>{text.types[type]}</option>{/each}</select></div>
      {:else}<p class="muted">{draft.code.trim() ? text.nothing : text.readsCode}</p>{/each}
      </div>
    </div>
  </div>
  <div class="code">
    <div class="bar"><label for="tool-code">{text.toolCode}</label><button type="button" onclick={() => picker!.click()}>{text.openCode}</button><input bind:this={picker} type="file" hidden accept=".py,.js,.mjs" onchange={() => { void open(picker!.files?.[0]); picker!.value = ''; }} /></div>
    <div class="editor">
    <pre bind:this={gutter} aria-hidden="true">{#each { length: lines }, i}<span class={{ wrong: fault?.line === i + 1 }}>{i + 1}{'\n'}</span>{/each}</pre>
    <div class="sheet">
    <!-- The same text in colour, behind the field. hljs writes the letters of the code as text. -->
    <pre class="colours" bind:this={colours} aria-hidden="true"><code>{@html colour(draft.code, draft.language === 'python' ? 'python' : 'javascript')}{'\n'}</code></pre>
    <textarea id="tool-code" aria-invalid={!!fault} aria-describedby="tool-fault" onscroll={(e) => { const { scrollTop, scrollLeft } = e.currentTarget; if (gutter) gutter.scrollTop = scrollTop; if (colours) { colours.scrollTop = scrollTop; colours.scrollLeft = scrollLeft; } }} class="scroll mono" spellcheck="false" wrap="off" placeholder={text.codeHint[draft.language]} value={draft.code} oninput={(e) => read({ code: e.currentTarget.value })} onkeydown={keys}></textarea>
    </div>
    </div>
    <p id="tool-fault" class="fault" role="status" data-content>{fault ? text.fault(fault.line, fault.message) : ''}</p>
  </div>
  {#if failure}<p class="error" role="alert" data-content>{failure}</p>{/if}
</form>

<style>
  form { flex: 1; min-height: 0; display: grid; grid-template-columns: 340px minmax(0, 1fr); grid-template-rows: minmax(0, 1fr) auto; gap: 12px 20px; }
  .facts { min-height: 0; display: flex; flex-direction: column; gap: 12px; }
  .two { display: grid; grid-template-columns: 110px minmax(0, 1fr); gap: 10px; }
  .facts .about { min-height: 56px; max-height: 84px; }
  .values { flex: 1; min-height: 0; display: flex; flex-direction: column; gap: 5px; }
  .list { flex: 1; min-height: 76px; display: flex; flex-direction: column; gap: 6px; padding: 8px 10px; border: 1px solid var(--line-strong); border-radius: 4px; }
  h3 { margin: 0; font-size: 13px; font-weight: 400; color: var(--muted); }
  .value { display: grid; grid-template-columns: 72px minmax(0, 1fr) 106px; align-items: center; gap: 6px; font-size: 13px; }
  .value code { overflow: hidden; text-overflow: ellipsis; }
  .value input, .value select { min-width: 0; font-size: 13px; }
  .values p { margin: 0; font-size: 13px; }
  .code { min-height: 0; display: flex; flex-direction: column; gap: 5px; }
  .bar { display: flex; align-items: center; justify-content: space-between; min-height: 32px; }
  .editor { flex: 1; min-height: 0; display: flex; border: 1px solid var(--line-strong); border-radius: 4px; overflow: hidden; }
  .editor:focus-within { border-color: var(--action); outline: 1px solid var(--action); }
  .editor pre, .editor textarea { margin: 0; padding: 8px 10px; font-family: var(--mono); font-size: 13px !important; line-height: 20px; }
  .sheet { position: relative; flex: 1; min-width: 0; background: var(--code); }
  .sheet > * { position: absolute; inset: 0; width: 100%; height: 100%; }
  .colours { overflow: hidden; color: var(--text); white-space: pre; tab-size: 4; pointer-events: none; }
  .colours code { font: inherit; color: inherit; background: none; padding: 0; }
  .editor > pre { flex: none; min-width: 40px; overflow: hidden; padding-right: 8px; text-align: right; color: var(--muted); background: var(--hover); user-select: none; }
  .editor .wrong { color: var(--danger); font-weight: 700; }
  .editor textarea { color: transparent !important; caret-color: var(--text); background: none; min-height: 0; max-height: none; field-sizing: fixed; resize: none; border: 0; border-radius: 0; outline: none; tab-size: 4; white-space: pre; }
  .editor textarea::placeholder { color: var(--muted); }
  .fault { min-height: 20px; margin: 0; font-size: 13px; color: var(--danger); overflow-wrap: anywhere; }
  .error { grid-column: 1 / -1; margin: 0; max-height: 90px; overflow-y: auto; white-space: pre-wrap; }
  @media (max-width: 760px) { form { display: flex; flex-direction: column; } .editor { min-height: 240px; } }
</style>
