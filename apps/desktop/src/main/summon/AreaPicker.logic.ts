import type { Rect } from "./ScreenContext.logic.ts";

/**
 * Picking part of your screen to ask about (AreaPicker.ts): the display dims, you drag a box, and
 * that part is captured sharp. Esc, a right click or a box too small to mean anything cancels.
 */

/** Smaller than this, a drag was a click. */
export const MIN_AREA = 16;

/** The picker's answer (in the page's points, from the display's top left), or null for none. */
export function parsePicked(value: unknown, display: { width: number; height: number }): Rect | null {
  if (typeof value !== "object" || value === null) return null;
  const { x, y, width, height } = value as Record<string, unknown>;
  if (![x, y, width, height].every((n) => typeof n === "number" && Number.isFinite(n))) return null;
  const left = Math.max(0, x as number);
  const top = Math.max(0, y as number);
  const right = Math.min(display.width, (x as number) + (width as number));
  const bottom = Math.min(display.height, (y as number) + (height as number));
  if (right - left < MIN_AREA || bottom - top < MIN_AREA) return null;
  return { x: left, y: top, width: right - left, height: bottom - top };
}

/** The picker's page: the screen dimmed, the box clear, and `window.picked` settling with it. */
export function areaPage(tint: string, cornerRadius: number): string {
  return `<!doctype html><html><head><meta charset="utf-8"><style>
:root{--tint:${tint};--r:${cornerRadius}px;color-scheme:dark}
html,body{margin:0;height:100%;background:transparent;overflow:hidden;cursor:crosshair;user-select:none}
.dim{position:fixed;inset:0;background:rgb(0 0 0/.32);border-radius:var(--r)}
.box{position:fixed;display:none;border-radius:6px;outline:1.5px solid var(--tint);box-shadow:0 0 0 9999px rgb(0 0 0/.32),0 0 18px 2px color-mix(in srgb,var(--tint) 40%,transparent)}
.picking .dim{display:none}
.picking .box{display:block}
.hint{position:fixed;left:50%;top:22px;transform:translateX(-50%);padding:7px 13px;border-radius:999px;background:rgb(20 20 22/.86);color:#f5f5f7;
font:500 12px/1.2 -apple-system,BlinkMacSystemFont,"Segoe UI",system-ui,sans-serif;letter-spacing:-.01em;white-space:nowrap;pointer-events:none;
box-shadow:0 0 0 1px color-mix(in srgb,var(--tint) 45%,transparent),0 6px 20px rgb(0 0 0/.25)}
.size{position:fixed;display:none;padding:3px 7px;border-radius:6px;background:rgb(20 20 22/.86);color:#f5f5f7;font:500 11px/1.2 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;pointer-events:none}
.picking .size{display:block}
</style></head><body><div class="dim"></div><div class="box"></div><div class="size"></div><div class="hint">Drag over the part to ask about · Esc to cancel</div><script>
let start=null,settle;
window.picked=new Promise((resolve)=>{settle=resolve});
const box=document.querySelector(".box"),size=document.querySelector(".size");
const rect=(e)=>({x:Math.min(start.x,e.clientX),y:Math.min(start.y,e.clientY),width:Math.abs(e.clientX-start.x),height:Math.abs(e.clientY-start.y)});
addEventListener("pointerdown",(e)=>{if(e.button!==0){settle(null);return}start={x:e.clientX,y:e.clientY};document.body.classList.add("picking");draw(e)});
addEventListener("pointermove",(e)=>{if(start)draw(e)});
addEventListener("pointerup",(e)=>{if(start)settle(rect(e))});
addEventListener("keydown",(e)=>{if(e.key==="Escape")settle(null)});
addEventListener("contextmenu",(e)=>{e.preventDefault();settle(null)});
addEventListener("blur",()=>settle(null));
function draw(e){const r=rect(e);Object.assign(box.style,{left:r.x+"px",top:r.y+"px",width:r.width+"px",height:r.height+"px"});
size.textContent=Math.round(r.width)+" × "+Math.round(r.height);Object.assign(size.style,{left:r.x+"px",top:Math.max(4,r.y-26)+"px"})}
</script></body></html>`;
}
