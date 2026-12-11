import { useAui, useAuiState } from "@assistant-ui/react-native";
import { useState } from "react";
import { Alert } from "react-native";
import * as DocumentPicker from "expo-document-picker";
import * as ImagePicker from "expo-image-picker";
import { useAuth } from "@clerk/expo";
import * as Haptics from "expo-haptics";
import {
  DOCUMENT_TYPES,
  MAX_ATTACHMENTS,
  prepareImage,
  uploadAttachment,
  type UploadSource,
} from "./attachments";

export function useComposerAttachments() {
  const aui = useAui();
  const { getToken } = useAuth();
  const attachments = useAuiState((state) => state.composer.attachments);
  const [uploads, setUploads] = useState<
    { key: string; uri?: string; name: string; image: boolean }[]
  >([]);
  const slots = MAX_ATTACHMENTS - attachments.length - uploads.length;
  const attach = async (
    prepare: () => Promise<UploadSource>,
    item: { uri?: string; name: string; image: boolean },
  ) => {
    const key = `${Date.now()}-${Math.random()}`;
    setUploads((current) => [...current, { key, ...item }]);
    try {
      const uploaded = await uploadAttachment(await prepare(), getToken);
      await aui.composer.addAttachment({
        id: uploaded.id,
        name: uploaded.name,
        type: uploaded.contentType.startsWith("image/") ? "image" : "document",
        contentType: uploaded.contentType,
        content: [{ type: "text", text: `[Attached ${uploaded.name}]` }],
      });
    } catch (cause) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
      Alert.alert("Couldn’t attach", cause instanceof Error ? cause.message : "Try again.");
    } finally {
      setUploads((current) => current.filter((upload) => upload.key !== key));
    }
  };

  const limitReached = () => {
    Alert.alert("Attachment limit", `You can attach up to ${MAX_ATTACHMENTS} files to a message.`);
  };

  const attachPhotos = (uris: string[]) => {
    if (slots <= 0) return limitReached();
    for (const uri of uris.slice(0, slots))
      void attach(() => prepareImage(uri), { uri, name: "Photo", image: true });
  };

  const pickPhotos = async () => {
    if (slots <= 0) return limitReached();
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["images"],
        allowsMultipleSelection: true,
        selectionLimit: slots,
        quality: 1,
      });
      if (!result.canceled) attachPhotos(result.assets.map((asset) => asset.uri));
    } catch {
      Alert.alert("Couldn’t open photos", "Try again.");
    }
  };

  const pickDocuments = async () => {
    if (slots <= 0) return limitReached();
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: DOCUMENT_TYPES,
        multiple: true,
        copyToCacheDirectory: true,
      });
      if (result.canceled) return;
      for (const asset of result.assets.slice(0, slots)) {
        void attach(
          async () => ({
            uri: asset.uri,
            name: asset.name,
            contentType: asset.mimeType ?? "application/octet-stream",
            size: asset.size,
          }),
          { name: asset.name, image: false },
        );
      }
    } catch {
      Alert.alert("Couldn’t open files", "Try again.");
    }
  };

  const handleCameraCapture = (photo: { uri: string }) => attachPhotos([photo.uri]);

  const removeAttachment = (id: string) => void aui.composer.attachment({ id }).remove();
  return { attachments, uploads, pickPhotos, pickDocuments, handleCameraCapture, removeAttachment };
}

export type ComposerAttachments = ReturnType<typeof useComposerAttachments>;
