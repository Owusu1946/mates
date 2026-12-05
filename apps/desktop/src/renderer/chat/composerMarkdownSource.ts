/**
 * Shows the Markdown markers around styled text while the caret sits inside it, the way T3 Code's
 * composer does. Styled text becomes its Markdown source for as long as it is touched, then parses
 * back into styles once the caret leaves. `@tiptap/markdown` does the serializing and parsing, so the
 * source you see is exactly the draft that gets sent.
 */
import { Extension, Mark, type Editor, type JSONContent } from "@tiptap/react";
import {
  closeHistory,
  isHistoryTransaction,
  redo,
  redoDepth,
  undo,
  undoDepth,
} from "@tiptap/pm/history";
import { Fragment, type MarkType, type Node as ProseMirrorNode } from "@tiptap/pm/model";
import {
  Plugin,
  PluginKey,
  TextSelection,
  type EditorState,
  type Selection,
  type Transaction,
} from "@tiptap/pm/state";
import { StepMap, type Mapping } from "@tiptap/pm/transform";
import type { EditorView } from "@tiptap/pm/view";

const SOURCE_MARK = "composerSource";
const STYLE_MARKS = ["bold", "italic", "strike", "code"] as const;
const ATOM_TEXT = "\ufffc";

type StyleMark = (typeof STYLE_MARKS)[number];
type TextRange = { from: number; to: number };
type Unit = { char: string; marks: readonly StyleMark[] };

/** A styled range the selection touches, with the Markdown that shows its styles. */
type Reveal = TextRange & { source: string; text: string };
type SourceState = { detached: boolean; revealed: TextRange[] };

const styleNames = (marks: readonly { type: { name: string } }[]): StyleMark[] =>
  STYLE_MARKS.filter((name) => marks.some((mark) => mark.type.name === name));

function touches(selection: Selection, { from, to }: TextRange): boolean {
  return selection.empty
    ? selection.from >= from && selection.from <= to
    : selection.from < to && selection.to > from;
}

/** Contiguous runs of text that carry at least one style, one per outermost styled span. */
function styledRanges(doc: ProseMirrorNode): TextRange[] {
  const ranges: TextRange[] = [];
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return true;
    let current: TextRange | null = null;
    node.forEach((child, offset) => {
      const start = pos + 1 + offset;
      if (!child.isText || styleNames(child.marks).length === 0) {
        current = null;
        return;
      }
      if (current) current.to = start + child.nodeSize;
      else {
        current = { from: start, to: start + child.nodeSize };
        ranges.push(current);
      }
    });
    return false;
  });
  return ranges;
}

/** Where each character of the range sits in the document, with its style marks. */
function unitsBetween(doc: ProseMirrorNode, { from, to }: TextRange): Unit[] {
  const units: Unit[] = [];
  doc.nodesBetween(from, to, (node, pos) => {
    if (!node.isText) return true;
    const start = Math.max(pos, from);
    const end = Math.min(pos + node.nodeSize, to);
    if (end <= start) return false;
    const marks = styleNames(node.marks);
    for (let index = start; index < end; index++) {
      units.push({ char: node.text![index - pos]!, marks });
    }
    return false;
  });
  return units;
}

/** The inline nodes of the range, as JSON the Markdown serializer understands. */
function inlineJson(doc: ProseMirrorNode, { from, to }: TextRange): JSONContent[] {
  const content: JSONContent[] = [];
  doc.nodesBetween(from, to, (node, pos) => {
    if (!node.isText) return true;
    const start = Math.max(pos, from);
    const end = Math.min(pos + node.nodeSize, to);
    if (end <= start) return false;
    content.push({
      type: "text",
      text: node.text!.slice(start - pos, end - pos),
      marks: node.marks.map((mark) => ({
        type: mark.type.name,
        ...(Object.keys(mark.attrs).length > 0 ? { attrs: mark.attrs } : {}),
      })),
    });
    return false;
  });
  return content;
}

