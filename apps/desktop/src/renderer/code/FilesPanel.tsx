import { Collapsible } from "@base-ui/react/collapsible";
import type { ProjectFile } from "@muse-clone/code-core/files";
import { useEffect, useMemo, useRef, useState } from "react";
import { Button } from "../components/ui/Button.tsx";
import { Icon } from "../components/ui/Icon.tsx";
import { cn } from "../lib/utils.ts";
import { useFileDownloads, useProjectFiles } from "../remote/codeFiles.ts";
import { FileViewer } from "./FileViewer.tsx";
import { buildFilesTree, type FileNode } from "./filesTree.logic.ts";

type FilesPanelProps = {
  projectId: string;
  /** The panel is showing: only then are the files asked for. */
  open: boolean;
  /** The run finished: its files were just kept, so the list is read again. */
  runDone: boolean;
  wrap: boolean;
};

/** Below this width the tree and the file take turns, with a way back to the tree. */
const SIDE_BY_SIDE = 520;

const rowClass =
  "group flex h-7 w-full items-center gap-2 rounded-full pe-2 text-left outline-none transition-colors hover:bg-hover-fill focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand";

/**
 * A cloud project's files, as its last run left them (T3 Code's file explorer, beside the diff):
 * a tree you can search by name, the file you pick, and the whole project to download.
 */
