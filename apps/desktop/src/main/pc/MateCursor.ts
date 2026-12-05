import * as Electron from "electron";

/**
 * The mate's own cursor on your screen while it works on this PC: an arrow in the mate's colour with
 * its name, gliding to each point it acts on and pulsing as it clicks. Background clicks never move
 * your pointer, so without it you couldn't see where the mate is working. A small click-through,
 * always-on-top window, kept out of screenshots (the mate's own included), as ScreenGlow is.
 */

const SIZE = { width: 220, height: 64 };
/** The arrow's tip inside the window, so the tip (not the window's corner) lands on the point. */
const TIP = { x: 6, y: 4 };
const GLIDE_MS = 260;
const FRAME_MS = 16;

const page = (name: string, color: string) => `<!doctype html><meta charset="utf-8"><style>
html,body{margin:0;background:transparent;overflow:hidden;font:600 12px system-ui,-apple-system,"Segoe UI",sans-serif;user-select:none}
svg{position:absolute;left:0;top:0;filter:drop-shadow(0 1px 2px rgba(0,0,0,.35))}
.badge{position:absolute;left:22px;top:20px;padding:3px 8px;border-radius:999px;background:${color};color:#fff;white-space:nowrap;max-width:180px;overflow:hidden;text-overflow:ellipsis}
.ring{position:absolute;left:${TIP.x - 14}px;top:${TIP.y - 14}px;width:28px;height:28px;border-radius:50%;border:2px solid ${color};opacity:0;transform:scale(.4)}
.ring.on{animation:pulse .45s ease-out}
@keyframes pulse{0%{opacity:.9;transform:scale(.4)}100%{opacity:0;transform:scale(1.4)}}
</style><div class="ring" id="ring"></div>
<svg width="26" height="30" viewBox="0 0 26 30"><path d="M6 4 L6 26 L11.5 20.5 L15.5 29 L19 27.4 L15 19 L22.5 19 Z" fill="${color}" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg>
<div class="badge">${name}</div>
<script>function pulse(){const r=document.getElementById("ring");r.classList.remove("on");void r.offsetWidth;r.classList.add("on")}</script>`;

const escape = (text: string) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const safeColor = (color: string | undefined) => (color && /^#[0-9a-f]{3,8}$/i.test(color) ? color : "#3b6cf6");
const ease = (t: number) => 1 - (1 - t) ** 3;

export function createMateCursor() {
  let window: Electron.BrowserWindow | null = null;
  let at: { x: number; y: number } | null = null;
  let glide: ReturnType<typeof setInterval> | undefined;

  /** A physical screen pixel (the driver's) as the window position Electron wants. */
  const toDip = (point: { x: number; y: number }) => {
    const dip = process.platform === "win32" ? Electron.screen.screenToDipPoint(point) : point;
    return { x: Math.round(dip.x - TIP.x), y: Math.round(dip.y - TIP.y) };
  };

  const show = (name: string, color?: string) => {
    hide();
    window = new Electron.BrowserWindow({
      ...SIZE,
      show: false,
      frame: false,
      transparent: true,
      resizable: false,
      movable: false,
      focusable: false,
      skipTaskbar: true,
      hasShadow: false,
      alwaysOnTop: true,
      webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, javascript: true },
    });
    window.setAlwaysOnTop(true, "screen-saver");
    window.setIgnoreMouseEvents(true);
    // Never in a screenshot, so the mate doesn't see (or click) its own cursor.
    window.setContentProtection(true);
    void window.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(page(escape(name), safeColor(color)))}`);
    at = null;
  };

  /** Glides to a physical screen point; resolves when it's there, so the action happens under it. */
  const moveTo = (point: { x: number; y: number }) =>
    new Promise<void>((resolve) => {
      const target = window;
      if (!target || target.isDestroyed()) return resolve();
      const to = toDip(point);
      clearInterval(glide);
      if (!at) {
        at = to;
        target.setPosition(to.x, to.y);
        target.showInactive();
        return resolve();
      }
      const from = at;
      const started = Date.now();
      glide = setInterval(() => {
        if (target.isDestroyed()) return (clearInterval(glide), resolve());
        const t = Math.min(1, (Date.now() - started) / GLIDE_MS);
        const x = Math.round(from.x + (to.x - from.x) * ease(t));
        const y = Math.round(from.y + (to.y - from.y) * ease(t));
        target.setPosition(x, y);
        at = { x, y };
        if (t >= 1) {
          clearInterval(glide);
          resolve();
        }
      }, FRAME_MS);
    });

  const pulse = () => {
    if (window && !window.isDestroyed()) void window.webContents.executeJavaScript("pulse()").catch(() => undefined);
  };

  function hide() {
    clearInterval(glide);
    if (window && !window.isDestroyed()) window.destroy();
    window = null;
    at = null;
  }

  return { show, moveTo, pulse, hide };
}
