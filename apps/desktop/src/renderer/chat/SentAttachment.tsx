import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useAuth } from "../auth/account.ts";
import { Dialog } from "../components/ui/Dialog.tsx";
import { Icon } from "../components/ui/Icon.tsx";
import { apiFetch } from "../lib/api.ts";

/**
 * Something you sent with a message (a pasted image, your screen from the summon bar), shown from
 * the API (GET /v1/attachments/:id): an image as a picture you can open full size, anything else as
 * a file chip. An attachment never changes, so it's fetched once and kept for the session.
 */
export function SentAttachment({ id }: { id: string }) {
  const { userId, getToken } = useAuth();
  const [open, setOpen] = useState(false);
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
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} aria-label="Open the image you sent" className="block overflow-hidden rounded-xl border border-line outline-none focus-visible:ring-2 focus-visible:ring-brand">
        <img src={file.url} alt="What you sent" className="block max-h-44 max-w-64 object-cover" />
      </button>
      {open && (
        <Dialog open onOpenChange={(next) => !next && setOpen(false)} title="What you sent" className="w-[min(72rem,calc(100vw-2.5rem))]">
          <img src={file.url} alt="What you sent, full size" className="max-h-[75dvh] w-full rounded-lg object-contain" />
        </Dialog>
      )}
    </>
  );
}
