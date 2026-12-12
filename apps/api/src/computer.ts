import { ModalClient, type Sandbox } from "modal";
import { scrub } from "@muse-clone/code-core";

export const WORKDIR = "/work/repo";
/** Where a project's own volume is mounted; the project is a folder inside it. */
export const PROJECTS_ROOT = "/work/projects";
const APP_NAME = "mates-computer";
export const TOOLCHAIN = { opencode: "1.19.5", pnpm: "12.21.0", yarn: "4.18.1", bun: "1.4.4", playwright: "1.65.2" } as const;

const IMAGE_COMMANDS = [
  "RUN apt-get update && apt-get install -y --no-install-recommends git ca-certificates python3 python3-pip ripgrep && rm -rf /var/lib/apt/lists/*",
  `RUN corepack enable && corepack prepare pnpm@${TOOLCHAIN.pnpm} --activate && corepack prepare yarn@${TOOLCHAIN.yarn} --activate`,
  `RUN npm install -g bun@${TOOLCHAIN.bun} opencode-ai@${TOOLCHAIN.opencode}`,
  "RUN git config --system init.defaultBranch main && git config --system advice.detachedHead false",
  // The mate's browser beside a running app (preview-browser.ts): Playwright and its Chromium.
  `RUN npm install -g playwright@${TOOLCHAIN.playwright} && npx -y playwright@${TOOLCHAIN.playwright} install --with-deps chromium`,
];

let client: ModalClient | undefined;
const modal = () => (client ??= new ModalClient());

export type CommandResult = { code: number; output: string };
export type Computer = {
  id: string;
  /** The folder the work happens in: a repo's clone, or a project's folder on its volume. */
  workdir: string;
  run(command: string, options?: { env?: Record<string, string>; timeoutMs?: number; cwd?: string; secrets?: string[]; onLine?: (line: string) => void }): Promise<CommandResult>;
  writeFile(path: string, content: string): Promise<void>;
  readFile(path: string): Promise<string | null>;
  /** The public HTTPS address of a port opened at boot (`ports`). */
  tunnel(port: number): Promise<string>;
  shutdown(): Promise<void>;
};

/** Where the coder (`opencode serve`) listens inside the sandbox. */
export const CODER_PORT = 4096;

export const computerConfigured = () => !!process.env.MODAL_TOKEN_ID && !!process.env.MODAL_TOKEN_SECRET;


/** Each project's files live on a v2 volume of their own, named for the project. */
export const projectVolumeName = (projectId: string) => `mates-project-${projectId}`;

/** `idleTimeoutMs: null` keeps a sandbox whose work runs in the background (a running app) up to its time limit. */
export type BootOptions = { timeoutMs?: number; idleTimeoutMs?: number | null; ports?: number[]; project?: { id: string; slug: string } };

export async function bootComputer(runId: string, { timeoutMs = 60 * 60_000, idleTimeoutMs = 15 * 60_000, ports = [CODER_PORT], project }: BootOptions = {}): Promise<Computer> {
  const app = await modal().apps.fromName(APP_NAME, { createIfMissing: true });
  const image = modal().images.fromRegistry("node:22-bookworm").dockerfileCommands(IMAGE_COMMANDS);
  const volume = project ? await modal().volumes.fromName(projectVolumeName(project.id), { createIfMissing: true, version: 2 }) : null;
  const sandbox: Sandbox = await modal().sandboxes.create(app, image, {
    cpu: 2,
    memoryMiB: 4096,
    timeoutMs,
    ...(idleTimeoutMs === null ? {} : { idleTimeoutMs }),
    workdir: "/work",
    tags: { run: runId },
    // TLS tunnels; whatever listens on them is reachable from outside, so it must check a password.
    encryptedPorts: ports,
    ...(volume ? { volumes: { [PROJECTS_ROOT]: volume } } : {}),
  });
  return wrap(sandbox, project ? `${PROJECTS_ROOT}/${project.slug}` : WORKDIR);
}

/** Deletes a project's files for good (Modal: "Deletion is irreversible"). */
export async function deleteProjectVolume(projectId: string) {
  await modal().volumes.delete(projectVolumeName(projectId)).catch(() => undefined);
}

export async function attachComputer(sandboxId: string) {
  return wrap(await modal().sandboxes.fromId(sandboxId), WORKDIR);
}

function wrap(sandbox: Sandbox, workdir: string): Computer {
  return {
    id: sandbox.sandboxId,
    workdir,
    async run(command, options = {}) {
      const process = await sandbox.exec(["bash", "-lc", `${command} 2>&1`], {
        workdir: options.cwd ?? workdir,
        env: options.env,
        timeoutMs: options.timeoutMs ?? 20 * 60_000,
      });
      const read = options.onLine ? readLines(process.stdout, (line) => options.onLine!(scrub(line, options.secrets, 1_000))) : process.stdout.readText();
      const [output, code] = await Promise.all([read, process.wait()]);
      return { code, output: scrub(output, options.secrets) };
    },
    async writeFile(path, content) {
      const process = await sandbox.exec(["bash", "-lc", `mkdir -p "$(dirname '${path}')" && cat > '${path}'`]);
      await process.stdin.writeText(content);
      await process.stdin.close();
      if ((await process.wait()) !== 0) throw new Error(`Couldn’t write ${path}.`);
    },
    async readFile(path) {
      const process = await sandbox.exec(["bash", "-lc", `cat '${path}' 2>/dev/null`]);
      const [text, code] = await Promise.all([process.stdout.readText(), process.wait()]);
      return code === 0 ? text : null;
    },
    async tunnel(port) {
      const tunnel = (await sandbox.tunnels(60_000))[port];
      if (!tunnel) throw new Error(`Port ${port} wasn’t opened when the computer started.`);
      return tunnel.url;
    },
    async shutdown() {
      await sandbox.terminate().catch(() => undefined);
    },
  };
}

async function readLines(stream: ReadableStream<string>, onLine: (line: string) => void) {
  let all = "";
  let pending = "";
  for await (const chunk of stream as unknown as AsyncIterable<string>) {
    all += chunk;
    const lines = (pending + chunk).split("\n");
    pending = lines.pop()!;
    for (const line of lines) if (line.trim()) onLine(line);
  }
  if (pending.trim()) onLine(pending);
  return all;
}

export function gitAuthEnv(token: string): Record<string, string> {
  const basic = Buffer.from(`x-access-token:${token}`).toString("base64");
  return {
    GIT_CONFIG_COUNT: "1",
    GIT_CONFIG_KEY_0: "http.https://github.com/.extraheader",
    GIT_CONFIG_VALUE_0: `AUTHORIZATION: basic ${basic}`,
    GIT_TERMINAL_PROMPT: "0",
  };
}
