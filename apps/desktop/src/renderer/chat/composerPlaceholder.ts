/**
 * The composer's placeholder, drawn by the editor so it appears and disappears in the same DOM update
 * as the text. Drawn by React instead, it could be painted a frame before the draft reached React,
 * which left it sitting on top of the first typed character.
 */
import { Extension } from "@tiptap/react";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";

const placeholderKey = new PluginKey("composerPlaceholder");

/** `ComposerPlaceholder(() => "Message Kofi")` marks the empty first block, styled in styles.css. */
export const ComposerPlaceholder = (text: () => string) =>
  Extension.create({
    name: "composerPlaceholder",
    addProseMirrorPlugins() {
      return [
        new Plugin({
          key: placeholderKey,
          props: {
            decorations(state) {
              const { doc } = state;
              const first = doc.firstChild;
              if (doc.childCount !== 1 || !first?.isTextblock || first.content.size > 0) return null;
              return DecorationSet.create(doc, [
                Decoration.node(0, first.nodeSize, { class: "composer-empty", "data-placeholder": text() }),
              ]);
            },
          },
        }),
      ];
    },
  });