function markdownSource(editor: Editor, doc: ProseMirrorNode, range: TextRange): string {
  const manager = editor.markdown;
  if (!manager) return "";
  return manager.serialize({ type: "paragraph", content: inlineJson(doc, range) }).replace(/\n+$/, "");
}

/** Whether parsing `source` gives back the same text with the same styles. */
function roundTrips(editor: Editor, doc: ProseMirrorNode, range: TextRange, source: string): boolean {
  const manager = editor.markdown;
  if (!manager || source.length === 0) return false;
  const parsed = manager.parse(source);
  const paragraph = parsed.content?.length === 1 ? parsed.content[0] : undefined;
  if (paragraph?.type !== "paragraph") return false;
  const units: Unit[] = [];
  for (const node of paragraph.content ?? []) {
    if (node.type !== "text" || !node.text) return false;
    const marks = STYLE_MARKS.filter((name) => node.marks?.some((mark) => mark.type === name));
    for (const char of node.text.split("")) units.push({ char, marks });
  }
  const expected = unitsBetween(doc, range);
  return (
    units.length === expected.length &&
    units.every((unit, index) => unit.char === expected[index]!.char && unit.marks.join() === expected[index]!.marks.join())
  );
}

/**
 * The source offset for each character of `text`. Characters the serializer added (markers, escapes,
 * entities) are skipped, so a caret inside the range keeps its place among the text.
 */
function sourceBoundaries(reveal: Reveal): number[] {
  const { source, text } = reveal;
  const boundaries: number[] = [];
  let sourceIndex = 0;
  let pending: number | null = null;
  for (const char of text.split("")) {
    while (sourceIndex < source.length && source[sourceIndex] !== char) {
      pending ??= sourceIndex;
      sourceIndex += 1;
    }
    if (sourceIndex >= source.length) break;
    boundaries.push(pending ?? sourceIndex);
    pending = null;
    sourceIndex += 1;
  }
  // The end of the text, which sits before any closing markers.
  boundaries.push(sourceIndex);
  return boundaries;
}

/** Where a document position lands once the touched ranges have been replaced by their source. */
function mapPosition(reveals: readonly Reveal[], boundaries: readonly number[][], pos: number, typed: boolean): number {
  let shift = 0;
  for (const [index, reveal] of reveals.entries()) {
    if (pos < reveal.from) break;
    if (pos > reveal.to) {
      shift += reveal.source.length - (reveal.to - reveal.from);
      continue;
    }
    // A caret arriving at the end of styled text stays outside its closing markers.
    if (pos === reveal.to && !typed) return reveal.from + shift + reveal.source.length;
    const offset = Math.min(pos - reveal.from, reveal.text.length);
    return reveal.from + shift + boundaries[index]![offset]!;
  }
  return pos + shift;
}

/** Replaces touched styled text with its Markdown source, marked so it renders plainly. */
function revealStyledText(tr: Transaction, editor: Editor, type: MarkType, typed: boolean): TextRange[] {
  const selection = tr.selection;
  const reveals: Reveal[] = [];
  for (const range of styledRanges(tr.doc)) {
    if (!touches(selection, range)) continue;
    const source = markdownSource(editor, tr.doc, range);
    if (!roundTrips(editor, tr.doc, range, source)) continue;
    reveals.push({ ...range, source, text: tr.doc.textBetween(range.from, range.to, undefined, ATOM_TEXT) });
  }
  if (reveals.length === 0) return [];
  const boundaries = reveals.map(sourceBoundaries);
  const anchor = selection.anchor;
  const head = selection.head;
  const { schema } = tr.doc.type;
  for (const reveal of [...reveals].reverse()) {
    tr.replaceWith(reveal.from, reveal.to, schema.text(reveal.source));
    tr.addMark(reveal.from, reveal.from + reveal.source.length, type.create());
  }
  tr.setSelection(
    TextSelection.create(tr.doc, mapPosition(reveals, boundaries, anchor, typed), mapPosition(reveals, boundaries, head, typed)),
  );
  return reveals.map((reveal) => ({ from: reveal.from, to: reveal.from + reveal.source.length }));
}

