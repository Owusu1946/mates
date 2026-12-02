/**
 * Pointing at things on the user's screen (cooper_point_screen): rings around the controls the
 * answer is about, drawn over their real screen by the desktop app, and for "how do I…" a few
 * steps the user walks with Next. It never clicks or types. Offered only when the message came with
 * their screen, whose "Screen details.json" lists the window's controls by id (e1, e2…).
 */

export type ScreenBox = { image: "Front window.jpg" | "Whole screen.jpg" | "Selected area.jpg"; x: number; y: number; width: number; height: number };
export type ScreenMark = { label: string; element?: string; box?: ScreenBox };
export type ScreenPoint = { marks: ScreenMark[]; steps: { text: string; marks: ScreenMark[] }[] };

const IMAGES = ["Front window.jpg", "Whole screen.jpg", "Selected area.jpg"] as const;
const MAX_MARKS = 6;
const MAX_STEPS = 8;

const markSchema = {
  type: "object",
  properties: {
    label: { type: "string", description: "A few words shown beside the ring: \"Settings\", \"Turn this on\"." },
    element: { type: "string", description: "The control's id from the screen details' elements (e12). Prefer this: it's exact." },
    box: {
      type: "object",
      description: "Only when the thing isn't in elements: where it is in one of the pictures, 0 to 1000 across and down that picture.",
      properties: {
        image: { type: "string", enum: [...IMAGES] },
        x: { type: "number" },
        y: { type: "number" },
        width: { type: "number" },
        height: { type: "number" },
      },
      required: ["image", "x", "y", "width", "height"],
      additionalProperties: false,
    },
  },
  required: ["label"],
  additionalProperties: false,
};

export const pointScreenTool = {
  type: "function",
  function: {
    name: "cooper_point_screen",
    description:
      "Point at things on the user's screen: rings around them, with a short label, over their real screen. Use it when they ask where something is, what to click, or how to do something in the app in front of them; for \"how do I…\", give steps (one action each, in order) and the user walks them with Next. It never clicks or types for them.",
    parameters: {
      type: "object",
      properties: {
        marks: { type: "array", items: markSchema, maxItems: MAX_MARKS, description: "What to point at now. Leave empty when giving steps." },
        steps: {
          type: "array",
          maxItems: MAX_STEPS,
          items: {
            type: "object",
            properties: { text: { type: "string", description: "One action: \"Click Settings\"." }, marks: { type: "array", items: markSchema, maxItems: 3 } },
            required: ["text", "marks"],
            additionalProperties: false,
          },
        },
      },
      additionalProperties: false,
    },
  },
};

const clip = (value: unknown, max: number) => (typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "");
const coordinate = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? Math.min(1000, Math.max(0, Math.round(value))) : null);

function parseMark(value: unknown): ScreenMark | null {
  if (typeof value !== "object" || value === null) return null;
  const { label, element, box } = value as Record<string, unknown>;
  const name = clip(label, 60);
  const id = typeof element === "string" && /^e\d{1,4}$/.test(element.trim()) ? element.trim() : undefined;
  let place: ScreenBox | undefined;
  if (typeof box === "object" && box !== null) {
    const raw = box as Record<string, unknown>;
    const [x, y, width, height] = [coordinate(raw.x), coordinate(raw.y), coordinate(raw.width), coordinate(raw.height)];
    if (IMAGES.includes(raw.image as ScreenBox["image"]) && x !== null && y !== null && width && height)
      place = { image: raw.image as ScreenBox["image"], x, y, width: Math.min(width, 1000 - x), height: Math.min(height, 1000 - y) };
  }
  if (!id && !place) return null;
  return { label: name, ...(id ? { element: id } : {}), ...(place ? { box: place } : {}) };
}

/** The mate's call, checked: at least one mark somewhere, or why not. */
export function parsePointScreen(args: Record<string, unknown>): ScreenPoint | { error: string } {
  const marks = (Array.isArray(args.marks) ? args.marks : []).flatMap((mark) => parseMark(mark) ?? []).slice(0, MAX_MARKS);
  const steps = (Array.isArray(args.steps) ? args.steps : [])
    .flatMap((step) => {
      if (typeof step !== "object" || step === null) return [];
      const text = clip((step as Record<string, unknown>).text, 200);
      const stepMarks = (Array.isArray((step as Record<string, unknown>).marks) ? ((step as Record<string, unknown>).marks as unknown[]) : []).flatMap((mark) => parseMark(mark) ?? []).slice(0, 3);
      return text ? [{ text, marks: stepMarks }] : [];
    })
    .slice(0, MAX_STEPS);
  if (!marks.length && !steps.some((step) => step.marks.length))
    return { error: "Nothing to point at: give each mark an element id from the screen details, or a box in one of the pictures." };
  return { marks, steps };
}

/** What the card says in the chat. */
export const pointLabel = (point: ScreenPoint) =>
  point.steps.length ? `Showed ${point.steps.length} step${point.steps.length === 1 ? "" : "s"} on your screen` : `Pointed at ${point.marks.map((mark) => mark.label).filter(Boolean).join(", ") || "it"} on your screen`;
