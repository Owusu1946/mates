"use strict";

import { APP_PROTOCOL_VERSION } from "./protocol.js";

type Theme = "light" | "dark";
type HostContext = { theme?: unknown };
type RpcResult = {
  hostContext?: HostContext;
  value?: unknown;
  keys?: string[];
  text?: string;
  result?: unknown;
};
type RpcMessage = {
  jsonrpc?: string;
  id?: string | number;
  method?: string;
  params?: HostContext & { on?: unknown };
  result?: RpcResult | null;
  error?: { message?: string; code?: unknown };
};
type PendingRequest = {
  resolve: (result: RpcResult | null | undefined) => void;
  reject: (error: Error) => void;
};
type PageWindow = Window & {
  ReactNativeWebView?: { postMessage: (message: string) => void };
  __matesReceive?: (message: string | RpcMessage | null | undefined) => void;
};

const pageWindow = window as PageWindow;
const nativeBridge = pageWindow.ReactNativeWebView;
const pendingRequests = new Map<string, PendingRequest>();
const themeListeners = new Set<(theme: Theme) => void>();
let nextRequestId = 0;
let reportedHeight = 0;
let measurementFrame = 0;
let ready: Promise<void>;

function post(message: Omit<RpcMessage, "jsonrpc"> & { result?: object; params?: object }) {
  const frame = { ...message, jsonrpc: "2.0" };
  if (nativeBridge) nativeBridge.postMessage(JSON.stringify(frame));
  else parent.postMessage(frame, "*");
}

function call(method: string, params: object = {}) {
  return new Promise<RpcResult | null | undefined>((resolve, reject) => {
    const id = `mates:${++nextRequestId}`;
    pendingRequests.set(id, { resolve, reject });
    post({ id, method, params });
  });
}

function notify(method: string, params: object = {}) {
  post({ method, params });
}

function setTheme(theme: unknown) {
  if (theme !== "light" && theme !== "dark") return;
  api.theme = theme;
  document.documentElement.dataset.theme = theme;
  themeListeners.forEach((listener) => {
    try { listener(theme); } catch {}
  });
}

function applyHostContext(context: HostContext | null | undefined) {
  if (context && context.theme) setTheme(context.theme);
}

function receive(message: RpcMessage | null | undefined) {
  if (!message || message.jsonrpc !== "2.0") return;
  if (typeof message.id === "string" && pendingRequests.has(message.id) && !message.method) {
    const request = pendingRequests.get(message.id)!;
    pendingRequests.delete(message.id);
    if (message.error) request.reject(Object.assign(new Error(message.error.message || "Refused"), { code: message.error.code }));
    else request.resolve(message.result);
    return;
  }
  if (message.method === "ui/notifications/host-context-changed") applyHostContext(message.params);
  else if (message.method === "mates/point") setPointing(!!(message.params && message.params.on));
  else if (message.method === "ui/resource-teardown" && message.id !== undefined) post({ id: message.id, result: {} });
}

window.addEventListener("message", (event: MessageEvent<RpcMessage>) => {
  if (event.source === parent) receive(event.data);
});
pageWindow.__matesReceive = (message) => {
  try { receive(typeof message === "string" ? JSON.parse(message) as RpcMessage : message); } catch {}
};

function measureHeight() {
  measurementFrame = 0;
  const height = Math.ceil(Math.max(document.documentElement.scrollHeight, document.body ? document.body.scrollHeight : 0));
  if (height === reportedHeight) return;
  reportedHeight = height;
  notify("ui/notifications/size-changed", { height });
}

function scheduleMeasurement() {
  if (!measurementFrame) measurementFrame = requestAnimationFrame(measureHeight);
}

