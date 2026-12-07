import { WorkerPoolContext } from "@pierre/diffs/react";
import { WorkerPoolManager } from "@pierre/diffs/worker";
import DiffsWorker from "@pierre/diffs/worker/worker.js?worker";
import { useEffect, useState, type ReactNode } from "react";


const IDLE_TTL_MS = 30_000;
const poolSize = () => Math.max(2, Math.min(6, Math.floor((navigator.hardwareConcurrency || 4) / 2)));

let shared: { pool: WorkerPoolManager; consumers: number; idle: ReturnType<typeof setTimeout> | undefined } | undefined;

function ensure() {
  shared ??= {
    pool: new WorkerPoolManager({ workerFactory: () => new DiffsWorker(), poolSize: poolSize() }, { theme: { dark: "pierre-dark", light: "pierre-light" } }),
    consumers: 0,
    idle: undefined,
  };
  return shared;
}

function acquire() {
  const pool = ensure();
  clearTimeout(pool.idle);
  pool.consumers++;
}

function release() {
  if (!shared) return;
  shared.consumers--;
  if (shared.consumers > 0) return;
  shared.idle = setTimeout(() => {
    shared?.pool.terminate();
    shared = undefined;
  }, IDLE_TTL_MS);
}

export function DiffWorkerPool({ children }: { children: ReactNode }) {
  const [pool] = useState(() => ensure().pool);
  useEffect(() => {
    acquire();
    return release;
  }, []);
  return <WorkerPoolContext value={pool}>{children}</WorkerPoolContext>;
}