function mapRange(mapping: Mapping, { from, to }: TextRange): TextRange {
  return { from: mapping.map(from, 1), to: mapping.map(to, -1) };
}

/** Contiguous runs of text that currently show their Markdown source. */
function sourceRanges(doc: ProseMirrorNode, type: MarkType): TextRange[] {
  const ranges: TextRange[] = [];
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return true;
    let current: TextRange | null = null;
    node.forEach((child, offset) => {
      const start = pos + 1 + offset;
      if (!type.isInSet(child.marks)) {
        current = null;
        return;
      }
      if (current) current.to = start + child.nodeSize;
      else {
        current = { from: start, to: start + child.nodeSize };
        ranges.push(current);
      }
    });
    return false;
  });
  return ranges;
}

/** Markdown source as inline nodes, falling back to plain text the composer can still hold. */
function parseInline(editor: Editor, text: string): Fragment {
  const { schema } = editor;
  if (text.length === 0) return Fragment.empty;
  const parsed = editor.markdown?.parse(text);
  const paragraph = parsed?.content?.length === 1 ? parsed.content[0] : undefined;
  if (paragraph?.type === "paragraph") {
    try {
      return Fragment.fromJSON(schema, paragraph.content ?? []);
    } catch {
      // A Markdown handler can produce a node the composer's schema doesn't know.
    }
  }
  return Fragment.from(schema.text(text));
}

/** The document as JSON, without the empty paragraphs it trails a list or a code block with. */
function draftJson(doc: ProseMirrorNode): JSONContent {
  const json = doc.toJSON();
  const content: JSONContent[] | undefined = json.content;
  if (!content) return json;
  let end = content.length;
  while (end > 1 && content[end - 1]!.type === "paragraph" && !content[end - 1]!.content?.length) end -= 1;
  return end === content.length ? json : { ...json, content: content.slice(0, end) };
}

/**
 * The draft for the current document. Shown source is parsed back first, because the plain text of a
 * Markdown source would otherwise be escaped (`\*\*bold\*\*`) instead of kept as Markdown.
 *
 * The empty paragraph the editor keeps after a list or a code block isn't part of what you wrote: the
 * Markdown serializer writes it as `&nbsp;`, so it's dropped here, and the caret still has its line.
 */
export function composerMarkdown(editor: Editor): string {
  const manager = editor.markdown;
  const type = editor.schema.marks[SOURCE_MARK];
  if (!manager || !type) return editor.getMarkdown();
  const ranges = sourceRanges(editor.state.doc, type);
  if (ranges.length === 0) return manager.serialize(draftJson(editor.state.doc));
  const tr = editor.state.tr;
  for (const range of [...ranges].reverse()) {
    const text = tr.doc.textBetween(range.from, range.to, undefined, ATOM_TEXT);
    tr.replaceWith(range.from, range.to, parseInline(editor, text));
  }
  return manager.serialize(draftJson(tr.doc));
}

/** Parses shown source back into styles, except the ranges `keep` says are still in use. */
function collapseRegions(tr: Transaction, editor: Editor, type: MarkType, keep: (range: TextRange) => boolean): TextRange[] {
  const ranges = sourceRanges(tr.doc, type);
  for (const range of [...ranges].reverse()) {
    if (keep(range)) continue;
    const text = tr.doc.textBetween(range.from, range.to, undefined, ATOM_TEXT);
    tr.replaceWith(range.from, range.to, parseInline(editor, text));
  }
  return ranges;
}

/** Collapses source the selection left, then shows source for styles the selection entered. */
function normalizeSource(editor: Editor, state: EditorState, type: MarkType, typed: boolean): Transaction | null {
  const tr = state.tr;
  const selection = tr.selection;
  collapseRegions(tr, editor, type, (range) => touches(selection, range));
  revealStyledText(tr, editor, type, typed);
  return tr.docChanged ? tr : null;
}