const textContent = (value: unknown) => ({ content: [{ type: "text", text: String(value) }] });
const api = {
  theme: (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light") as Theme,
  send: (text: unknown) => ready.then(() => call("ui/message", { role: "user", ...textContent(text) })).then(() => {}),
  open: (url: unknown) => ready.then(() => call("ui/open-link", { url: String(url) })).then(() => {}),
  setContext: (text: unknown) => ready.then(() => call("ui/update-model-context", textContent(text))).then(() => {}),
  state: {
    get: (key: unknown) => ready.then(() => call("mates/state/get", { key: String(key) })).then((result) => result && result.value),
    set: (key: unknown, value?: unknown) => ready.then(() => call("mates/state/set", value === undefined ? { key: String(key) } : { key: String(key), value })).then(() => {}),
    keys: () => ready.then(() => call("mates/state/keys")).then((result) => result && result.keys || []),
  },
  shared: {
    get: (key: unknown) => ready.then(() => call("mates/shared/get", { key: String(key) })).then((result) => result && result.value),
    set: (key: unknown, value?: unknown) => ready.then(() => call("mates/shared/set", value === undefined ? { key: String(key) } : { key: String(key), value })).then(() => {}),
    keys: () => ready.then(() => call("mates/shared/keys")).then((result) => result && result.keys || []),
    append: (key: unknown, item: unknown) => ready.then(() => call("mates/shared/append", { key: String(key), item })).then(() => {}),
  },
  ask: (question: unknown) => ready.then(() => call("mates/ask", { prompt: String(question) })).then((result) => result && result.text || ""),
  data: { get: (name: unknown) => ready.then(() => call("mates/data/get", { name: String(name) })).then((result) => result && result.value) },
  apps: { call: (app: unknown, tool: unknown, args?: object) => ready.then(() => call("mates/apps/call", { app: String(app), tool: String(tool), arguments: args || {} })).then((result) => result && result.result) },
  onTheme: (listener: (theme: Theme) => void) => {
    themeListeners.add(listener);
    return () => themeListeners.delete(listener);
  },
};
Object.defineProperty(window, "mates", { value: Object.freeze(api), enumerable: true });
ready = call("ui/initialize", {
  protocolVersion: APP_PROTOCOL_VERSION,
  appInfo: { name: document.title || "page", version: "1" },
  appCapabilities: {},
}).then((result) => {
  applyHostContext(result && result.hostContext);
  notify("ui/notifications/initialized");
});
ready.catch(() => {});

function openClickedLink(event: MouseEvent) {
  const anchor = event.target instanceof Element ? event.target.closest("a[href]") : null;
  if (!anchor || event.defaultPrevented) return;
  const href = anchor.getAttribute("href");
  if (!href || href[0] === "#") return;
  let url: URL;
  try { url = new URL(href, location.href); } catch { return; }
  if (url.protocol !== "https:" && url.protocol !== "http:" && url.protocol !== "mailto:") return;
  event.preventDefault();
  api.open(url.href).catch(() => {});
}
document.addEventListener("click", openClickedLink, true);

let selectedText = "";
let selectionTimer = 0;
document.addEventListener("selectionchange", () => {
  clearTimeout(selectionTimer);
  selectionTimer = window.setTimeout(() => {
    const text = String(getSelection() || "").trim().slice(0, 1000);
    if (text === selectedText) return;
    selectedText = text;
    notify("mates/notifications/selection", { text });
  }, 400);
});

let pointing = false;
let hoveredElement: Element | null = null;
function markElement(element: Element | null) {
  if (hoveredElement) hoveredElement.removeAttribute("data-mates-point");
  hoveredElement = element;
  if (element) element.setAttribute("data-mates-point", "");
}

function elementSelector(element: Element | null) {
  const selectors: string[] = [];
  while (element && element.nodeType === 1 && element !== document.body && selectors.length < 5) {
    let selector = element.tagName.toLowerCase();
    if (element.id) {
      selectors.unshift(`${selector}#${element.id}`);
      break;
    }
    const siblings: Element[] = element.parentElement ? [...element.parentElement.children].filter((child) => child.tagName === element!.tagName) : [];
    if (siblings.length > 1) selector += `:nth-of-type(${siblings.indexOf(element) + 1})`;
    selectors.unshift(selector);
    element = element.parentElement;
  }
  return selectors.join(">");
}

function hoverPointedElement(event: MouseEvent) {
  markElement(event.target instanceof Element && event.target.nodeType === 1 ? event.target : null);
}

function pickPointedElement(event: MouseEvent) {
  event.preventDefault();
  event.stopPropagation();
  const element = event.target;
  if (!(element instanceof Element) || element.nodeType !== 1) return;
  const htmlElement = element as HTMLElement;
  notify("mates/pointed", { tag: element.tagName, text: (htmlElement.innerText || element.textContent || "").slice(0, 1000), selector: elementSelector(element) });
}

function endPointing(event: KeyboardEvent) {
  if (event.key !== "Escape") return;
  setPointing(false);
  notify("mates/point-ended");
}

function setPointing(enabled: boolean) {
  if (enabled === pointing) return;
  pointing = enabled;
  const listeners = { mouseover: hoverPointedElement, click: pickPointedElement, keydown: endPointing };
  for (const [event, listener] of Object.entries(listeners)) {
    if (enabled) window.addEventListener(event, listener as EventListener, true);
    else window.removeEventListener(event, listener as EventListener, true);
  }
  if (!enabled) markElement(null);
  if (enabled && !document.getElementById("mates-point-style")) {
    const style = document.createElement("style");
    style.id = "mates-point-style";
    style.textContent = "[data-mates-point]{outline:2px solid var(--mates-accent,#d27e41)!important;outline-offset:2px;cursor:crosshair!important}";
    document.head.appendChild(style);
  }
}

window.addEventListener("DOMContentLoaded", () => {
  new ResizeObserver(scheduleMeasurement).observe(document.documentElement);
  scheduleMeasurement();
});
window.addEventListener("load", scheduleMeasurement);
