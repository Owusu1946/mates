import { buildAppDocument } from "@muse-clone/pages";
import { usePageDraft } from "../../remote/pages.ts";

const DRAFT_ACCENT = { light: "#007aff", dark: "#0a84ff" };

export function PageDraft({ draftId, title, height }: { draftId: string; title: string; height?: number }) {
  const draft = usePageDraft(draftId).data;
  const doc = draft?.html ? buildAppDocument(draft.html, { accent: DRAFT_ACCENT }) : null;
  return (
    <div className="relative w-full overflow-hidden rounded-xl border border-line bg-soft" style={{ height: Math.max(220, Math.min(height ?? 420, 560)) }}>
      <div className="absolute inset-x-0 top-0 z-10 h-0.5 overflow-hidden">
        <span className="absolute inset-y-0 w-1/3 animate-[page-load_1.1s_ease-in-out_infinite] bg-brand" />
      </div>
      {doc ? (
        <iframe title={`${title}, being built`} srcDoc={doc} sandbox="" className="block size-full border-0 bg-transparent" />
      ) : (
        <div className="flex size-full flex-col gap-3 p-5" aria-hidden="true">
          <span className="h-7 w-2/5 animate-pulse rounded-md bg-hover-fill" />
          <span className="h-24 w-full animate-pulse rounded-xl bg-hover-fill" />
          <span className="h-11 w-full animate-pulse rounded-xl bg-hover-fill" />
        </div>
      )}
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-canvas to-transparent" />
      <p className="absolute bottom-2.5 left-3.5 z-10 text-xs text-ink-soft">
        <span className="live-shine">Building {title}…</span>
      </p>
    </div>
  );
}
