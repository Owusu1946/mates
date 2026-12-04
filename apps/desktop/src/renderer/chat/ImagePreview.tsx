import { useState } from "react";
import { Dialog } from "../components/ui/Dialog.tsx";
import { cn } from "../lib/utils.ts";

/** Images stay as thumbnails, with a full-size preview on click and no filename in the UI. */
export function ImagePreview({ src, compact = false }: { src: string; compact?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} aria-label="Preview image" className="block overflow-hidden rounded-xl border border-line outline-none focus-visible:ring-2 focus-visible:ring-brand">
        <img src={src} alt="Attached image" className={cn("block object-cover", compact ? "size-16" : "max-h-44 max-w-64")} />
      </button>
      {open && (
        <Dialog open onOpenChange={setOpen} title="Image preview" className="w-[min(72rem,calc(100vw-2.5rem))]">
          <img src={src} alt="Attached image, full size" className="max-h-[75dvh] w-full rounded-lg object-contain" />
        </Dialog>
      )}
    </>
  );
}
