import { type ChildProcess, spawn } from 'node:child_process';
import { program } from './api/decode.ts';

/** Windows would otherwise go to sleep in the middle of a long answer, a download or the run of an agent. */
export class Awake {
  #child: ChildProcess | null = null;
  #idle = 0;

  /** Called every second. After a short break it lets go, so that pauses between two requests do not matter. */
  tick(busy: boolean, start: () => ChildProcess | null = begin) {
    this.#idle = busy ? 0 : this.#idle + 1;
    if (busy && !this.#child) {
      const child = start();
      this.#child = child;
      child?.once('error', () => {});
      child?.stdin?.on('error', () => {});
    } else if (this.#idle > 10) this.close();
  }

  close() {
    // It ends when its input ends, also when this program is gone.
    this.#child?.stdin?.end();
    this.#child = null;
  }
}

function begin(): ChildProcess | null {
  const file = program();
  return file ? spawn(file, ['--awake'], { windowsHide: true, stdio: ['pipe', 'ignore', 'ignore'] }) : null;
}
