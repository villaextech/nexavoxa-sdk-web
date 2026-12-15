/**
 * The widget's whole stylesheet. It lives in the shadow root, so the page's CSS and this one can't
 * reach each other, and it goes in as a constructed stylesheet, which a page's Content-Security-
 * Policy does not block. The colours that depend on the options are the `--nv-*` variables that
 * view.ts sets.
 */
export const CSS = `
:host{all:initial!important}
@media print{:host{display:none!important}}
*,*::before,*::after{box-sizing:border-box}
[hidden]{display:none!important}
.root{--bg:#fff;--fg:#14171f;--soft:#5b6270;--line:#e3e6eb;--fill:#f2f4f7;--bad-bg:#fdecec;--bad-fg:#8f1d1d;
 color:var(--fg);font:400 15px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif;
 text-align:start;-webkit-text-size-adjust:100%}
.root.dark{--bg:#1b1e26;--fg:#f1f3f7;--soft:#a9b1bf;--line:#363b47;--fill:#2a2e39;--bad-bg:#47201f;--bad-fg:#ffd9d6}
button{font:inherit;color:inherit;background:none;border:0;margin:0;padding:0;cursor:pointer;
 -webkit-tap-highlight-color:transparent;touch-action:manipulation}
button:focus-visible,.log:focus-visible{outline:3px solid var(--nv-focus);outline-offset:2px}
svg{display:block;flex:none;width:20px;height:20px;fill:none;stroke:currentColor;stroke-width:2;
 stroke-linecap:round;stroke-linejoin:round}
.sr{position:absolute;width:1px;height:1px;margin:-1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}

.launcher{position:fixed;bottom:calc(var(--nv-bottom) + env(safe-area-inset-bottom,0px));z-index:2147483000;
 display:flex;align-items:center;gap:10px;max-width:min(320px,calc(100vw - 32px));min-width:56px;height:56px;padding:0 20px 0 17px;
 border-radius:28px;background:var(--nv-accent);color:var(--nv-on-accent);font-weight:600;
 border:1px solid var(--nv-edge);box-shadow:0 1px 2px rgb(0 0 0/.25),0 6px 20px rgb(0 0 0/.28);transition:transform .15s}
[dir=rtl] .launcher{padding:0 17px 0 20px}
.launcher:hover{transform:translateY(-2px)}
/* The page around the button can be any colour: a light and a dark ring show on all of them. */
.launcher:focus-visible{outline:3px solid #fff;outline-offset:0;box-shadow:0 0 0 6px #14171f}
.launcher svg{width:22px;height:22px}
.launcher span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.launcher.bare{padding:0;justify-content:center}
.launcher.live::after{content:"";width:10px;height:10px;flex:none;border-radius:50%;background:currentColor;
 animation:blink 1.6s ease-in-out infinite}
.launcher.bare.live::after{position:absolute;top:9px;right:9px}
.right .launcher,.right .panel{right:max(20px,env(safe-area-inset-right,0px))}
.left .launcher,.left .panel{left:max(20px,env(safe-area-inset-left,0px))}

.panel{position:fixed;bottom:calc(var(--nv-bottom) + env(safe-area-inset-bottom,0px));z-index:2147483001;
 display:flex;flex-direction:column;width:min(360px,calc(100vw - 24px));
 max-height:min(560px,calc(100vh - var(--nv-bottom) - 16px));max-height:min(560px,calc(100dvh - var(--nv-bottom) - 16px));
 overflow:auto;overscroll-behavior:contain;background:var(--bg);border:1px solid var(--line);border-radius:18px;
 box-shadow:0 2px 6px rgb(0 0 0/.12),0 16px 44px rgb(0 0 0/.2);animation:rise .18s ease-out}
.panel:focus{outline:none}
header{display:flex;align-items:center;gap:12px;padding:16px 12px 14px 16px;border-bottom:1px solid var(--line)}
[dir=rtl] header{padding:16px 16px 14px 12px}
.orb{position:relative;display:grid;place-items:center;flex:none;width:40px;height:40px;border-radius:50%;
 background:var(--nv-accent);color:var(--nv-on-accent);border:1px solid var(--nv-edge)}
.orb::after{content:"";position:absolute;inset:-1px;border-radius:50%;border:2px solid var(--nv-strong);opacity:0}
.speaking .orb::after{opacity:.9;animation:ring 1.3s ease-out infinite}
.head{flex:1;min-width:0}
.title{font-weight:650;font-size:16px;line-height:1.35;overflow-wrap:anywhere}
.state{font-size:13px;line-height:1.4;color:var(--soft)}
.state:empty{display:none}
.icon{display:grid;place-items:center;flex:none;width:40px;height:40px;border-radius:10px;color:var(--soft)}
.icon:hover{background:var(--fill);color:var(--fg)}

.body{display:flex;flex-direction:column;gap:12px;flex:1 1 auto;min-height:0;padding:16px}
.hint{font-size:13px;color:var(--soft)}
p{margin:0;overflow-wrap:anywhere}
/* Empty but for the moment Turnstile runs. */
::slotted(:empty){display:none!important}
.problem{padding:10px 12px;border-radius:10px;background:var(--bad-bg);color:var(--bad-fg);font-size:14px}
.log{list-style:none;margin:0;padding:2px;flex:1 1 auto;min-height:96px;max-height:300px;overflow-y:auto;
 overscroll-behavior:contain;display:flex;flex-direction:column;gap:8px;border-radius:8px}
.log li{max-width:86%;padding:8px 12px;border-radius:14px;background:var(--fill);overflow-wrap:anywhere;align-self:flex-start;font-size:14px}
.log li.user{align-self:flex-end;background:var(--nv-accent);color:var(--nv-on-accent);border:1px solid var(--nv-edge)}
.log li:first-child{margin-top:auto}

footer{display:flex;flex-wrap:wrap;gap:8px;padding:0 16px 16px}
.btn{display:flex;align-items:center;justify-content:center;gap:8px;flex:1 1 130px;min-height:46px;padding:8px 14px;
 border-radius:12px;border:1px solid var(--line);font-weight:600;font-size:15px}
.btn:hover{background:var(--fill)}
.btn.main{background:var(--nv-accent);color:var(--nv-on-accent);border-color:var(--nv-edge)}
.btn.main:hover{filter:brightness(.94)}
.btn.end{background:#b42318;border-color:#b42318;color:#fff}
.btn.end:hover{background:#97190f}
.btn.end svg{transform:rotate(135deg)}
.btn.on{background:var(--fg);border-color:var(--fg);color:var(--bg)}

@media (max-width:480px){
 .right .launcher,.right .panel{right:12px}
 .left .launcher,.left .panel{left:12px}
 .panel{bottom:calc(12px + env(safe-area-inset-bottom,0px));max-height:calc(100vh - 24px);max-height:calc(100dvh - 24px)}
}
@keyframes rise{from{opacity:0;transform:translateY(10px)}}
@keyframes blink{50%{opacity:.3}}
@keyframes ring{from{transform:scale(1)}to{transform:scale(1.35);opacity:0}}
@media (prefers-reduced-motion:reduce){*,*::before,*::after{animation:none!important;transition:none!important}
 .launcher:hover{transform:none}}
@media (forced-colors:active){.launcher,.panel,.btn,.orb,.log li{border:1px solid ButtonText}
 .launcher:focus-visible{outline-color:Highlight}}
`;