const sourceKey = new PluginKey<SourceState>("composerSource");
const replayKey = new PluginKey<Transaction>("composerSourceReplay");

/**
 * After undo or redo the history can point inside source it never recorded, so until the next
 * recorded edit rewrites stay out of it: source the history knows is parsed back, and source shown
 * here is kept out of the document it sees.
 */
function normalizeDetached(editor: Editor, state: EditorState, type: MarkType, revealed: readonly TextRange[]): Transaction | null {
  const tr = state.tr;
  const kept: TextRange[] = [];
  for (const region of [...revealed].sort((left, right) => right.from - left.from)) {
    if (touches(state.selection, region)) {
      kept.push(region);
      continue;
    }
    const text = tr.doc.textBetween(region.from, region.to, undefined, ATOM_TEXT);
    tr.replaceWith(region.from, region.to, parseInline(editor, text));
  }
  const added = revealStyledText(tr, editor, type, false);
  if (!tr.docChanged) return null;
  const shown = [...kept.map((region) => mapRange(tr.mapping, region)), ...added];
  return tr.setMeta(sourceKey, shown).setMeta("addToHistory", false);
}

/** Parses the source `normalizeDetached` showed, leaving the document the history recorded. */
function collapseRevealed(editor: Editor, state: EditorState, revealed: readonly TextRange[]): Transaction | null {
  const tr = state.tr;
  const type = tr.doc.type.schema.marks[SOURCE_MARK];
  if (type) {
    for (const region of [...revealed].sort((left, right) => right.from - left.from)) {
      const text = tr.doc.textBetween(region.from, region.to, undefined, ATOM_TEXT);
      tr.replaceWith(region.from, region.to, parseInline(editor, text));
    }
  }
  tr.setMeta(sourceKey, []).setMeta("addToHistory", false);
  return tr.docChanged ? tr : null;
}

/** Replays `edit` after the collapse, so the history records the reveal with the edit. */
function rebaseEdit(tr: Transaction, collapse: Transaction, edit: Transaction): Transaction {
  for (let index = collapse.steps.length - 1; index >= 0; index--) {
    tr.step(collapse.steps[index]!.invert(collapse.docs[index]!));
  }
  for (const step of edit.steps) tr.step(step);
  tr.setSelection(edit.selection.map(tr.doc, StepMap.empty)).setTime(edit.time);
  if (edit.storedMarksSet) tr.setStoredMarks(edit.storedMarks);
  if (edit.scrolledIntoView) tr.scrollIntoView();
  return tr;
}

/**
 * Replays the edit a request carries after the source plugin appended its collapse, in the request's
 * one view update so an IME keeps its preedit. History ignores what is appended to an unrecorded
 * transaction, so the request itself records nothing.
 */
const replayPlugin = new Plugin({
  key: replayKey,
  appendTransaction(transactions, _oldState, state) {
    const edit = transactions[0]?.getMeta(replayKey) as Transaction | undefined;
    const collapse = transactions[1];
    // Appended transactions otherwise join the previous undo event.
    return edit && collapse ? closeHistory(rebaseEdit(state.tr, collapse, edit)) : null;
  },
});

