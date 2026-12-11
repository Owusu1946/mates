import { Extension } from "@tiptap/react";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";

const placeholderKey = new PluginKey("composerPlaceholder");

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
