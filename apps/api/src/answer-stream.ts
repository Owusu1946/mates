export const START_AFTER = 160;
const LEAK_MARKER = "to=functions.";

export class AnswerStream {
  private full = "";
  private shown = 0;
  private started = false;
  private stopped = false;

  constructor(
    private readonly show: (chunk: string) => void,
    private readonly format: (chunk: string) => string = (chunk) => chunk,
  ) {}

  get streamed() {
    return this.shown > 0;
  }

  get shownText() {
    return this.full.slice(0, this.shown);
  }

  push(delta: string, toolCall: boolean) {
    this.full += delta;
    if (toolCall || this.full.includes(LEAK_MARKER)) this.stopped = true;
    if (this.stopped) return;
    if (!this.started) {
      if (this.full.length < START_AFTER) return;
      this.started = true;
    }
    this.emit(safeEnd(this.full, this.shown));
  }

  finish(toolCall: boolean) {
    if (toolCall && !this.streamed) return;
    const leak = this.full.indexOf(LEAK_MARKER);
    this.emit(leak >= 0 ? leak : this.full.length);
  }

  private emit(end: number) {
    if (end <= this.shown) return;
    const chunk = this.full.slice(this.shown, end);
    this.shown = end;
    if (chunk) this.show(this.format(chunk));
  }
}

function safeEnd(text: string, from: number) {
  let end = Math.max(text.lastIndexOf(" "), text.lastIndexOf("\n"), text.lastIndexOf("\t")) + 1;
  const open = text.lastIndexOf("[", end - 1);
  if (open >= from && open > text.lastIndexOf("]", end - 1)) end = open;
  return Math.max(end, from);
}
