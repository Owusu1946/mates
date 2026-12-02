import { APP_SANDBOX, createAppBridge, type AppUse } from "@muse-clone/pages";

/**
 * A shared live page's frame and its bridge, on pages.askorin.app/<slug>. The page runs sandboxed
 * from the API; this side answers it as a visitor: the theme, its height, links in a new tab, what
 * it saves kept in this browser only, data everyone with the link shares, and questions to the
 * mate when the owner allows them. Sending to a chat and telling the mate anything do nothing here.
 */

const root = document.getElementById("live")!;
const { api, doc, slug, uses: usesText, height } = root.dataset as Record<string, string>;
const uses = (usesText ?? "").split(",").filter(Boolean) as AppUse[];
const frame = document.createElement("iframe");
frame.title = document.title;
frame.setAttribute("sandbox", APP_SANDBOX);
frame.referrerPolicy = "no-referrer";
frame.src = new URL(doc!, api).href;
const minHeight = () => Math.max(160, window.innerHeight - (document.querySelector("header")?.clientHeight ?? 0));
frame.style.height = `${Math.max(Number(height) || 0, minHeight())}px`;
root.append(frame);

const site = (path: string) => new URL(`/site/pages/${slug}/${path}`, api).href;
async function call<T>(path: string, body?: unknown): Promise<T> {
  const response = await fetch(site(path), body === undefined ? {} : { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const json = (await response.json().catch(() => null)) as (T & { error?: { message?: string } }) | null;
  if (!response.ok) throw new Error(json?.error?.message ?? "That didn’t work.");
  return json as T;
}

/** What this visitor's page saves, in this browser only. */
const local = (key: string) => `mates:${slug}:${key}`;
const store = {
  get: async (key: string) => {
    try {
      const value = localStorage.getItem(local(key));
      return value === null ? undefined : JSON.parse(value);
    } catch {
      return undefined;
    }
  },
  set: async (key: string, value: unknown) => {
    try {
      if (value === undefined || value === null) localStorage.removeItem(local(key));
      else localStorage.setItem(local(key), JSON.stringify(value));
    } catch {
      throw new Error("This browser won’t save it.");
    }
  },
  keys: async () => {
    try {
      const prefix = local("");
      return Object.keys(localStorage).filter((key) => key.startsWith(prefix)).map((key) => key.slice(prefix.length));
    } catch {
      return [];
    }
  },
};

const dark = matchMedia("(prefers-color-scheme: dark)");
const bridge = createAppBridge({
  theme: dark.matches ? "dark" : "light",
  platform: "web",
  readOnly: true,
  uses,
  apps: [],
  adapter: {
    post: (message) => frame.contentWindow?.postMessage(message, "*"),
    send: async () => {},
    setContext: async () => {},
    open: (url) => void window.open(url, "_blank", "noopener"),
    state: store,
    shared: {
      get: async (key) => (await call<{ value?: unknown }>(`shared?key=${encodeURIComponent(key)}`)).value,
      keys: async () => (await call<{ keys: string[] }>("shared")).keys,
      set: async (key, value) => void (await call("shared", value === undefined ? { key } : { key, value })),
      append: async (key, item) => void (await call("shared", { key, item })),
    },
    ask: async (prompt) => (await call<{ text: string }>("ask", { prompt })).text,
    data: async (name) => (await call<{ value?: unknown }>(`data?name=${encodeURIComponent(name)}`)).value,
    callApp: async () => {
      throw new Error("Shared pages can’t use anyone’s apps.");
    },
    resize: (next) => {
      frame.style.height = `${Math.max(next, minHeight())}px`;
    },
    engaged: () => false,
    now: () => Date.now(),
  },
});

window.addEventListener("message", (event) => {
  if (event.source === frame.contentWindow) bridge.handle(event.data);
});
dark.addEventListener("change", () => bridge.setTheme(dark.matches ? "dark" : "light"));
