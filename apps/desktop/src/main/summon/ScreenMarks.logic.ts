import type { Rect } from "./ScreenContext.logic.ts";

/**
 * A mate pointing at your screen (ScreenMarks.ts): rings around what its answer is about, from the
 * ids and boxes in its cooper_point_screen card, placed on the screen as it was when it looked, and
 * moved along with the window if you've moved it since. "Show me how" walks steps with a small
 * panel. Nothing here clicks or types.
 */

export type ImageName = "Front window.jpg" | "Whole screen.jpg" | "Selected area.jpg";
export type Mark = { label: string; element?: string; box?: { image: ImageName; x: number; y: number; width: number; height: number } };
export type Point = { marks: Mark[]; steps: { text: string; marks: Mark[] }[] };

/** What the last look saw, in screen points, kept until the next one (ScreenCapture.ts). */
export type Look = {
  display: Rect;
  /** The front window, and its handle so a later window isn't mistaken for it. */
  window: Rect | null;
  handle: string;
  images: Partial<Record<ImageName, Rect>>;
  elements: Record<string, Rect>;
};

export type DrawnMark = { label: string; rect: Rect };

/** A ring this long and no more: the mate pointed, you looked. */
export const MARK_MS = 8_000;
/** Space between a control and its ring. */
const PAD = 6;

const IMAGES: readonly ImageName[] = ["Front window.jpg", "Whole screen.jpg", "Selected area.jpg"];

function parseMark(value: unknown): Mark | null {
  if (typeof value !== "object" || value === null) return null;
  const { label, element, box } = value as Record<string, unknown>;
  const mark: Mark = { label: typeof label === "string" ? label.slice(0, 60) : "" };
  if (typeof element === "string" && /^e\d{1,4}$/.test(element)) mark.element = element;
  if (typeof box === "object" && box !== null) {
    const { image, x, y, width, height } = box as Record<string, unknown>;
    const numbers = [x, y, width, height];
    if (IMAGES.includes(image as ImageName) && numbers.every((n) => typeof n === "number" && Number.isFinite(n) && n >= 0 && n <= 1000))
      mark.box = { image: image as ImageName, x: x as number, y: y as number, width: width as number, height: height as number };
  }
  return mark.element || mark.box ? mark : null;
}

/** The bar's request, checked: a card's marks and steps. */
export function parsePoint(value: unknown): Point | null {
  if (typeof value !== "object" || value === null) return null;
  const { marks, steps } = value as Record<string, unknown>;
  const point: Point = {
    marks: (Array.isArray(marks) ? marks : []).flatMap((mark) => parseMark(mark) ?? []).slice(0, 6),
    steps: (Array.isArray(steps) ? steps : []).flatMap((step) => {
      if (typeof step !== "object" || step === null) return [];
      const { text, marks: stepMarks } = step as Record<string, unknown>;
      return typeof text === "string" && text ? [{ text: text.slice(0, 200), marks: (Array.isArray(stepMarks) ? stepMarks : []).flatMap((mark) => parseMark(mark) ?? []).slice(0, 3) }] : [];
    }).slice(0, 8),
  };
  return point.marks.length || point.steps.length ? point : null;
}

/**
 * Where a mark goes on screen now: its control's place, or its box within the picture it was drawn
 * on, shifted by how far the window has moved since. Null when the look didn't have it.
 */
export function placeMark(mark: Mark, look: Look, moved: { x: number; y: number } = { x: 0, y: 0 }): DrawnMark | null {
  let rect: Rect | undefined;
  let followsWindow = true;
  if (mark.element && look.elements[mark.element]) rect = look.elements[mark.element];
  else if (mark.box) {
    const picture = look.images[mark.box.image];
    if (!picture) return null;
    rect = {
      x: picture.x + (mark.box.x / 1000) * picture.width,
      y: picture.y + (mark.box.y / 1000) * picture.height,
      width: (mark.box.width / 1000) * picture.width,
      height: (mark.box.height / 1000) * picture.height,
    };
    followsWindow = mark.box.image === "Front window.jpg";
  }
  if (!rect || rect.width <= 0 || rect.height <= 0) return null;
  const shift = followsWindow ? moved : { x: 0, y: 0 };
  return { label: mark.label, rect: { x: Math.round(rect.x + shift.x), y: Math.round(rect.y + shift.y), width: Math.round(rect.width), height: Math.round(rect.height) } };
}

/**
 * How far the window has moved since the look, or null when it's no longer the window in front
 * (you've switched apps), so its marks would land on the wrong thing.
 */
export function windowMoved(look: Look, now: { handle: string; bounds: Rect } | null): { x: number; y: number } | null {
  if (!look.window) return { x: 0, y: 0 };
  if (!now || now.handle !== look.handle) return null;
  return { x: now.bounds.x - look.window.x, y: now.bounds.y - look.window.y };
}

