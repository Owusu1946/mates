import { ScrollView } from "react-native";
import { ComposerAttachmentChip } from "./attachment-views";
import { type ChatPalette } from "./chat-colors";
import type { ComposerAttachments } from "./use-composer-attachments";

export function ComposerAttachmentStrip({
  model,
  colors,
}: {
  model: ComposerAttachments;
  colors: ChatPalette;
}) {
  const { attachments, uploads } = model;
  return (
    <>
      {(attachments.length > 0 || uploads.length > 0) && (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ gap: 4, paddingHorizontal: 2 }}
        >
          {attachments.map((attachment) => (
            <ComposerAttachmentChip
              key={attachment.id}
              id={attachment.id}
              name={attachment.name}
              image={attachment.type === "image"}
              colors={colors}
              onRemove={() => model.removeAttachment(attachment.id)}
            />
          ))}
          {uploads.map((upload) => (
            <ComposerAttachmentChip
              key={upload.key}
              uri={upload.uri}
              name={upload.name}
              image={upload.image}
              uploading
              colors={colors}
            />
          ))}
        </ScrollView>
      )}
    </>
  );
}
