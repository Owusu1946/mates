/**
 * Mates UI: the kit every live page gets, so a page looks designed because the kit is, not because
 * each generation got it right. iOS-standard by default: the system font (SF on Apple devices), the
 * Dynamic Type sizes, inset grouped lists with hairline separators, 44px targets, the system
 * colours in light and dark, and quick, calm motion with no bounce. Tinted with the mate's colour
 * (--mates-accent from helper.ts). The page writes semantic HTML with these classes; anything it
 * styles itself should use these tokens.
 */

export const KIT_CSS = `
:root{
--m-font:-apple-system,BlinkMacSystemFont,"SF Pro Text",system-ui,"Segoe UI Variable Text","Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif;
--m-display:-apple-system,BlinkMacSystemFont,"SF Pro Display",system-ui,"Segoe UI Variable Display","Segoe UI",Roboto,sans-serif;
--m-mono:ui-monospace,"SF Mono",SFMono-Regular,Menlo,Consolas,monospace;
--m-tint:var(--mates-accent,#007aff);
--m-label:light-dark(#000,#fff);
--m-label-2:light-dark(rgb(60 60 67/.6),rgb(235 235 245/.6));
--m-label-3:light-dark(rgb(60 60 67/.3),rgb(235 235 245/.3));
--m-separator:light-dark(rgb(60 60 67/.29),rgb(84 84 88/.65));
--m-bg:light-dark(#f2f2f7,#000);
--m-surface:light-dark(#fff,#1c1c1e);
--m-surface-2:light-dark(#f2f2f7,#2c2c2e);
--m-fill:light-dark(rgb(120 120 128/.2),rgb(120 120 128/.36));
--m-fill-2:light-dark(rgb(118 118 128/.12),rgb(118 118 128/.24));
--m-green:light-dark(#34c759,#30d158);--m-red:light-dark(#ff3b30,#ff453a);--m-orange:light-dark(#ff9500,#ff9f0a);
--m-yellow:light-dark(#ffcc00,#ffd60a);--m-blue:light-dark(#007aff,#0a84ff);--m-teal:light-dark(#30b0c7,#40c8e0);
--m-radius:12px;--m-radius-lg:16px;--m-ease:cubic-bezier(.2,0,0,1);--m-fast:180ms;
}
*,*::before,*::after{box-sizing:border-box}
html{-webkit-text-size-adjust:100%;text-size-adjust:100%}
body{margin:0;background:var(--m-bg);color:var(--m-label);font:400 17px/1.35 var(--m-font);letter-spacing:-.022em;-webkit-font-smoothing:antialiased}
button,input,select,textarea{font:inherit;color:inherit;letter-spacing:inherit}
:where(h1,h2,h3,h4,p,ul,ol,figure){margin:0}
:focus-visible{outline:2px solid var(--m-tint);outline-offset:2px}
.m-num,[data-num]{font-variant-numeric:tabular-nums}
.m-screen{max-width:640px;margin:0 auto;padding:max(12px,env(safe-area-inset-top)) max(16px,env(safe-area-inset-right)) max(24px,env(safe-area-inset-bottom)) max(16px,env(safe-area-inset-left));display:flex;flex-direction:column;gap:24px}
.m-wide{max-width:960px}
.m-large-title{font:700 34px/1.2 var(--m-display);letter-spacing:.011em}
.m-title{font:700 28px/1.22 var(--m-display);letter-spacing:.013em}
.m-title-2{font:700 22px/1.27 var(--m-display);letter-spacing:-.016em}
.m-title-3{font:600 20px/1.25 var(--m-display);letter-spacing:-.017em}
.m-headline{font-weight:600}
.m-callout{font-size:16px;line-height:1.31}
.m-subhead{font-size:15px;line-height:1.33;letter-spacing:-.016em}
.m-footnote{font-size:13px;line-height:1.38;letter-spacing:-.006em}
.m-caption{font-size:12px;line-height:1.33;letter-spacing:0}
.m-secondary{color:var(--m-label-2)}.m-tertiary{color:var(--m-label-3)}.m-tint{color:var(--m-tint)}
.m-positive{color:var(--m-green)}.m-negative{color:var(--m-red)}.m-warning{color:var(--m-orange)}
.m-nav{display:flex;align-items:flex-end;justify-content:space-between;gap:12px;padding-top:8px}
.m-nav p{color:var(--m-label-2);font-size:15px;margin-top:2px}
.m-section{display:flex;flex-direction:column;gap:6px}
.m-section-header{padding:0 16px;font-size:13px;line-height:1.38;color:var(--m-label-2);text-transform:uppercase;letter-spacing:.02em}
.m-section-footer{padding:0 16px;font-size:13px;line-height:1.38;color:var(--m-label-2)}
.m-list{list-style:none;margin:0;padding:0;background:var(--m-surface);border-radius:var(--m-radius);overflow:hidden}
.m-row{position:relative;display:flex;align-items:center;gap:12px;min-height:44px;padding:11px 16px;background:var(--m-surface);text-align:left;width:100%;border:0;color:inherit;text-decoration:none}
.m-row+.m-row::before{content:"";position:absolute;top:0;left:16px;right:0;border-top:.5px solid var(--m-separator)}
.m-row:where(button,a,label){cursor:pointer;transition:background var(--m-fast) var(--m-ease)}
.m-row:where(button,a,label):active{background:var(--m-fill-2)}
.m-row-main{flex:1;min-width:0}
.m-row-main>small,.m-row small{display:block;font-size:15px;color:var(--m-label-2)}
.m-row-value{color:var(--m-label-2);font-variant-numeric:tabular-nums;white-space:nowrap}
.m-row-icon{display:grid;place-items:center;width:29px;height:29px;border-radius:7px;background:var(--m-tint);color:#fff;flex:none}
.m-chevron{color:var(--m-label-3);width:14px;height:14px;flex:none}
.m-card{background:var(--m-surface);border-radius:var(--m-radius-lg);padding:16px}
.m-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:12px}
.m-stack{display:flex;flex-direction:column;gap:12px}.m-hstack{display:flex;align-items:center;gap:12px}
.m-spacer{flex:1}
.m-stat{background:var(--m-surface);border-radius:var(--m-radius-lg);padding:14px 16px;display:flex;flex-direction:column;gap:2px}
.m-stat-value{font:700 28px/1.15 var(--m-display);font-variant-numeric:tabular-nums;letter-spacing:.01em}
.m-stat-label{font-size:13px;color:var(--m-label-2)}
.m-btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;min-height:44px;padding:0 18px;border:0;border-radius:var(--m-radius);background:var(--m-tint);color:#fff;font-weight:600;cursor:pointer;text-decoration:none;transition:opacity var(--m-fast) var(--m-ease),transform var(--m-fast) var(--m-ease)}
.m-btn:active{opacity:.7}.m-btn:disabled{opacity:.35;cursor:default}
.m-btn-lg{min-height:50px;width:100%;font-size:17px;border-radius:14px}
.m-btn-sm{min-height:32px;padding:0 12px;font-size:15px;border-radius:999px}
.m-btn-tinted{background:color-mix(in srgb,var(--m-tint) 15%,transparent);color:var(--m-tint)}
.m-btn-gray{background:var(--m-fill-2);color:var(--m-tint)}
.m-btn-plain{background:none;color:var(--m-tint);padding:0 4px;font-weight:400}
.m-btn-destructive{background:color-mix(in srgb,var(--m-red) 15%,transparent);color:var(--m-red)}
.m-field{display:flex;flex-direction:column;gap:6px}
.m-field>span{font-size:13px;color:var(--m-label-2);padding:0 4px}
.m-input,.m-field :where(input,select,textarea){width:100%;min-height:44px;padding:10px 14px;border:0;border-radius:var(--m-radius);background:var(--m-surface);color:var(--m-label);outline:none;appearance:none}
.m-input::placeholder,.m-field ::placeholder{color:var(--m-label-3)}
.m-list .m-input,.m-row :where(input,select){background:transparent;padding:0;min-height:0;text-align:right}
.m-segmented{display:flex;padding:2px;gap:2px;border-radius:9px;background:var(--m-fill-2)}
.m-segmented>*{flex:1;min-height:32px;border:0;border-radius:7px;background:none;font-size:13px;font-weight:500;cursor:pointer;transition:background var(--m-fast) var(--m-ease)}
.m-segmented>[aria-pressed=true],.m-segmented>[aria-selected=true],.m-segmented>.is-on{background:var(--m-surface);box-shadow:0 1px 3px rgb(0 0 0/.12)}
.m-switch{appearance:none;position:relative;width:51px;height:31px;border-radius:999px;background:var(--m-fill);cursor:pointer;flex:none;transition:background var(--m-fast) var(--m-ease)}
.m-switch::after{content:"";position:absolute;top:2px;left:2px;width:27px;height:27px;border-radius:50%;background:#fff;box-shadow:0 2px 6px rgb(0 0 0/.15);transition:transform var(--m-fast) var(--m-ease)}
.m-switch:checked{background:var(--m-green)}.m-switch:checked::after{transform:translateX(20px)}
.m-stepper{display:inline-flex;border-radius:9px;background:var(--m-fill-2);overflow:hidden}
.m-stepper>button{width:47px;height:32px;border:0;background:none;color:var(--m-label);font-size:20px;cursor:pointer}
.m-stepper>button+button{border-left:.5px solid var(--m-separator)}
.m-slider{width:100%;accent-color:var(--m-tint)}
.m-chip{display:inline-flex;align-items:center;gap:4px;min-height:28px;padding:0 10px;border-radius:999px;background:var(--m-fill-2);font-size:13px;font-weight:500}
.m-badge{display:inline-grid;place-items:center;min-width:20px;height:20px;padding:0 6px;border-radius:999px;background:var(--m-red);color:#fff;font-size:12px;font-weight:600;font-variant-numeric:tabular-nums}
.m-progress{height:4px;border-radius:999px;background:var(--m-fill);overflow:hidden}
.m-progress>i{display:block;height:100%;background:var(--m-tint);border-radius:inherit;transition:width 300ms var(--m-ease)}
.m-empty{display:flex;flex-direction:column;align-items:center;gap:6px;padding:40px 16px;text-align:center;color:var(--m-label-2)}
.m-empty strong{color:var(--m-label);font-size:17px}
.m-divider{border:0;border-top:.5px solid var(--m-separator);margin:0}
.m-tabbar{position:sticky;bottom:0;display:flex;justify-content:space-around;padding:6px 8px max(6px,env(safe-area-inset-bottom));background:color-mix(in srgb,var(--m-surface) 92%,transparent);border-top:.5px solid var(--m-separator)}
.m-tabbar>*{display:flex;flex-direction:column;align-items:center;gap:2px;min-width:64px;border:0;background:none;font-size:10px;font-weight:500;color:var(--m-label-2);cursor:pointer}
.m-tabbar>[aria-current],.m-tabbar>.is-on{color:var(--m-tint)}
.m-sheet{border:0;padding:0;width:100%;max-width:640px;margin:auto auto 0;border-radius:var(--m-radius-lg) var(--m-radius-lg) 0 0;background:var(--m-surface);color:var(--m-label)}
.m-sheet::backdrop{background:rgb(0 0 0/.3)}
.m-sheet[open]{animation:m-up 260ms var(--m-ease)}
.m-icon{width:20px;height:20px;flex:none;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
.m-fade-in{animation:m-fade 220ms var(--m-ease) both}
@keyframes m-fade{from{opacity:0;transform:translateY(4px)}}
@keyframes m-up{from{transform:translateY(100%)}}
@media (prefers-reduced-motion:reduce){*,*::before,*::after{animation-duration:1ms!important;transition-duration:1ms!important}}
`
  .replace(/\n/g, "")
  .trim();

// Generated offline so exported pages carry artwork, not an icon library.
export { KIT_ICON_NAMES, KIT_SPRITE } from "./icon-artwork.js";
