/** Requests for the loaded model run together. One that needs another model waits until they are done, and later ones wait behind it. */
export class Turns {
  #using = 0;
  /** When somebody last used the model. */
  last = Date.now();
  #line: Promise<unknown> = Promise.resolve();
  #waiting: (() => void)[] = [];

  /** Counts a user of the model in use. The answer is called when it is done. */
  begin(): () => void {
    this.#using++;
    this.last = Date.now();
    let done = false;
    return () => {
      if (done) return;
      done = true;
      this.last = Date.now();
      if (!--this.#using) this.#waiting.splice(0).forEach((go) => go());
    };
  }

  get busy() { return this.#using > 0; }

  /** Runs 'prepare' when it is this one's turn. It can ask to be alone, for changing the model. */
  enter(prepare: (alone: () => Promise<void>) => Promise<void>): Promise<() => void> {
    const mine = this.#line.then(async () => {
      await prepare(async () => { while (this.#using) await new Promise<void>((go) => this.#waiting.push(go)); });
      return this.begin();
    });
    this.#line = mine.catch(() => {});
    return mine;
  }
}
