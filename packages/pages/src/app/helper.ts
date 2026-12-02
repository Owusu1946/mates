/**
 * Runs inside a mate's app, before the page's own scripts: the theme's colours, and `window.mates`,
 * a small client of the MCP Apps bridge (io.modelcontextprotocol/ui) the app talks to its host
 * through. Requests carry string ids ("mates:1"), so a page that brings its own MCP Apps client runs
 * beside this one without their answers crossing.
 *
 *   window.mates = {
 *     theme: "light" | "dark",
 *     send(text): Promise<void>,         // ui/message: as if you said it in the chat
 *     open(url): Promise<void>,          // ui/open-link: in your browser (or beside the chat)
 *     setContext(text): Promise<void>,   // ui/update-model-context: what the mate should know the page shows
 *     state: { get(key), set(key, value?), keys() },   // mates/state/*: saved for whoever is looking
 *     shared: { get(key), set(key, value?), keys(), append(key, item) },  // mates/shared/*: the same for everyone
 *     ask(question): Promise<string>,    // mates/ask: the mate's short answer
 *     data: { get(name) },               // mates/data/get: a snapshot the mate saved from your apps
 *     apps: { call(app, tool, args?) },                // mates/apps/call: a connected app, after a click in the page
 *     onTheme(listener): () => void,
 *   }
 *
 * The page's height goes to the host as it changes (one message a frame at most), plain links
 * open through the host, since the frame can't open windows itself, and what the person selects is
 * offered to the host to quote. In Point mode (the host turns it on) hovering outlines a part of
 * the page and a click picks it; Escape ends it.
 */

export const APP_PROTOCOL_VERSION = "2026-01-26";

/** Shared colours, light and dark, as CSS variables; `data-theme` on <html> pins one. */
export function appThemeStyle(accent: { light: string; dark: string }): string {
  const vars = (t: { bg: string; ink: string; muted: string; soft: string; line: string; accent: string }) =>
    `--mates-bg:${t.bg};--mates-ink:${t.ink};--mates-muted:${t.muted};--mates-soft:${t.soft};--mates-line:${t.line};--mates-accent:${t.accent}`;
  const light = vars({ bg: "#ffffff", ink: "#37352f", muted: "#787774", soft: "#f7f6f3", line: "#e9e9e7", accent: accent.light });
  const dark = vars({ bg: "#191919", ink: "#d4d4d4", muted: "#9b9b9b", soft: "#202020", line: "#2f2f2f", accent: accent.dark });
  const font = `--mates-font:system-ui,-apple-system,"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif;--mates-mono:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace`;
  return `:root{color-scheme:light;${light};${font}}@media (prefers-color-scheme:dark){:root:not([data-theme=light]){color-scheme:dark;${dark}}}:root[data-theme=dark]{color-scheme:dark;${dark}}`;
}

