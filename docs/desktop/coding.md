# Coding with mates, end to end (ported from T3 Code)

**Approved 8 December 2026.** This builds out section 4D of [desktop-app.md](desktop-app.md) and follows [stack.md](stack.md), adding templates, previews, running apps and Expo.

## Context
Today a mate can code in only one way: `cooper_ship_code` (`apps/api/src/code-runs.ts`).
- **What it does:** clones an existing GitHub repo into a Modal sandbox, runs `opencode run`, checks, and opens a PR.
- **What's missing:**
  - You can't start a new project.
  - You see nothing live: activity is cut to 40 one-line strings.
  - There's no preview, no running built apps, and no Expo.
  - The desktop Code screen (`apps/desktop/src/renderer/code/`) is a prototype on `sampleRuns.ts`.

The goal is coding as good as T3 Code, inside Mates, for devs and normies:
- start from a template, a blank project, GitHub or a folder;
- watch every command and diff live;
- preview and test websites;
- for Expo apps, see the app on the web, in Expo Go and in a cloud simulator inside Mates.

**Decisions (user, 2026-12-08):**
- **T3 Code is the reference for everything.** We port its code and its rules (pingdotgg/t3code, MIT; code only, never its name or branding). **Before building any piece, read the T3 Code source it names below** with `gh api repos/pingdotgg/t3code/contents/<path>`. Never build from memory.
- **Where:** your PC and the cloud together, one view.
- **Engine:** opencode now, behind an adapter shaped like T3 Code's `ProviderAdapter`, so other engines come later.
- **Starting points:** templates for everything (Vite + React, Next.js, Expo, Node API, Python), plus T3 Code's ways in: a blank project, clone, or a folder on your PC.
- **Simulator billing:** our Expo account with a minute cap, or link your own (no cap).
- **Coding mode on desktop:** the composer shows T3 Code's **context strip** underneath it: where it runs, current checkout or new worktree, and the branch or local folder.

## T3 Code's rules we adopt (from its `AGENTS.md` and `docs/internals`)
- **Smallest model that makes the right behaviour unsurprising.** Fight scope creep, no machinery for show, YAGNI. Complexity lives at the adapter boundary; orchestration stays pure and the UI stays dumb.
- **Performance without compromise:**
  - bounded wire payloads per run;
  - command output only to viewers who have it open (`CommandOutputHub`);
  - coalesced text deltas;
  - a virtualised timeline;
  - diffs parsed in workers;
  - no CSS animations that spike the GPU.
- **Hit every surface.** Before calling any part done, say which of these applied:
  - entry points: chat, Settings, command palette, keybindings;
  - clients: desktop, web, mobile;
  - engines: a decision for each, even "not supported";
  - agents: capabilities are service methods the mate's tools and routines can reach, not handler code;
  - contracts: wire changes go in `packages/api-contract`;
  - reverse states: every way in has a way out and a way to see it;
  - place: this PC and cloud;
  - docs.
- **Vocabulary** (`00_glossary.md`), mapped:

  | T3 Code | Mates |
  |---|---|
  | Environment | **Place** (This PC / Cloud) |
  | Project | Project, rooted at a folder |
  | Worktree | Worktree |
  | Thread | Run, our durable conversation |
  | Turn | Turn |
  | Provider and adapter | Engine (opencode) |
  | Runtime mode | Permission mode |
  | Checkpoint | Checkpoint, a hidden Git ref |

- **Never fake a permission mode** by auto-answering. Below Full access, a push always asks.
- **Checkpoints:**
  - restore is refused before touching files if the engine can't rewind its conversation;
  - "revert files" only in a worktree no other run shares;
  - a turn's diff shows only that turn's own edits.
- **Processes:**
  - kill only PIDs captured at spawn, never by name or pattern;
  - dev servers and Metro end with their run;
  - never write to the user's live data.
- **Docs:** user docs say what a feature does, not how. Internal docs only for decisions code can't show. No committed plans in T3 Code; ours go to `docs/desktop/`, which is our own rule.

## What we reuse
**Ours**
- **Code runs:**
  - `code-runs.ts`: `startCodeRun`, `executeCodeRun`, `settleRun`, `cancelCodeRun`, `recoverStalledCodeRuns`.
  - `code-plan.ts`: `detectChecks`, `installFallback`, `assertPushable`, `checkDiff`, `readCoderEvent`.
  - `computer.ts` (Modal), `openrouter-keys.ts`, `github.ts`, the Trigger task `cooper-code`.
