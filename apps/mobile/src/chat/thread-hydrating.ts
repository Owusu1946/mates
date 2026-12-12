/** Avoid flashing the new-chat empty shell while history is still loading. */
export function shouldShowThreadHydrating({
  isEmpty,
  threadLoading,
  screenLoading,
  hasInboxPreview,
}: {
  isEmpty: boolean;
  threadLoading: boolean;
  screenLoading: boolean;
  hasInboxPreview: boolean;
}) {
  if (!isEmpty) return false;
  if (threadLoading || screenLoading) return true;
  return hasInboxPreview;
}