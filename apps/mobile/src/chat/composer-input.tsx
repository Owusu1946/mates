import { useAui, useAuiState } from "@assistant-ui/react-native";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Platform, StyleSheet, TextInput, type TextInputProps } from "react-native";
import { preserveMentionIds, visibleMentionText } from "./mention-choices";

export function ComposerTextInput({ onSubmitWeb, concealMentionIds = false, ...props }: Omit<TextInputProps, "value" | "onChangeText"> & { onSubmitWeb?: () => void; concealMentionIds?: boolean }) {
  const aui = useAui();
  const storeText = useAuiState((state) => state.composer.text);
  const [text, setText] = useState(concealMentionIds ? visibleMentionText(storeText) : storeText);
  const displayedText = useRef(text);
  const rawText = useRef(storeText);
  const pending = useRef<string[]>([]);

  const flatStyle = useMemo(() => StyleSheet.flatten(props.style) ?? {}, [props.style]);
  const minHeight = (flatStyle.minHeight as number) ?? 0;
  const maxHeight = (flatStyle.maxHeight as number) ?? Infinity;
  const [contentHeight, setContentHeight] = useState(minHeight);

  useEffect(() => {
    const echo = pending.current.indexOf(storeText);
    if (echo >= 0) {
      pending.current.splice(0, echo + 1);
      return;
    }
    pending.current = [];
    rawText.current = storeText;
    const next = concealMentionIds ? visibleMentionText(storeText) : storeText;
    if (next.length < displayedText.current.length) setContentHeight(minHeight);
    displayedText.current = next;
    setText(next);
  }, [storeText, minHeight, concealMentionIds]);

  const onChangeText = useCallback(
    (value: string) => {
      if (value.length < displayedText.current.length) setContentHeight(minHeight);
      displayedText.current = value;
      setText(value);
      const raw = concealMentionIds ? preserveMentionIds(rawText.current, value) : value;
      rawText.current = raw;
      pending.current.push(raw);
      aui.composer.setText(raw);
    },
    [aui, concealMentionIds, minHeight],
  );

  return (
    <TextInput
      {...props}
      value={text}
      onChangeText={onChangeText}
      onContentSizeChange={(e) => {
        props.onContentSizeChange?.(e);
        const h = displayedText.current
          ? Math.min(Math.max(e.nativeEvent.contentSize.height, minHeight), maxHeight)
          : minHeight;
        setContentHeight(h);
      }}
      style={[props.style, { height: Math.max(contentHeight, minHeight) }]}
      onKeyPress={(event) => {
        props.onKeyPress?.(event);
        const native = event.nativeEvent as { key: string; shiftKey?: boolean; isComposing?: boolean };
        if (Platform.OS === "web" && onSubmitWeb && native.key === "Enter" && !native.shiftKey && !native.isComposing) {
          event.preventDefault();
          onSubmitWeb();
        }
      }}
    />
  );
}