- **Modal SDK 0.11.1** has `encryptedPorts` + `sandbox.tunnels()` for preview URLs, `Volume.fromName` for project storage, and `snapshotFilesystem` for warm images.
- **Desktop:**
  - `DesktopPageView.ts`: a sandboxed `WebContentsView`, the preview base.
  - The device link: `main/pc/DeviceLink.ts`, `api/src/pc/pc-link.ts`.
  - Prototype UI: `RunView`, `RunTimeline`, `WorkLog`, `DiffPanel`, `DiffWorkerPool`, `TerminalDrawer`, `ToolApprovalRow`, and `code/BranchToolbar.tsx`, which already sits under the composer on sample data and shows Cloud / This PC + branch.
- **Mobile:** `code-card.tsx`, `code-steps.ts`.
- **Secrets:** `encryptToken`/`decryptToken` (`slack-security.ts`) for a linked Expo token.

**T3 Code (paths in pingdotgg/t3code)**
| Piece | Files |
|---|---|
| Engine boundary | `packages/provider-core/src/server/ProviderAdapter.ts`, `docs/internals/03_providers.md`, the OpenCode driver in `packages/provider-*` |
| Event stream | `apps/server/src/orchestration-v2/ThreadStream.ts`, `ThreadLiveEventCoalescer.ts`, `CommandOutputHub` |
| New project / clone / publish | `apps/server/src/project/ManagedProjectFolders.ts` (`scaffoldRepository`), `docs/user/source-control.md` |
| Worktrees | `project/ThreadWorkspaceService.ts`, `WorktreeSetupTracker.ts`, `apps/server/src/vcs/`, `web/.../chat/WorktreeSetupCard.tsx` |
| Scripts | `docs/user/t3-json.md`, `project/ProjectSetupScriptRunner.ts`, `web/.../projectScriptEditor.tsx` |
| Checkpoints | `apps/server/src/checkpointing/`, `orchestration-v2/CheckpointRollbackService.ts`, `CheckpointRestoreSafety.ts` |
| Terminals | `apps/server/src/terminal/Manager.ts`, `NodePtyAdapter.ts`, `ThreadTerminalDrawer.tsx` |
| Previews | `apps/server/src/preview/` (`PortScanner.ts`, `CdpRelay.ts`, `PreviewTunnel.ts`, `ServerBrowser*`), `apps/desktop/src/preview/`, `docs/user/browser.md` |
| Devices / Expo | `apps/server/src/device/` (`EasDeviceHost.ts`, `ExpoApi.ts` + `.graphql`, `DeviceHubProxy.ts`, `AgentDeviceShim.ts`), `docs/user/devices.md` |
| Permission modes | `docs/user/permission-modes.md`, `orchestration-v2/RuntimePolicy.ts`, `CommandPolicy.ts` |
| Composer strip | `web/.../BranchToolbar.tsx` + `.logic.ts`, `BranchToolbarEnvironmentSelector.tsx`, `BranchToolbarEnvModeSelector.tsx`, `BranchToolbarBranchSelector.tsx`, `BranchPicker.tsx`, `ComposerContextPermissions.tsx`, `chat/ComposerSurface.tsx` |
| Diffs | `web/.../DiffPanel.tsx`, `docs/user/diffs.md` |