function sourcePlugin(editor: Editor, type: MarkType): Plugin<SourceState> {
  let view: EditorView | null = null;
  return new Plugin<SourceState>({
    key: sourceKey,
    view(editorView) {
      view = editorView;
      return {
        destroy() {
          view = null;
        },
      };
    },
    state: {
      init: () => ({ detached: false, revealed: [] }),
      apply: (tr, old, _oldState, state) => {
        const history = isHistoryTransaction(tr);
        const detached = history || (old.detached && !(tr.docChanged && tr.getMeta("addToHistory") !== false));
        const own = tr.getMeta(sourceKey) as TextRange[] | undefined;
        const revealed =
          !detached || history
            ? []
            : (own ?? (tr.docChanged ? old.revealed.map((range) => mapRange(tr.mapping, range)) : old.revealed));
        return { detached, revealed };
      },
    },
    appendTransaction(transactions, _oldState, state) {
      if (transactions[0]?.getMeta(replayKey)) {
        return collapseRevealed(editor, state, sourceKey.getState(state)?.revealed ?? []);
      }
      // Rewriting text mid-composition would break the IME's preedit.
      if (view?.composing) return null;
      if (transactions.some((tr) => isHistoryTransaction(tr) || tr.getMeta(sourceKey))) return null;
      if (!transactions.some((tr) => tr.docChanged || tr.selectionSet)) return null;
      const source = sourceKey.getState(state);
      if (source?.detached) return normalizeDetached(editor, state, type, source.revealed);
      const tr = normalizeSource(editor, state, type, transactions.some((item) => item.docChanged));
      // With nothing to undo, a recorded rewrite would only add a no-op undo.
      if (tr && undoDepth(state) === 0) tr.setMeta("addToHistory", false);
      return tr;
    },
  });
}

/** Keeps source `normalizeDetached` showed out of what undo, redo and edits see. */
const SourceHistoryExtension = Extension.create({
  name: "composerSourceHistory",
  // Runs after undo grouping, so a rebased edit keeps the grouping chosen for it.
  priority: 1,
  dispatchTransaction({ transaction, next }) {
    const { editor } = this;
    const revealed = sourceKey.getState(editor.state)?.revealed ?? [];
    if (isHistoryTransaction(transaction)) {
      if (revealed.length === 0) {
        next(transaction);
        return;
      }
      const undoing = redoDepth(editor.state.apply(transaction)) > redoDepth(editor.state);
      next(collapseRevealed(editor, editor.state, revealed) ?? editor.state.tr);
      (undoing ? undo : redo)(editor.state, next);
      return;
    }
    const recordedEdit =
      transaction.docChanged &&
      transaction.getMeta("addToHistory") !== false &&
      transaction.getMeta(sourceKey) === undefined &&
      transaction.getMeta(replayKey) === undefined;
    if (revealed.length > 0 && recordedEdit) {
      next(editor.state.tr.setMeta(replayKey, transaction));
      return;
    }
    next(transaction);
  },
});

export const ComposerMarkdownSource = Mark.create({
  name: SOURCE_MARK,
  // Its shortcuts run ahead of the style marks' own.
  priority: 1001,
  inclusive: false,
  parseHTML() {
    return [{ tag: "span.composer-source" }];
  },
  renderHTML() {
    return ["span", { class: "composer-source" }, 0];
  },
  addKeyboardShortcuts() {
    // Shown markers are plain text, so toggling a style there would wrap them in another style.
    // Parse the source first, then toggle the mark on the parsed result.
    const toggle = (name: StyleMark) => () => {
      const { state } = this.editor;
      const markType = state.schema.marks[name];
      if (!markType || !sourceRanges(state.doc, this.type).some((range) => touches(state.selection, range))) {
        return false;
      }
      const tr = state.tr;
      collapseRegions(tr, this.editor, this.type, () => false);
      const { from, to, empty } = tr.selection;
      const marks = tr.storedMarks ?? tr.selection.$from.marks();
      const active = empty ? Boolean(markType.isInSet(marks)) : tr.doc.rangeHasMark(from, to, markType);
      if (empty) tr.setStoredMarks(active ? markType.removeFromSet(marks) : marks.concat(markType.create()));
      else if (active) tr.removeMark(from, to, markType);
      else tr.addMark(from, to, markType.create());
      this.editor.view.dispatch(tr);
      return true;
    };
    return {
      "Mod-b": toggle("bold"),
      "Mod-B": toggle("bold"),
      "Mod-i": toggle("italic"),
      "Mod-I": toggle("italic"),
      "Mod-Shift-s": toggle("strike"),
      "Mod-e": toggle("code"),
    };
  },
  addExtensions() {
    return [SourceHistoryExtension];
  },
  addProseMirrorPlugins() {
    return [sourcePlugin(this.editor, this.type), replayPlugin];
  },
});
