import { useQuery } from "@tanstack/react-query";
import { useAuth } from "../auth/account.ts";
import { Icon } from "../components/ui/Icon.tsx";
import { apiFetch } from "../lib/api.ts";
import { ImagePreview } from "./ImagePreview.tsx";

/**
 * Something you sent with a message (a pasted image, your screen from the summon bar), shown from
 * the API (GET /v1/attachments/:id): an image as a picture you can open full size, anything else as
 * a file chip. An attachment never changes, so it's fetched once and kept for the session.
 */
export function SentAttachment({ id }: { id: string }) {
  const { userId, getToken } = useAuth();
  const file = useQuery({
    queryKey: ["attachment", userId, id],
    queryFn: async ({ signal }) => {
      const response = await apiFetch(() => getToken(), `/v1/attachments/${encodeURIComponent(id)}`, { signal });
      if (!response.ok) throw new Error("Couldn’t load it.");
      const blob = await response.blob();
      return { url: URL.createObjectURL(blob), image: blob.type.startsWith("image/") };
    },
    enabled: Boolean(userId),
    staleTime: Infinity,
    gcTime: 30 * 60_000,
  }).data;

  if (!file) return <span className="block size-24 animate-pulse rounded-xl bg-hover-fill" aria-label="Loading what you sent" />;
  if (!file.image)
    return (
      <a href={file.url} download className="flex h-8 max-w-56 items-center gap-1.5 rounded-lg border border-line bg-raised px-2 text-xs">
        <Icon name="file" size={14} className="text-ink-soft" />
        <span className="truncate">Attachment</span>
      </a>
    );
  return <ImagePreview src={file.url} />;
}