/** Marks as the overlay draws them: relative to the display, ring padded, label kept on screen. */
export function overlayMarks(marks: DrawnMark[], display: Rect): { x: number; y: number; width: number; height: number; label: string; below: boolean }[] {
  return marks.map(({ label, rect }) => {
    const x = Math.max(0, rect.x - display.x - PAD);
    const y = Math.max(0, rect.y - display.y - PAD);
    return { x, y, width: Math.min(display.width - x, rect.width + PAD * 2), height: Math.min(display.height - y, rect.height + PAD * 2), label, below: y < 36 };
  });
}

/** The see-through overlay's page: `draw(marks)` rings them in the mate's colour, `draw([])` clears. */
export function marksPage(tint: string): string {
  return `<!doctype html><html><head><meta charset="utf-8"><style>
:root{--tint:${tint};color-scheme:dark}
html,body{margin:0;height:100%;background:transparent;overflow:hidden;user-select:none}
.mark{position:fixed;border-radius:10px;box-shadow:0 0 0 2px var(--tint),0 0 0 6px color-mix(in srgb,var(--tint) 22%,transparent),0 0 24px 4px color-mix(in srgb,var(--tint) 35%,transparent);
opacity:0;transform:scale(1.06);transition:opacity 220ms cubic-bezier(.2,0,0,1),transform 220ms cubic-bezier(.2,0,0,1)}
.mark.on{opacity:1;transform:none}
.mark span{position:absolute;left:-2px;bottom:calc(100% + 8px);max-width:320px;padding:5px 10px;border-radius:999px;background:rgb(20 20 22/.9);color:#f5f5f7;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;
font:500 12px/1.2 -apple-system,BlinkMacSystemFont,"Segoe UI",system-ui,sans-serif;letter-spacing:-.01em;box-shadow:0 0 0 1px color-mix(in srgb,var(--tint) 50%,transparent),0 6px 18px rgb(0 0 0/.28)}
.mark.below span{bottom:auto;top:calc(100% + 8px)}
.mark span:empty{display:none}
@media (prefers-reduced-motion:reduce){.mark{transition:none;transform:none}}
</style></head><body><script>
window.draw=(marks)=>{document.body.textContent="";for(const m of marks){const ring=document.createElement("div");ring.className="mark"+(m.below?" below":"");
Object.assign(ring.style,{left:m.x+"px",top:m.y+"px",width:m.width+"px",height:m.height+"px"});const label=document.createElement("span");label.textContent=m.label;ring.append(label);document.body.append(ring);
requestAnimationFrame(()=>requestAnimationFrame(()=>ring.classList.add("on")))}};
</script></body></html>`;
}

/** The step panel's page: `show(step)` sets it, `action()` settles with "back", "next" or "done". */
export function stepsPage(tint: string): string {
  return `<!doctype html><html><head><meta charset="utf-8"><style>
:root{--tint:${tint};color-scheme:dark}
html,body{margin:0;height:100%;background:transparent;overflow:hidden;user-select:none;font:13px/1.35 -apple-system,BlinkMacSystemFont,"Segoe UI",system-ui,sans-serif;letter-spacing:-.01em}
.panel{position:fixed;inset:6px;display:flex;align-items:center;gap:12px;padding:0 10px 0 16px;border-radius:14px;background:rgb(24 24 27/.94);color:#f5f5f7;
box-shadow:0 0 0 1px color-mix(in srgb,var(--tint) 45%,transparent),0 10px 30px rgb(0 0 0/.35)}
.count{flex:none;color:color-mix(in srgb,var(--tint) 70%,#fff);font-weight:600;font-variant-numeric:tabular-nums}
.text{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
button{flex:none;height:28px;padding:0 12px;border:0;border-radius:8px;background:rgb(255 255 255/.08);color:inherit;font:inherit;font-weight:500;cursor:pointer}
button:hover{background:rgb(255 255 255/.14)}
button.primary{background:var(--tint);color:#fff}
button:disabled{opacity:.35;cursor:default}
</style></head><body><div class="panel"><span class="count"></span><span class="text"></span><button data-a="back">Back</button><button data-a="next" class="primary">Next</button><button data-a="done" aria-label="Close">✕</button></div><script>
let settle=null;
window.action=()=>new Promise((resolve)=>{settle=resolve});
window.show=(step)=>{document.querySelector(".count").textContent=step.index+1+" of "+step.total;document.querySelector(".text").textContent=step.text;document.querySelector(".text").title=step.text;
document.querySelector("[data-a=back]").disabled=step.index===0;document.querySelector("[data-a=next]").textContent=step.index+1===step.total?"Done":"Next"};
document.addEventListener("click",(e)=>{const a=e.target.closest("button")?.dataset.a;if(a&&settle){settle(a);settle=null}});
</script></body></html>`;
}