## The model
- **Project:** a `code_projects` row.
  - `source`: template | blank | github | folder; `templateId`, `repo?`, `place`: cloud | device, plus `deviceId?`.
  - **Cloud** projects without GitHub live on a Modal Volume per project. **PC** projects live in `~/Mates/projects/<slug>` (T3 Code's `~/.t3/projects`).
  - **Publish repository** creates the GitHub remote later (T3 Code's Publish).
  - A project with no Git is a scratch project, so the strip hides worktree and branch, as T3 Code's `offersWorkspaceModes` does.
- **Run** = T3 Code's thread: `code_runs` gains `projectId`, `place`, `workspaceMode` (current checkout | new worktree) and `permissionMode`.
- **`.mates/project.json`:** T3 Code's `t3.json` scripts with the same fields (name, command, icon, `runOnWorktreeCreate`, `stopOnSettle`, `previewUrl`/`autoOpenPreview`). Every template ships one.
- **`CodeItem`** in `packages/api-contract`, mapped from engine events (T3 Code's runtime events). Output streams separately; a 16 KB tail is kept.

## PRs, in order (each opened against main after the one before merges)

### PR 1: The engine adapter and live items from cloud runs
- **Read first (T3 Code):** `ProviderAdapter.ts`, `03_providers.md`, its OpenCode driver, `ThreadStream.ts`, `ThreadLiveEventCoalescer.ts`, `CommandOutputHub`, and opencode's own server source.
- **`packages/code-core`:**
  - the `Engine` adapter (start, steer, interrupt, answer approval, resume, capabilities);
  - `OpencodeEngine` on `opencode serve`;
  - shared `assertPushable`/`guardDiff`.
- **API:**
  - `code_run_items` (migration);
  - `GET /v1/code-runs/:id/items` and `/stream` (SSE, coalesced);
  - `POST .../messages` (steer or queue) and `.../approvals`.
  - `executeCodeRun` moves to the engine, and `readCoderEvent` becomes the event → item mapper.
- **Tests:** the mapper on recorded events, route auth, the stream with fakes.

### PR 2: Projects, templates and the ways in
- **Read first (T3 Code):** `ManagedProjectFolders.ts`, `source-control.md`, `t3-json.md`, `ProjectSetupScriptRunner.ts`.
- **`packages/code-templates`:**
  - vite-react, nextjs, expo (SDK 58, Expo Router), node-api (Hono + vitest), python (uv + pytest) and blank (README + icon + first commit, T3 Code's scaffold);
  - each has `.mates/project.json` and a passing test;
  - CI builds and tests every template.
- **API:** `code_projects` + routes to create (template / blank / clone), list, rename and delete, plus **Publish repository**. Check that the GitHub App can push to a repo the user just created when it's installed on selected repos only.
- **The mate's tool:** `cooper_ship_code` grows into `cooper_code { project | repo | new: { template, name }, task, place? }`. The mate picks the template from the request. Routines and watches reach the same service method, per T3 Code's "agents" rule.
- **Cloud:** a Volume mounted at `/work/<project>`, with a `snapshotFilesystem` image per template so a new project boots warm.

### PR 3: Previews and running apps in the cloud
- **Read first (T3 Code):** `apps/server/src/preview/` (`PortScanner.ts`, `PreviewTunnel.ts`, `ServerBrowser*`, `CdpRelay.ts`), `docs/user/browser.md`, `docs/internals/05_remote.md`.
- **Exposing the app:**
  - the template's `dev` port (and 8081 for Expo) opens with Modal `encryptedPorts`;
  - a port scanner attributes a listening port to its run by an env var on every command it starts (T3 Code's rule);
  - the first one becomes a `preview` item.
- **Access:** the tunnel URL never reaches clients raw. The API hands out a signed, per-user, expiring link (the `page-apps.ts` `signedDocPath` pattern).
- **Running:** `build`/`start`/`test` scripts run with live output. Failures go back to the coder (today's fix rounds, now visible).
- **The mate tests its own app:** headless Chromium + Playwright in the image, with `preview_*` tools (T3 Code's names) and screenshots in the timeline.
- **Clients:** desktop and web use a sandboxed view (`DesktopPageView` rules); the phone uses a WebView.

### PR 4: The code host on your PC
- **Read first (T3 Code):** `ThreadWorkspaceService.ts`, `WorktreeSetupTracker.ts`, `vcs/`, `checkpointing/`, `CheckpointRestoreSafety.ts`, `terminal/Manager.ts`, `NodePtyAdapter.ts`, `apps/desktop/src/preview/`, `CdpRelay.ts`.
- **A `utilityProcess` code host** owns:
  - opencode serve, with the per-run key in memory only;
  - worktrees under the app's data folder, with "current checkout" also allowed, as in T3 Code;
  - checkpoint refs;
  - `node-pty` terminals (5,000 lines);
  - SQLite for full output.
- **Routing:** runs reach it through the device link.
- **Sync:** items (without raw output), diff stats and approvals sync to the API.
- **Grant:** per project in Settings → This computer → Code. Tray **Pause** stops local runs.
- **Ways in on the PC:** a folder, a template or blank in `~/Mates/projects`, or a clone.
- **Local preview:** a `WebContentsView` tab that opens when `dev` listens. The mate drives it over CDP.

### PR 5: Coding mode on the desktop, the composer strip, and the phone
- **Read first (T3 Code):**
  - `BranchToolbar.tsx`/`.logic.ts` and its three selectors, `BranchPicker.tsx`, `ComposerContextPermissions.tsx`, `ComposerSurface.tsx`;
  - `DiffPanel.tsx`, `ThreadTerminalDrawer.tsx`, `WorktreeSetupCard.tsx`;
  - `docs/user/composer.md`, `diffs.md`, `permission-modes.md`.
- **The context strip under the composer**, a real port of T3 Code's `BranchToolbar` replacing our sample `code/BranchToolbar.tsx`:
  - **Place selector** (T3 Code's environment selector): This PC / Cloud, with the machine icon. Locked once a run has started, but still shown.
  - **Workspace mode:** Current checkout / New worktree, plus "use previous worktree". Hidden for scratch projects and for projects without Git.
  - **Branch selector**, right-aligned: search and create branches, base branch for a new worktree, start from origin, check out a PR. For a project without Git it shows the **local folder** (`~/Mates/projects/<slug>`) instead, with a right-click **Copy full path**.
  - **Trailing:** the permission mode (Supervised / Auto-accept edits / Full access), as T3 Code's `ComposerContextPermissions`.
  - **Behaviour:**
    - The strip always shows on a new run, since it names what the first send uses.
    - In a running run it shows only for Git projects or when the place isn't this PC (`shouldShowComposerContextStrip`).
    - Labels compact with hysteresis when narrow (`resolveContextStripLabelsCompact`).
    - Its logic is ported into a `.logic.ts` file with tests.
- **The rest of the run view:**
  - `sampleRuns.ts` is replaced by live items (stream for cloud, `MessagePort` for the PC);
  - Code sidebar of projects and runs, and **New project** (template picker, blank, clone, folder) from the sidebar and the command palette;
  - diff panel (turn / branch / commit / uncommitted), terminal drawer, worktree setup card;
  - Commit & push / Open PR / Publish repository;
  - steer or queue while running; restore to before a turn.
- **Phone:**
  - a compact card and a read-only timeline from `CodeItem`s;
  - the strip as read-only text (place · branch);
  - previews in a WebView.

### PR 6: Expo, from web preview to cloud simulator
- **Read first (T3 Code):** `EasDeviceHost.ts`, `ExpoApi.ts` + `ExpoApi.graphql` (Expo's GraphQL, the same operations eas-cli's `simulator:*` sends), `DeviceHubProxy.ts`, `AgentDeviceShim.ts`, `easProjectId.ts`, `docs/user/devices.md`.
- **Web:** `expo start --web` as the template's `dev`, shown in the PR 3 preview.
- **Your phone:** `expo start --tunnel` with `EXPO_TOKEN` (SDK 58's tunnel), a QR code and **Open in Expo Go**. The Mates mobile app opens the `exp://` link.
- **Cloud simulator** (Expo Simulators, T3 Code's `EasDeviceHost` approach):
  - **Sessions:** start a session over Expo's GraphQL API. Bound every session, stop all on shutdown, stop leftovers, never touch sessions we didn't start (their rules). Expo Go points at the run's Metro tunnel.
  - **Screen:** the session's preview host (serve-sim / serve-emu) is proxied through our API like `DeviceHubProxy`, so the screen sits in a **Device** panel next to the run on desktop and web, and in a sheet on the phone. No third-party iframe.
  - **Agent control:** the agent drives it with `agent-device`; screenshots go in the timeline.
- **Billing:** our Expo account by default, as a `SIMULATOR_MINUTE` usage kind capped per plan. Or link your own Expo token in Settings → Code (`encryptToken`, no cap; T3 Code's credential order: saved token, then env).
- **Native builds** (custom native code): an Expo Build simulator build installed into the same session, flagged as the slow path.

### Later
- More engines through the adapter (Claude Code, Codex).
- Deploying sites (docs 4F).
- Recordings for PRs.
- SSH and physical devices.

## Risks and checks
- Every PR starts by reading the T3 Code files it lists, plus opencode's server source for PR 1. Differences from T3 Code get a one-line reason in the PR.
- **GitHub:** pushing to a newly created repo with a selected-repos install.
- **Modal tunnels:** websockets (Vite HMR, Metro) and latency.
- **Cost:**
  - previews keep sandboxes up, so stop `dev` on settle and idle-stop at 15 min;
  - simulators are $0.10/min, with sessions bounded as in T3 Code.
- **Lockfile:** new deps (`node-pty`, `better-sqlite3`). Craft the lockfile and YAML-validate it with `uniqueKeys`; never commit the local `apps/video` entries.

## Verification
- **Automated:** `pnpm typecheck && pnpm test` in apps/api, apps/desktop and the new packages. CI builds and tests each template. Ported `.logic.ts` files, including the strip's logic, come with tests.
- **Cloud, from chat on the phone:** "build me a landing page for my bakery" → a vite-react project is made, the preview opens, and the mate screenshots its own page. Break a test → the coder fixes it. Publish repository → Open PR.
- **PC:**
  1. Open a folder project. The strip shows This PC · Current checkout · `main`.
  2. Switch to New worktree and pick a base, then send.
  3. The strip locks; the worktree setup card runs.
  4. Approve from the phone in Supervised mode, restore a turn, use the terminal. The preview tab opens itself.
- **Scratch project:** the strip shows only the place and the local folder path. Copy full path works.
- **Expo:** "make a habit tracker app" → web preview, Expo Go QR with Fast Refresh, iOS simulator in the Device panel. Minutes count on our account; with your own token linked, nothing counts.
- **Hit-every-surface check:** in each PR, state which entry points, clients, places and reverse states applied.

