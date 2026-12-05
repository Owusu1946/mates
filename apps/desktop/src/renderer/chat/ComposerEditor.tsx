import { useEffect, useImperativeHandle, useRef, type Ref } from "react";
import { EditorContent, useEditor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { Markdown } from "@tiptap/markdown";
import { ComposerMarkdownSource, composerMarkdown } from "./composerMarkdownSource.ts";
import { ComposerPlaceholder } from "./composerPlaceholder.ts";

export type ComposerEditorHandle = {
  focus: () => void;
  focusEnd: () => void;
  removeMention: (length: number) => void;
  /** Whether Enter edits here (continues a list item, starts a line in code) rather than sending. */
  ownsEnter: () => boolean;
};

type Props = {
  ref?: Ref<ComposerEditorHandle>;
  draft: string;
  placeholder: string;
  onDraft: (text: string) => void;
  onBeforeCaret: (text: string) => void;
  onKeyDown: (event: KeyboardEvent) => void;
  onPasteFiles: (files: File[]) => void;
  canAttach: boolean;
  disabled: boolean;
  menuOpen: boolean;
};

/** Rich editing stays local; persisted drafts and outgoing messages remain Markdown. */
export function ComposerEditor({ ref, draft, placeholder, onDraft, onBeforeCaret, onKeyDown, onPasteFiles, canAttach, menuOpen, disabled }: Props) {
  // Read when the editor draws its placeholder, so a new mate's name doesn't rebuild the editor.
  const placeholderText = useRef(placeholder);
  const editor = useEditor({
    extensions: [StarterKit.configure({ underline: false, link: { openOnClick: false } }), Markdown, ComposerMarkdownSource, ComposerPlaceholder(() => placeholderText.current)],
    editable: !disabled,
    content: draft,
    contentType: "markdown",
    editorProps: {
      attributes: {
        role: "textbox",
        "aria-multiline": "true",
        "aria-label": placeholder,
        "data-focus-area": "composer",
        class: "min-h-8 max-h-[min(12.5rem,calc(var(--composer-viewport-height,17rem)_-_8rem))] overflow-y-auto px-4 pt-3 pb-1 leading-5 outline-none whitespace-pre-wrap break-words [&_p]:min-h-5 [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:list-decimal [&_ol]:pl-5 [&_blockquote]:border-l-2 [&_blockquote]:border-line [&_blockquote]:pl-3 [&_pre]:rounded-lg [&_pre]:bg-soft [&_pre]:p-3 [&_code]:font-mono [&_code]:text-sm [&_h1]:text-xl [&_h2]:text-lg [&_h3]:font-semibold [&_a]:underline",
      },
      handleKeyDown: (_view, event) => {
        onKeyDown(event);
        return event.defaultPrevented;
      },
      handlePaste: (_view, event) => {
        if (!canAttach || disabled || !event.clipboardData) return false;
        const items = [...event.clipboardData.items].flatMap((item) => {
          const file = item.kind === "file" ? item.getAsFile() : null;
          return file ? [file] : [];
        });
        const files = items.length ? items : [...event.clipboardData.files];
        if (!files.length) return false;
        onPasteFiles(files);
        // Mixed clipboard payloads retain their text as well as the attachment.
        if (event.clipboardData.getData("text/plain")) return false;
        event.preventDefault();
        return true;
      },
    },
    onUpdate: ({ editor }) => onDraft(editor.isEmpty ? "" : composerMarkdown(editor)),
    onSelectionUpdate: ({ editor }) => {
      const { $from } = editor.state.selection;
      onBeforeCaret($from.parent.textBetween(0, $from.parentOffset, "\n", "\ufffc"));
    },
  });

  useEffect(() => {
    editor?.setEditable(!disabled);
  }, [editor, disabled]);

  useEffect(() => {
    if (editor && (editor.isEmpty ? "" : composerMarkdown(editor)) !== draft) {
      editor.commands.setContent(draft, { contentType: "markdown", emitUpdate: false });
    }
  }, [editor, draft]);

  useEffect(() => {
    editor?.setOptions({ editorProps: { ...editor.options.editorProps, attributes: { ...editor.options.editorProps.attributes, "aria-expanded": String(menuOpen), "aria-label": placeholder } } });
  }, [editor, menuOpen, placeholder]);

  // The placeholder is a decoration, so an update with no steps redraws it with the new text.
  useEffect(() => {
    if (placeholderText.current === placeholder) return;
    placeholderText.current = placeholder;
    editor?.view.dispatch(editor.state.tr);
  }, [editor, placeholder]);

  // The idle-surface typing handler can hand the first character to either editor implementation.
  useEffect(() => {
    if (!editor) return;
    const element = editor.view.dom;
    const type = (event: Event) => {
      if (event instanceof CustomEvent && typeof event.detail === "string") {
        editor.chain().focus("end").insertContent({ type: "text", text: event.detail }).run();
      }
    };
    element.addEventListener("composer-type", type);
    return () => element.removeEventListener("composer-type", type);
  }, [editor]);

  useImperativeHandle(ref, () => ({
    focus: () => { editor?.commands.focus(); },
    focusEnd: () => { editor?.commands.focus("end"); },
    removeMention: (length) => {
      if (!editor) return;
      const { from } = editor.state.selection;
      editor.chain().focus().deleteRange({ from: from - length, to: from }).run();
      onBeforeCaret("");
    },
    ownsEnter: () => Boolean(editor && (editor.isActive("listItem") || editor.isActive("codeBlock"))),
  }), [editor, onBeforeCaret]);

  return (
    <div className="relative">
      <EditorContent editor={editor} />
    </div>
  );
}