/** The client script. Plain ES2020, no dependencies, kept small: it loads on every app. */
export const APP_HELPER = `(()=>{"use strict";
const rn=window.ReactNativeWebView,pending=new Map,themeListeners=new Set;let n=0,ready,height=0,frame=0;
const post=m=>{m.jsonrpc="2.0";rn?rn.postMessage(JSON.stringify(m)):parent.postMessage(m,"*")};
const call=(method,params={})=>new Promise((resolve,reject)=>{const id="mates:"+ ++n;pending.set(id,{resolve,reject});post({id,method,params})});
const notify=(method,params={})=>post({method,params});
const setTheme=t=>{if(t!=="light"&&t!=="dark")return;api.theme=t;document.documentElement.dataset.theme=t;themeListeners.forEach(l=>{try{l(t)}catch{}})};
const context=c=>{if(c&&c.theme)setTheme(c.theme)};
const receive=d=>{if(!d||d.jsonrpc!=="2.0")return;
 if(typeof d.id==="string"&&pending.has(d.id)&&!d.method){const p=pending.get(d.id);pending.delete(d.id);d.error?p.reject(Object.assign(new Error(d.error.message||"Refused"),{code:d.error.code})):p.resolve(d.result);return}
 if(d.method==="ui/notifications/host-context-changed")context(d.params);
 else if(d.method==="mates/point")point(!!(d.params&&d.params.on));
 else if(d.method==="ui/resource-teardown"&&d.id!==undefined)post({id:d.id,result:{}})};
window.addEventListener("message",e=>{if(e.source===parent)receive(e.data)});
window.__matesReceive=t=>{try{receive(typeof t==="string"?JSON.parse(t):t)}catch{}};
const measure=()=>{frame=0;const h=Math.ceil(Math.max(document.documentElement.scrollHeight,document.body?document.body.scrollHeight:0));if(h!==height){height=h;notify("ui/notifications/size-changed",{height:h})}};
const schedule=()=>{if(!frame)frame=requestAnimationFrame(measure)};
const text=v=>({content:[{type:"text",text:String(v)}]});
const api={theme:matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light",
 send:t=>ready.then(()=>call("ui/message",{role:"user",...text(t)})).then(()=>{}),
 open:u=>ready.then(()=>call("ui/open-link",{url:String(u)})).then(()=>{}),
 setContext:t=>ready.then(()=>call("ui/update-model-context",text(t))).then(()=>{}),
 state:{get:k=>ready.then(()=>call("mates/state/get",{key:String(k)})).then(r=>r&&r.value),
  set:(k,v)=>ready.then(()=>call("mates/state/set",v===undefined?{key:String(k)}:{key:String(k),value:v})).then(()=>{}),
  keys:()=>ready.then(()=>call("mates/state/keys")).then(r=>r&&r.keys||[])},
 shared:{get:k=>ready.then(()=>call("mates/shared/get",{key:String(k)})).then(r=>r&&r.value),
  set:(k,v)=>ready.then(()=>call("mates/shared/set",v===undefined?{key:String(k)}:{key:String(k),value:v})).then(()=>{}),
  keys:()=>ready.then(()=>call("mates/shared/keys")).then(r=>r&&r.keys||[]),
  append:(k,item)=>ready.then(()=>call("mates/shared/append",{key:String(k),item})).then(()=>{})},
 ask:q=>ready.then(()=>call("mates/ask",{prompt:String(q)})).then(r=>r&&r.text||""),
 data:{get:n=>ready.then(()=>call("mates/data/get",{name:String(n)})).then(r=>r&&r.value)},
 apps:{call:(app,tool,args)=>ready.then(()=>call("mates/apps/call",{app:String(app),tool:String(tool),arguments:args||{}})).then(r=>r&&r.result)},
 onTheme:l=>{themeListeners.add(l);return()=>themeListeners.delete(l)}};
Object.defineProperty(window,"mates",{value:Object.freeze(api),enumerable:true});
ready=call("ui/initialize",{protocolVersion:"${APP_PROTOCOL_VERSION}",appInfo:{name:document.title||"page",version:"1"},appCapabilities:{}})
 .then(r=>{context(r&&r.hostContext);notify("ui/notifications/initialized")});
ready.catch(()=>{});
document.addEventListener("click",e=>{const a=e.target&&e.target.closest&&e.target.closest("a[href]");if(!a||e.defaultPrevented)return;const h=a.getAttribute("href");if(!h||h[0]==="#")return;let u;try{u=new URL(h,location.href)}catch{return}if(u.protocol!=="https:"&&u.protocol!=="http:"&&u.protocol!=="mailto:")return;e.preventDefault();api.open(u.href).catch(()=>{})},true);
let picked="",selTimer=0;
document.addEventListener("selectionchange",()=>{clearTimeout(selTimer);selTimer=setTimeout(()=>{const t=String(getSelection()||"").trim().slice(0,1000);if(t!==picked){picked=t;notify("mates/notifications/selection",{text:t})}},400)});
let pointing=false,over=null;
const mark=el=>{if(over)over.removeAttribute("data-mates-point");over=el;if(el)el.setAttribute("data-mates-point","")};
const path=el=>{const p=[];while(el&&el.nodeType===1&&el!==document.body&&p.length<5){let s=el.tagName.toLowerCase();if(el.id){p.unshift(s+"#"+el.id);break}const sib=el.parentElement?[...el.parentElement.children].filter(c=>c.tagName===el.tagName):[];if(sib.length>1)s+=":nth-of-type("+(sib.indexOf(el)+1)+")";p.unshift(s);el=el.parentElement}return p.join(">")};
const onOver=e=>mark(e.target&&e.target.nodeType===1?e.target:null);
const onPick=e=>{e.preventDefault();e.stopPropagation();const el=e.target;if(!el||el.nodeType!==1)return;notify("mates/pointed",{tag:el.tagName,text:(el.innerText||el.textContent||"").slice(0,1000),selector:path(el)})};
const onKey=e=>{if(e.key==="Escape"){point(false);notify("mates/point-ended")}};
const point=on=>{if(on===pointing)return;pointing=on;const f=(on?addEventListener:removeEventListener).bind(window);f("mouseover",onOver,true);f("click",onPick,true);f("keydown",onKey,true);if(!on)mark(null);
 let st=document.getElementById("mates-point-style");if(on&&!st){st=document.createElement("style");st.id="mates-point-style";st.textContent="[data-mates-point]{outline:2px solid var(--mates-accent,#d27e41)!important;outline-offset:2px;cursor:crosshair!important}";document.head.appendChild(st)}};
addEventListener("DOMContentLoaded",()=>{new ResizeObserver(schedule).observe(document.documentElement);schedule()});
addEventListener("load",schedule);
})();`;
