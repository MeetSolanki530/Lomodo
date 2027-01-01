import { type ChildProcess, spawn } from 'node:child_process';
import { rmSync, writeFileSync } from 'node:fs';
import { constants, setPriority } from 'node:os';
import type { LogLine } from '../../src/lib/backend/types.ts';
import { engineLines } from '../log.ts';

/** One server of an engine beside the app: it starts, says when it is ready, and is gone for certain after stop(). */
export interface Launch { command: string[]; args: string[]; env: NodeJS.ProcessEnv; folder?: string; /** Answers with 200 when it is ready. */ health: string; /** The engine answers nobody without its key, also here. */ headers?: Record<string, string>; /** Milliseconds. */ patience?: number }

export class Side {
  #child: ChildProcess | null = null;
  #last = '';

  constructor(readonly pidFile: string, readonly said: (text: string, level: LogLine['level']) => void, /** It ended by itself. */ readonly lost: (why: string) => void) {}

  /** What the engine last said about an error. */
  get last() { return this.#last; }
  get pid() { return this.#child?.pid ?? null; }
  get runs() { return this.#child !== null && this.#child.exitCode === null; }

  async start({ command: [program = '', ...before], args, env, folder, health, headers, patience = 60_000 }: Launch, signal: AbortSignal): Promise<void> {
    await this.stop();
    signal.throwIfAborted();
    const child = spawn(program, [...before, ...args], { env, cwd: folder, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    this.#child = child;
    this.#last = '';
    if (child.pid) {
      writeFileSync(this.pidFile, String(child.pid));
      // Windows and the programs in use go first.
      try { setPriority(child.pid, constants.priority.PRIORITY_BELOW_NORMAL); } catch { /* It already ended. */ }
    }
    const say = engineLines((text, level) => this.said(text, level));
    const keep = (data: Buffer) => { const text = data.toString(); this.#last = text.trim().split(/\r?\n/).filter((l) => /error|fail|memory/i.test(l)).at(-1) ?? this.#last; say(text); };
    child.stdout!.on('data', keep);
    child.stderr!.on('data', keep);
    let ready = false;
    const gone = new Promise<never>((_, reject) => {
      child.once('error', (error) => reject(new Error(`The engine couldn’t start: ${error.message}`)));
      child.once('exit', () => {
        const why = `The engine stopped. ${this.#last}`.trim();
        reject(new Error(why));
        if (this.#child !== child) return;
        this.#child = null;
        rmSync(this.pidFile, { force: true });
        if (ready) this.lost(why);
      });
    });
    gone.catch(() => {});
    const answers = (async () => {
      for (const end = Date.now() + patience; Date.now() < end; await new Promise((r) => setTimeout(r, 120))) {
        signal.throwIfAborted();
        if ((await fetch(health, { headers, signal: AbortSignal.timeout(2000) }).catch(() => null))?.ok) return;
      }
      throw new Error(`The engine didn’t start within ${Math.round(patience / 1000)} seconds. Try again, or choose a smaller model.`);
    })();
    try { await Promise.race([answers, gone]); ready = true; } catch (error) { answers.catch(() => {}); await this.stop(); throw error; }
  }

  /** A broken connection is seen a moment before Windows says that the program ended. True when it did end. */
  async ended(within = 2000): Promise<boolean> {
    for (const end = Date.now() + within; this.runs && Date.now() < end;) await new Promise((r) => setTimeout(r, 25));
    return !this.runs;
  }

  async stop() {
    const child = this.#child;
    this.#child = null;
    if (child && child.exitCode === null && child.pid) {
      const gone = new Promise((resolve) => child.once('exit', resolve));
      child.kill();
      await gone;
    }
    rmSync(this.pidFile, { force: true });
  }
  close() { this.#child?.kill(); this.#child = null; }
}
