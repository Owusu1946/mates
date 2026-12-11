export type Bounds = { x: number; y: number; width: number; height: number };

export type ScreenElement = { id: string; role: string; name: string; bounds: Bounds; focused: boolean; secret?: boolean };

export type Screenshot = { jpegBase64: string; width: number; height: number };

export type MouseButton = "left" | "right" | "middle";

export type OpenWindow = { id: string; title: string; app: string };

export interface Desktop {
  readonly id: string;
  screenshot(): Promise<Screenshot>;
  elements(limit?: number): Promise<ScreenElement[]>;
  move(x: number, y: number): Promise<void>;
  click(x: number, y: number, options?: { button?: MouseButton; double?: boolean; element?: string }): Promise<void>;
  drag(fromX: number, fromY: number, toX: number, toY: number): Promise<void>;
  scroll(x: number, y: number, direction: "up" | "down" | "left" | "right", amount?: number): Promise<void>;
  type(text: string, delayMs?: number): Promise<void>;
  press(key: string, modifiers?: string[]): Promise<void>;
  hotkey(keys: string): Promise<void>;
  exec(command: string, timeoutSeconds?: number): Promise<{ code: number; output: string }>;
  readFile?(path: string): Promise<Uint8Array>;
  caption(text: string | null): Promise<void>;
  startRecording(label: string): Promise<string | null>;
  stopRecording(id: string): Promise<string | null>;
  windows?(): Promise<OpenWindow[]>;
  openApp?(name: string): Promise<string>;
  focusWindow?(id: string): Promise<string>;
  end?(): Promise<void>;
}

export const INTERACTIVE_ROLES = new Set([
  "push button", "toggle button", "check box", "radio button", "combo box", "entry", "text",
  "password text", "spin button", "slider", "link", "menu item", "check menu item", "radio menu item",
  "page tab", "list item", "table cell", "tree item", "icon", "menu",
  "split button", "document",
]);

export const isSecretField = (element: Pick<ScreenElement, "role" | "name" | "secret">) =>
  element.secret === true || element.role === "password text" || /\b(password|passcode|one.?time|otp|verification code|security code|cvv|cvc|pin)\b/i.test(element.name);
