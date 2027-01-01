/** Asks the window of the app for a PDF of a page (core/src/print.rs). A browser draws the letters of every language right. */
export interface PrintJob { id: number; page: string; file: string }

export class Printer {
  #count = 0;
  readonly #waiting = new Map<number, (answer: string) => void>();

  constructor(readonly ask?: (job: PrintJob) => void, readonly patience = 60_000) {}

  async print(page: string, file: string): Promise<void> {
    if (!this.ask) throw new Error('A PDF can only be made in the window of the app.');
    const id = ++this.#count;
    const answer = await new Promise<string>((resolve) => {
      const late = setTimeout(() => resolve('It took too long.'), this.patience);
      this.#waiting.set(id, (said) => { clearTimeout(late); resolve(said); });
      this.ask!({ id, page, file });
    }).finally(() => this.#waiting.delete(id));
    if (answer !== 'ok') throw new Error(`The PDF couldn’t be made. ${answer}`.trim());
  }
  /** A line of the window: the number of the PDF, and 'ok' or the reason. */
  printed(line: string) {
    const [, id, answer = ''] = /^(\d+) (.*)$/.exec(line) ?? [];
    this.#waiting.get(Number(id))?.(answer);
  }
}