export function FilesPanel({ projectId, open, runDone, wrap }: FilesPanelProps) {
  const files = useProjectFiles(projectId, open);
  const downloads = useFileDownloads(projectId);
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState<ProjectFile | null>(null);
  const [closed, setClosed] = useState<string[]>([]);
  const [problem, setProblem] = useState<string | null>(null);
  const [downloading, setDownloading] = useState(false);
  const [narrow, setNarrow] = useState(false);
  const host = useRef<HTMLDivElement>(null);

  // A finished run kept the project's files afresh.
  const { reload } = files;
  useEffect(() => {
    if (runDone) void reload();
  }, [runDone, reload]);
  useEffect(() => {
    setPicked(null);
    setQuery("");
  }, [projectId]);
  useEffect(() => {
    const element = host.current;
    if (!element) return;
    const observer = new ResizeObserver(() => setNarrow(element.clientWidth < SIDE_BY_SIDE));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const list = files.data?.files ?? null;
  const tree = useMemo(() => (list ? buildFilesTree(list, query) : []), [list, query]);
  const searching = query.trim().length > 0;

  const attempt = async (work: () => Promise<void>) => {
    setProblem(null);
    try {
      await work();
    } catch (error) {
      setProblem(error instanceof Error ? error.message : "That didn’t work. Try again.");
    }
  };
  const downloadProject = () => {
    setDownloading(true);
    void attempt(downloads.project).finally(() => setDownloading(false));
  };

  const renderNode = (node: FileNode, depth: number) => {
    const indent = { paddingInlineStart: `${0.5 + depth * 0.875}rem` };
    if (node.kind === "file") {
      const file = { path: node.path, size: node.size };
      return (
        <button key={node.path} type="button" className={cn(rowClass, picked?.path === node.path && "bg-hover-fill text-ink")} style={indent} onClick={() => setPicked(file)} aria-current={picked?.path === node.path || undefined}>
          <Icon name="file" size={14} className="shrink-0 text-ink-soft opacity-75" />
          <span className="min-w-0 flex-1 truncate font-mono text-2xs text-ink/90">{node.name}</span>
        </button>
      );
    }
    // While searching, every folder with a match is open.
    const isOpen = searching || !closed.includes(node.path);
    return (
      <Collapsible.Root key={node.path} open={isOpen} onOpenChange={(next) => setClosed((paths) => (next ? paths.filter((path) => path !== node.path) : [...paths, node.path]))}>
        <Collapsible.Trigger className={rowClass} style={indent}>
          <Icon name="folder" size={14} className="shrink-0 text-ink-soft opacity-75" />
          <span className="min-w-0 flex-1 truncate font-mono text-2xs text-ink-soft group-hover:text-ink/90">{node.name}</span>
          {!isOpen && <span className="text-2xs text-ink-soft tabular-nums">{node.files}</span>}
        </Collapsible.Trigger>
        <Collapsible.Panel className="motion-disclosure" inert={!isOpen}>
          {node.children.map((child) => renderNode(child, depth + 1))}
        </Collapsible.Panel>
      </Collapsible.Root>
    );
  };

  const takenAt = files.data?.takenAt ? new Date(files.data.takenAt).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : null;
  const showTree = !narrow || !picked;
  const showFile = !narrow || picked;

  return (
    <div ref={host} className="flex min-h-0 flex-1 flex-col">
      <div className="flex h-9 shrink-0 items-center gap-2 border-b border-line px-3">
        {narrow && picked ? (
          <Button variant="ghost-muted" size="xs" icon="arrowLeft" onClick={() => setPicked(null)}>
            Files
          </Button>
        ) : (
          <label className="flex min-w-0 flex-1 items-center gap-1.5 text-ink-soft">
            <Icon name="search" size={13} className="shrink-0" />
            <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Find a file" aria-label="Find a file by name" className="min-w-0 flex-1 bg-transparent text-xs text-ink outline-none placeholder:text-ink-soft" />
          </label>
        )}
        {narrow && picked && <span className="min-w-0 flex-1 truncate font-mono text-2xs text-ink-soft">{picked.path}</span>}
        {takenAt && !(narrow && picked) && <span className="shrink-0 text-2xs text-ink-soft" title="The project's files as its last run left them">As of {takenAt}</span>}
        {list && (
          <Button variant="ghost-muted" size="icon-xs" icon="retry" aria-label="Read the files again" disabled={files.refreshing} onClick={() => void attempt(files.refresh)} />
        )}
        {files.data?.hasArchive && (
          <Button variant="outline" size="xs" icon="download" loading={downloading} onClick={downloadProject}>
            Download
          </Button>
        )}
      </div>
      {problem && <p className="shrink-0 border-b border-line px-3 py-2 text-2xs text-danger-ink">{problem}</p>}

      {files.loading ? (
        <p className="m-auto text-xs text-ink-soft">Loading the files…</p>
      ) : files.error && !files.data ? (
        <p className="m-auto max-w-60 text-center text-xs text-ink-soft">{files.error}</p>
      ) : !list ? (
        <div className="m-auto flex max-w-64 flex-col items-center gap-3 text-center">
          <p className="text-sm text-ink-soft">The project’s files show here after its next build.</p>
          <Button variant="outline" size="sm" icon="folder" loading={files.refreshing} onClick={() => void attempt(files.refresh)}>
            Get the files now
          </Button>
        </div>
      ) : (
        <div className="flex min-h-0 flex-1">
          {showTree && (
            <nav aria-label="Project files" className={cn("min-h-0 overflow-auto px-1 py-1.5", narrow ? "flex-1" : "w-56 shrink-0 border-e border-line")}>
              {tree.length ? tree.map((node) => renderNode(node, 0)) : <p className="px-2 py-3 text-xs text-ink-soft">{searching ? "No file by that name." : "This project has no files yet."}</p>}
              {!files.data?.hasArchive && <p className="px-2 py-3 text-2xs text-ink-soft">This project is too big to keep a copy of its files, so only their names are here.</p>}
            </nav>
          )}
          {showFile && (
            <div className="flex min-h-0 min-w-0 flex-1 flex-col">
              {picked ? (
                <>
                  {!narrow && <div className="flex h-8 shrink-0 items-center border-b border-line px-3 font-mono text-2xs text-ink-soft"><span className="truncate">{picked.path}</span></div>}
                  <FileViewer key={picked.path} projectId={projectId} file={picked} wrap={wrap} onDownload={downloads.file} />
                </>
              ) : (
                <p className="m-auto px-6 text-center text-xs text-ink-soft">Pick a file to see it{list.length ? `, or find one of ${list.length} by name` : ""}.</p>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

