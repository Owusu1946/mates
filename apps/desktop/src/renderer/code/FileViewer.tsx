import { File } from "@pierre/diffs/react";
import type { ProjectFile } from "@muse-clone/code-core/files";
import { useState } from "react";
import { MarkdownText } from "../chat/MarkdownText.tsx";
import { PanelBoundary } from "../components/PanelBoundary.tsx";
import { Button } from "../components/ui/Button.tsx";
import { Icon } from "../components/ui/Icon.tsx";
import { useProjectFile } from "../remote/codeFiles.ts";
import { useAppearance } from "../theme/appearance.ts";
import { SURFACE_CSS } from "./DiffPanel.tsx";
import { DiffWorkerPool } from "./DiffWorkerPool.tsx";
import { fileName, fileSize } from "./filesTree.logic.ts";

type FileViewerProps = {
  projectId: string;
  file: ProjectFile;
  wrap: boolean;
  onDownload: (path: string) => Promise<void>;
};

/**
 * One file of a project, as T3 Code's file preview shows it: code highlighted (with the diff's own
 * highlighter and look), Markdown rendered, an image as itself, and anything else (or too big to
 * show) as its name and size with a download.
 */
export function FileViewer({ projectId, file, wrap, onDownload }: FileViewerProps) {
  const { dark } = useAppearance();
  const state = useProjectFile(projectId, file);

  if (!state) return <p className="m-auto text-xs text-ink-soft">Opening {fileName(file.path)}…</p>;
  if ("error" in state) return <Unshown file={file} reason={state.error} onDownload={onDownload} />;
  const { opened } = state;
  if (opened.kind === "other") return <Unshown file={file} reason="This kind of file can’t be shown here." onDownload={onDownload} />;
  if (opened.kind === "image")
    return (
      <div className="flex min-h-0 flex-1 items-center justify-center overflow-auto p-6">
        <img src={opened.url} alt={file.path} className="max-h-full max-w-full rounded-md object-contain" />
      </div>
    );
  if (opened.kind === "markdown")
    return (
      <div className="min-h-0 flex-1 overflow-auto px-5 py-4 text-sm select-text">
        <MarkdownText text={opened.text} />
      </div>
    );
  return (
    <div className="min-h-0 flex-1 overflow-auto select-text">
      <PanelBoundary fallback={<pre className="p-3 font-mono text-2xs whitespace-pre-wrap">{opened.text}</pre>}>
        <DiffWorkerPool>
          <File file={{ name: file.path, contents: opened.text, cacheKey: `${projectId}:${file.path}:${file.size}` }} options={{ overflow: wrap ? "wrap" : "scroll", themeType: dark ? "dark" : "light", unsafeCSS: SURFACE_CSS }} />
        </DiffWorkerPool>
      </PanelBoundary>
    </div>
  );
}

/** A file not shown here: what it is, why, and the way to get it. */
function Unshown({ file, reason, onDownload }: { file: ProjectFile; reason: string; onDownload: (path: string) => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  return (
    <div className="m-auto flex max-w-64 flex-col items-center gap-2 text-center">
      <Icon name="file" size={20} className="text-ink-soft" />
      <p className="text-sm font-medium break-all">{fileName(file.path)}</p>
      <p className="text-xs text-ink-soft">
        {fileSize(file.size)} · {reason}
      </p>
      <Button
        variant="outline"
        size="sm"
        icon="download"
        loading={busy}
        onClick={() => {
          setBusy(true);
          void onDownload(file.path).finally(() => setBusy(false));
        }}
      >
        Download this file
      </Button>
    </div>
  );
}
