// All UI CSS, injected once as a <style> tag. Everything is sized in em relative to .tr-root,
// whose font-size scales with the STAGE (#app, a size container named "stage" — see index.html and
// src/core/stage.js), never with the viewport: on a phone held upright the stage is CSS-rotated, so
// vw/vh/@media would be wrong. Three layers of rules:
//   1. base            desktop look (1100x650 .. 2560x1440)
//   2. html.tr-touch   touch-first devices: 44px targets, no key hints, HUD re-arranged around the touch controls
//   3. @container stage (max-height:520px)   "compact": phone-landscape layouts (568x320 .. 932x430)
// Safe-area insets are read through --sat/--sar/--sab/--sal (stage top/right/bottom/left), which are
// re-mapped under html.tr-rotated because env() always describes the un-rotated screen.

export const STYLE_ID = 'tr-ui-style';

export const CSS = `
.tr-root{
  --ink:#0b0f22; --navy:#141b3a; --panel:rgba(14,19,44,.82); --line:rgba(255,255,255,.13);
  --cream:#fff6e0; --muted:#a9b3d6; --orange:#ff6b1a; --orange-d:#c2410c; --yellow:#ffd02e;
  --teal:#19d3c5; --pink:#ff3d77; --green:#6ee06a;
  --display:"Arial Black","Avenir Next Heavy","Segoe UI Black","Helvetica Neue",Impact,system-ui,sans-serif;
  --ui:"Outfit Variable","Avenir Next","Segoe UI",system-ui,sans-serif;
  --body:"Avenir Next","Segoe UI",system-ui,-apple-system,"Helvetica Neue",Arial,sans-serif;
  --sat:env(safe-area-inset-top,0px); --sar:env(safe-area-inset-right,0px); --sab:env(safe-area-inset-bottom,0px); --sal:env(safe-area-inset-left,0px);
  --tb:max(44px,3.3em);
  position:absolute; inset:0; overflow:hidden; pointer-events:none; z-index:10;
  font-family:var(--body); font-size:clamp(11px,1.9cqmin,27px); line-height:1.25; color:var(--cream);
  -webkit-font-smoothing:antialiased; user-select:none; -webkit-user-select:none; -webkit-touch-callout:none; -webkit-tap-highlight-color:transparent;
  -webkit-text-size-adjust:100%; text-size-adjust:100%;
}
/* stage rotated 90deg clockwise: stage left = screen top, stage top = screen right, stage right = screen bottom, stage bottom = screen left */
html.tr-rotated .tr-root{--sal:env(safe-area-inset-top,0px); --sat:env(safe-area-inset-right,0px); --sar:env(safe-area-inset-bottom,0px); --sab:env(safe-area-inset-left,0px)}
.tr-root *{box-sizing:border-box}
.tr-layer{position:absolute; inset:0; display:none}
.tr-layer.on{display:block}
.tr-disp{font-family:var(--display); font-weight:900; font-style:italic; text-transform:uppercase; letter-spacing:.02em}

/* ------------------------------------------------------------------ logo */
.tr-logo{position:relative; display:inline-flex; flex-direction:column; align-items:flex-start; font-family:var(--display); font-weight:900; font-style:italic; line-height:.9; filter:drop-shadow(0 .06em .08em rgba(0,0,0,.45))}
.tr-logo-toyz{display:inline-flex; gap:.04em; background:var(--yellow); color:var(--ink); font-size:.36em; letter-spacing:.14em; padding:.2em .5em .16em .6em; border:.14em solid var(--ink); border-radius:.3em; transform:rotate(-5deg) translate(.5em,.34em); box-shadow:.14em .16em 0 var(--ink); position:relative; z-index:2}
.tr-logo-toyz::before{content:""; position:absolute; left:.22em; top:50%; width:.2em; height:.2em; margin-top:-.1em; border-radius:50%; background:var(--ink); opacity:.85}
.tr-logo-toyz span:first-child{margin-left:.3em}
.tr-logo-race{display:flex; align-items:baseline; color:var(--cream); letter-spacing:-.02em; -webkit-text-stroke:.07em var(--ink); paint-order:stroke fill;
  text-shadow:.025em .03em 0 var(--orange),.05em .06em 0 var(--orange),.075em .09em 0 var(--orange),.1em .12em 0 var(--orange-d),.125em .15em 0 var(--ink),.15em .18em 0 var(--ink)}
.tr-logo-race span{display:inline-block}
.tr-logo-race span:nth-child(1){transform:rotate(-4deg)}
.tr-logo-race span:nth-child(2){transform:rotate(3deg) translateY(.02em)}
.tr-logo-race span:nth-child(3){transform:rotate(-2deg) translateY(-.02em); color:var(--yellow)}
.tr-logo-race span:nth-child(4){transform:rotate(2deg) translateY(.015em)}
.tr-logo-car{position:absolute; left:1.95em; top:-.86em; width:2.6em; height:auto; z-index:3; pointer-events:none; transform-origin:30% 70%; animation:tr-logo-car 3.2s ease-in-out infinite}
@keyframes tr-logo-car{0%,100%{transform:rotate(0deg) translate(0,0)}50%{transform:rotate(-2.5deg) translate(-.03em,-.035em)}}
.tr-logo-o{width:.84em; height:.84em; margin:0 .05em 0 .03em; align-self:center; transform:translateY(.015em); filter:drop-shadow(.055em .07em 0 var(--ink))}
.tr-logo-o svg{width:100%; height:100%; display:block; animation:tr-spin 5s linear infinite}
.tr-logo-strip{align-self:stretch; height:.11em; margin:.1em .1em 0 .15em; border-radius:.03em; border:.03em solid var(--ink); transform:skewX(-14deg);
  background:repeating-linear-gradient(90deg,var(--ink) 0 .11em,var(--cream) .11em .22em)}
@keyframes tr-spin{to{transform:rotate(360deg)}}

/* ------------------------------------------------------------------ menu shell */
.tr-menu{pointer-events:none}
.tr-screen{position:absolute; inset:0; display:none; pointer-events:none}
.tr-screen.on{display:block; animation:tr-fade .28s ease-out}
@keyframes tr-fade{from{opacity:0}to{opacity:1}}
.tr-screen.tr-left::before{content:""; position:absolute; inset:0; background:linear-gradient(90deg,rgba(8,11,28,.9) 0%,rgba(8,11,28,.72) 30%,rgba(8,11,28,.25) 50%,rgba(8,11,28,0) 62%)}
.tr-screen.tr-center::before{content:""; position:absolute; inset:0; background:rgba(8,11,28,.62)}
.tr-side{position:absolute; left:calc(2.4em + var(--sal)); top:calc(1.6em + var(--sat)); bottom:calc(3.6em + var(--sab)); width:45%; max-width:44em; min-width:34em; display:flex; flex-direction:column; gap:.7em; pointer-events:auto; animation:tr-slide .3s cubic-bezier(.2,.9,.3,1.1)}
@keyframes tr-slide{from{transform:translateX(-1.6em); opacity:0}to{transform:none; opacity:1}}
.tr-mid{position:absolute; left:50%; top:calc(1.6em + var(--sat)); bottom:calc(3.6em + var(--sab)); width:66em; max-width:calc(100% - 4em - var(--sal) - var(--sar)); transform:translateX(-50%); display:flex; flex-direction:column; gap:.7em; pointer-events:auto}
.tr-head{display:flex; align-items:center; gap:.8em; margin-bottom:.1em}
.tr-backbtn{display:none; flex:none; place-items:center; width:2.1em; height:2.1em; border-radius:.7em; background:rgba(22,27,46,.97); border:.07em solid rgba(255,255,255,.18); box-shadow:0 .3em .8em rgba(0,0,0,.3); color:#fff; font-style:normal; font-size:1.15em; cursor:pointer; pointer-events:auto}
.tr-backbtn:active{transform:scale(.95); background:var(--orange); border-color:transparent; color:#111522}
.tr-bottom{display:flex; flex-direction:column; gap:.7em}
.tr-head h2{margin:0; font-family:var(--display); font-weight:900; font-style:italic; text-transform:uppercase; font-size:2.1em; letter-spacing:.01em; color:var(--cream); -webkit-text-stroke:.14em var(--ink); paint-order:stroke fill; text-shadow:.06em .08em 0 var(--orange),.11em .14em 0 var(--ink)}
.tr-chip{display:inline-block; font-family:var(--display); font-weight:900; font-style:italic; text-transform:uppercase; font-size:.78em; letter-spacing:.08em; padding:.3em .7em .26em; border-radius:.5em; background:var(--teal); color:var(--ink); border:.16em solid var(--ink); box-shadow:.12em .14em 0 var(--ink); white-space:nowrap}
.tr-chip.y{background:var(--yellow)} .tr-chip.p{background:var(--pink); color:#fff} .tr-chip.o{background:var(--orange)}
.tr-card{background:var(--panel); border:.14em solid var(--line); border-radius:1em; padding:.9em 1.1em; -webkit-backdrop-filter:blur(8px); backdrop-filter:blur(8px); box-shadow:0 .5em 1.4em rgba(0,0,0,.35)}
.tr-list{display:flex; flex-direction:column; gap:.55em}

/* buttons: flat dark panels with a thin border. Focus: an orange ring and a small lift. Start / Next / Confirm
   (.tr-go) are solid orange, danger buttons solid pink. Icons are line drawings in the text colour. */
.tr-btn{position:relative; display:flex; align-items:center; justify-content:space-between; gap:1em; padding:.62em 1.1em .6em; background:rgba(22,27,46,.97); border:.07em solid rgba(255,255,255,.14); border-radius:.75em; color:#fff; cursor:pointer; pointer-events:auto; box-shadow:0 .4em 1em rgba(0,0,0,.28); transition:transform .14s ease,box-shadow .14s ease,background-color .14s ease,border-color .14s ease}
.tr-btn-l{font-family:var(--ui); font-weight:700; font-size:1.15em; letter-spacing:.01em; white-space:nowrap}
.tr-btn-s{font-family:var(--ui); font-size:.8em; color:#b6bccb; text-align:right; font-weight:500}
.tr-btn.tr-has-ic{padding-left:.9em}
.tr-btn-ic{flex:none; display:grid; place-items:center; width:1.45em; height:1.45em; margin-right:-.3em; color:#fff}
.tr-btn-ic + .tr-btn-l{margin-right:auto}
.tr-btn-icsvg{width:1.4em; height:1.4em; display:block}
.tr-btn:hover{border-color:rgba(255,255,255,.3)}
.tr-btn.tr-focus{background:rgba(31,37,62,.98); border-color:var(--orange); box-shadow:0 0 0 .1em var(--orange), 0 .5em 1.2em rgba(0,0,0,.35); transform:translateY(-.08em)}
.tr-btn.tr-focus .tr-btn-s{color:#dde0ea}
.tr-btn.tr-focus .tr-btn-ic{color:var(--orange)}
.tr-btn.tr-off{opacity:.5}
.tr-ver{opacity:.6; font-weight:600; letter-spacing:0; text-transform:none}
.tr-btn.tr-off.tr-focus{opacity:.75}
.tr-btn.tr-go{background:var(--orange); border-color:transparent; color:#111522; justify-content:center}
.tr-btn.tr-go .tr-btn-l{font-size:1.3em; font-weight:800}
.tr-btn.tr-go .tr-btn-ic{color:inherit}
.tr-btn.tr-go.tr-focus{background:#ff8434; box-shadow:0 0 0 .12em #fff, 0 .5em 1.4em rgba(255,107,26,.45)}
.tr-btn.tr-small{padding:.4em 1em .38em}
.tr-btn.tr-small .tr-btn-l{font-size:1em}
.tr-btn:active, .tr-btn.tr-focus:active{transform:translateY(.06em) scale(.985)}

/* rows (selectors / sliders / inputs) */
.tr-row{display:flex; align-items:center; justify-content:space-between; gap:1em; padding:.42em .7em .42em 1em; border-radius:.7em; border:.14em solid transparent; background:rgba(255,255,255,.05); cursor:pointer; pointer-events:auto; transition:background .1s,border-color .1s}
.tr-row-l{font-family:var(--display); font-weight:900; font-style:italic; text-transform:uppercase; font-size:.95em; letter-spacing:.05em; color:var(--muted)}
.tr-row.tr-focus{background:rgba(255,107,26,.12); border-color:var(--orange); box-shadow:0 0 1em rgba(255,107,26,.18)}
.tr-row.tr-focus .tr-row-l{color:#fff}
.tr-sel{display:flex; align-items:center; gap:.3em}
.tr-sel b{min-width:6.2em; text-align:center; font-family:var(--display); font-weight:900; font-style:italic; text-transform:uppercase; font-size:1.05em}
.tr-arr{display:grid; place-items:center; width:1.7em; height:1.7em; border-radius:.45em; font-style:normal; font-size:.8em; color:var(--cream); background:rgba(255,255,255,.1); transition:transform .1s,background .1s}
.tr-arr:hover{background:var(--yellow); color:var(--ink)}
.tr-arr.off{opacity:.25}
.tr-row.tr-focus .tr-arr{background:rgba(255,107,26,.28)}
.tr-row.tr-focus .tr-arr:hover{background:var(--orange); color:#111522}
.tr-arr.bump{animation:tr-bump .16s}
@keyframes tr-bump{50%{transform:scale(1.35)}}
.tr-slider{position:relative; width:13em; height:1.5em; display:flex; align-items:center; touch-action:none}
.tr-slider::before{content:""; position:absolute; left:0; right:0; height:.55em; border-radius:.3em; background:rgba(255,255,255,.14); border:.1em solid var(--ink)}
.tr-slider-fill{position:absolute; left:0; height:.55em; border-radius:.3em; background:linear-gradient(90deg,var(--teal),var(--yellow)); border:.1em solid var(--ink)}
.tr-slider-knob{position:absolute; width:1.15em; height:1.15em; margin-left:-.57em; border-radius:50%; background:var(--cream); border:.2em solid var(--ink); box-shadow:0 .12em 0 var(--ink)}
.tr-row.tr-focus .tr-slider-knob{background:var(--orange)}
.tr-val{min-width:2.6em; text-align:right; font-family:var(--display); font-weight:900; font-style:italic; font-variant-numeric:tabular-nums}
.tr-rowr{display:flex; align-items:center; gap:.8em}
.tr-row-act .tr-row-l small{display:block; margin-top:.15em; font-family:inherit; font-size:.72em; font-weight:700; font-style:normal; text-transform:none; letter-spacing:0; color:var(--muted); opacity:.8}
.tr-act{flex:none; padding:.32em .8em .28em; border-radius:.6em; border:.14em solid var(--line); font-family:var(--display); font-weight:900; font-style:italic; text-transform:uppercase; font-size:.85em; letter-spacing:.04em; white-space:nowrap; color:var(--cream)}
.tr-act.hot{background:var(--yellow); color:var(--ink); border-color:var(--ink); box-shadow:0 .16em 0 var(--ink)}
.tr-act.busy{opacity:.65}
.tr-row-act.tr-focus .tr-act:not(.hot){border-color:var(--yellow); color:var(--yellow)}
.tr-input{width:11em; font:inherit; font-family:var(--display); font-weight:900; font-style:italic; font-size:1.05em; color:var(--cream); text-align:center; background:rgba(0,0,0,.35); border:.14em solid var(--line); border-radius:.5em; padding:.28em .5em; outline:none; user-select:text; -webkit-user-select:text}
.tr-input:focus{border-color:var(--yellow); background:rgba(0,0,0,.6); box-shadow:0 0 0 .16em rgba(255,208,46,.35)}

/* hints bar */
.tr-hints{position:absolute; left:calc(2.4em + var(--sal)); bottom:calc(1.1em + var(--sab)); display:flex; gap:1.3em; align-items:center; font-size:.82em; font-weight:700; color:var(--muted); text-shadow:0 .08em .2em rgba(0,0,0,.8); letter-spacing:.03em}
.tr-hints span{display:flex; align-items:center; gap:.4em}
.tr-key{display:inline-grid; place-items:center; min-width:1.75em; height:1.75em; padding:0 .45em; font-family:var(--body); font-style:normal; font-weight:800; font-size:.9em; color:var(--ink); background:var(--cream); border:.14em solid var(--ink); border-radius:.4em; box-shadow:0 .16em 0 var(--ink); white-space:nowrap}

/* ------------------------------------------------------------------ title */
.tr-title::before{content:""; position:absolute; inset:0; background:radial-gradient(ellipse at 50% 40%,rgba(8,11,28,.05) 0%,rgba(8,11,28,.5) 70%,rgba(8,11,28,.82) 100%)}
.tr-title-in{position:absolute; inset:0; display:flex; flex-direction:column; align-items:center; justify-content:center; gap:1.4em; pointer-events:auto; cursor:pointer; padding-bottom:3em}
.tr-title .tr-logo{font-size:9.6em; animation:tr-logo-in .7s cubic-bezier(.2,1.2,.3,1) both}
@keyframes tr-logo-in{from{transform:scale(.6) rotate(-6deg); opacity:0}to{transform:none; opacity:1}}
.tr-tagline{font-family:var(--display); font-weight:900; font-style:italic; text-transform:uppercase; letter-spacing:.32em; font-size:1em; color:var(--cream); text-shadow:0 .1em .3em rgba(0,0,0,.9); opacity:.92; margin-top:.4em}
.tr-tagline i{color:var(--yellow); font-style:normal; margin:0 .5em}
.tr-press{margin-top:2.2em; display:flex; align-items:center; gap:.7em; font-family:var(--display); font-weight:900; font-style:italic; text-transform:uppercase; font-size:1.5em; letter-spacing:.14em; color:var(--cream); -webkit-text-stroke:.12em var(--ink); paint-order:stroke fill; animation:tr-pulse 1.3s ease-in-out infinite}
.tr-press .tr-key{font-size:.62em; -webkit-text-stroke:0; letter-spacing:.06em; padding:0 .7em; background:var(--yellow)}
@keyframes tr-pulse{0%,100%{opacity:1; transform:scale(1)}50%{opacity:.55; transform:scale(.97)}}
.tr-foot{position:absolute; right:calc(2.4em + var(--sar)); bottom:calc(1.1em + var(--sab)); font-size:.75em; font-weight:700; color:var(--muted); letter-spacing:.14em; text-transform:uppercase; text-shadow:0 .08em .2em rgba(0,0,0,.8)}

/* ------------------------------------------------------------------ main menu */
.tr-hubscr::before{content:""; position:absolute; inset:0; background:linear-gradient(180deg,rgba(9,11,20,.74) 0%,rgba(9,11,20,.58) 45%,rgba(9,11,20,.8) 100%)}
.tr-wordmark{position:absolute; left:calc(2.6em + var(--sal)); top:calc(.95em + var(--sat)); font-family:var(--ui); font-weight:800; font-size:2.05em; letter-spacing:.03em; line-height:1; color:#fff; animation:tr-slide .3s cubic-bezier(.2,.9,.3,1) both}
.tr-wordmark span{color:var(--orange)}
.tr-hub{position:absolute; left:calc(2.6em + var(--sal)); right:calc(2.6em + var(--sar)); top:calc(6.4em + var(--sat)); bottom:calc(3.6em + var(--sab)); max-width:84em; max-height:40em; margin:0 auto; display:grid; grid-template-columns:2fr 1fr 1fr; grid-template-rows:1fr 1fr auto; gap:1em; font-family:var(--ui); pointer-events:auto; animation:tr-hub-in .36s cubic-bezier(.2,.9,.3,1) both}
@keyframes tr-hub-in{from{opacity:0; transform:translateY(.8em)}to{opacity:1; transform:none}}
.tr-tile{position:relative; display:flex; flex-direction:column; justify-content:space-between; gap:.6em; min-width:0; min-height:0; padding:1.3em 1.4em; border-radius:1.3em; background:rgba(22,27,46,.97); border:.07em solid rgba(255,255,255,.14); color:#fff; cursor:pointer; overflow:hidden; box-shadow:0 .6em 1.6em rgba(0,0,0,.3); transition:transform .16s ease,box-shadow .16s ease,border-color .16s ease}
.tr-tile:hover{border-color:rgba(255,255,255,.3)}
.tr-tile.tr-focus{outline:.18em solid var(--orange); outline-offset:.2em; transform:translateY(-.25em); box-shadow:0 1em 2.2em rgba(0,0,0,.45)}
.tr-tile:active{transform:translateY(0) scale(.99)}
.tr-tile.tr-off{opacity:.5}
.tr-tile.tr-off.tr-focus{opacity:.75}
.tr-tile-ic{display:block; flex:none; width:2.2em; height:2.2em; color:#fff; transition:color .16s}
.tr-tile-ic .tr-btn-icsvg{width:100%; height:100%}
.tr-tile.tr-focus .tr-tile-ic{color:var(--orange)}
.tr-tile-t{display:flex; flex-direction:column; gap:.3em; min-width:0}
.tr-tile-t b{font-size:1.6em; font-weight:700; line-height:1.1; white-space:nowrap; overflow:hidden; text-overflow:ellipsis}
.tr-tile-s{font-size:.95em; font-weight:500; line-height:1.3; color:#b6bccb}
.tr-tile.tr-tile-hero{padding:0; gap:0; justify-content:flex-end; background:#141828}
.tr-tile-hero .tr-tile-pic{object-position:50% 30%}
.tr-tile-hero .tr-tile-shade{background:linear-gradient(180deg,rgba(14,18,32,.25) 0%,rgba(14,18,32,0) 22%,rgba(14,18,32,0) 50%,rgba(14,18,32,.8) 74%,rgba(14,18,32,.97) 100%)}
.tr-tile-hero > .tr-tile-bar{z-index:1}
.tr-tile-bar{position:relative; flex:none; display:flex; flex-direction:column; gap:.2em; padding:1em 8.2em 1.15em 1.4em; background:none}
.tr-tile-bar small{font-size:.8em; font-weight:700; letter-spacing:.2em; text-transform:uppercase; color:var(--orange)}
.tr-tile-bar b{font-size:2.5em; font-weight:800; line-height:1.05; white-space:nowrap}
.tr-tile-play{position:absolute; right:1.3em; bottom:1.2em; display:flex; align-items:center; gap:.35em; padding:.5em 1.15em .5em .85em; border-radius:2em; background:var(--orange); color:#111522; font-weight:800; font-size:1.05em}
.tr-tile-play .tr-btn-icsvg{width:1.05em; height:1.05em}
.tr-hub-low{grid-column:1 / -1; grid-row:3; display:grid; grid-template-columns:2fr 1fr 1fr; gap:inherit; min-height:6.6em}
.tr-tile-wide{flex-direction:row; align-items:center; justify-content:flex-start; gap:1em; padding:1em 1.3em}
.tr-tile-wide.span{grid-column:span 2}
.tr-hub-small{display:grid; grid-template-columns:1fr 1fr; gap:inherit; min-height:0}
.tr-hub-low.solo .tr-hub-small{grid-column:1 / -1}
/* 4:3 and other narrow screens: the Garage tile gives up some width so "Leaderboards" fits beside it */
@container stage (max-aspect-ratio:3/2){
  .tr-hub-low{grid-template-columns:1.4fr 1fr 1fr}
}
.tr-tile-pic{position:absolute; inset:0; width:100%; height:100%; object-fit:cover; object-position:50% 45%; pointer-events:none; transition:transform .45s cubic-bezier(.2,.9,.3,1)}
.tr-tile-shade{position:absolute; inset:0; pointer-events:none; background:linear-gradient(180deg,rgba(14,18,32,.35) 0%,rgba(14,18,32,0) 26%,rgba(14,18,32,0) 42%,rgba(14,18,32,.82) 72%,rgba(14,18,32,.97) 100%)}
.tr-has-pic > .tr-tile-ic, .tr-has-pic > .tr-tile-t{position:relative; z-index:1}
.tr-has-pic .tr-tile-t b{text-shadow:0 .08em .5em rgba(0,0,0,.45)}
.tr-has-pic .tr-tile-s{color:#cfd3de}
.tr-tile-mode.tr-has-pic .tr-tile-ic{width:2.7em; height:2.7em; padding:.5em; border-radius:.8em; background:rgba(14,18,32,.82); border:.07em solid rgba(255,255,255,.16)}
.tr-tile.tr-focus .tr-tile-pic{transform:scale(1.06)}
.tr-tile.tr-off .tr-tile-pic, .tr-tile-wide.tr-off .tr-tile-pic{filter:grayscale(1) brightness(.6)}
.tr-tile-wide .tr-tile-pic{left:auto; width:52%; object-position:50% 50%; filter:brightness(.85); -webkit-mask-image:linear-gradient(90deg,transparent 0%,#000 60%); mask-image:linear-gradient(90deg,transparent 0%,#000 60%)}
.tr-tile-wide .tr-tile-shade{background:linear-gradient(90deg,rgba(22,27,46,.9) 0%,rgba(22,27,46,.55) 55%,rgba(22,27,46,0) 85%)}
.tr-tile-small{align-items:center; justify-content:center; gap:.45em; padding:.8em .5em; text-align:center}
.tr-tile-small .tr-tile-s{display:none}
.tr-tile-small .tr-tile-t b{font-size:1em}
.tr-tile-small .tr-tile-ic{width:1.9em; height:1.9em}

/* ------------------------------------------------------------------ car select */
.tr-cargrid{display:grid; grid-template-columns:repeat(4,1fr); gap:.45em}
.tr-cartile{position:relative; display:flex; flex-direction:column; align-items:center; gap:.1em; padding:.45em .3em .4em; border-radius:.8em; background:rgba(22,27,46,.95); border:.07em solid rgba(255,255,255,.14); box-shadow:0 .3em .8em rgba(0,0,0,.25); cursor:pointer; pointer-events:auto; transition:transform .14s ease,border-color .14s ease,background-color .14s ease}
.tr-carsvg{width:4.6em; height:2.45em; display:block; overflow:visible}
.tr-carimg{width:5.6em; height:3.17em; display:block; object-fit:contain; margin:-.4em 0 -.3em; pointer-events:none}
.tr-cartile.sel .tr-carimg{filter:drop-shadow(0 .08em 0 rgba(11,15,34,.25))}
.tr-cartile span{font-family:var(--ui); font-weight:700; font-size:.78em; letter-spacing:.01em; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; max-width:100%}
.tr-cartile.sel{background:rgba(36,42,70,.98); border-color:rgba(255,107,26,.75); color:#fff; transform:translateY(-.15em); box-shadow:0 .6em 1.2em rgba(0,0,0,.35)}
.tr-focus > .tr-cartile.sel{border-color:var(--orange); box-shadow:0 0 0 .1em var(--orange), 0 .6em 1.2em rgba(0,0,0,.35)}
@keyframes tr-ring{50%{opacity:.45}}
.tr-cardetail{display:flex; flex-direction:column; gap:.45em}
.tr-cd-top{display:flex; align-items:center; justify-content:space-between; gap:.8em}
.tr-cd-name{font-family:var(--display); font-weight:900; font-style:italic; text-transform:uppercase; font-size:1.9em; line-height:1; letter-spacing:.01em}
.tr-cd-tag{font-size:.95em; color:var(--muted); font-weight:600; font-style:italic; min-height:1.25em}
.tr-swatch{display:inline-block; width:.62em; height:.62em; border-radius:50%; border:.1em solid var(--ink); margin-right:.35em; vertical-align:.06em; box-shadow:0 0 0 .08em rgba(255,255,255,.5)}
.tr-stats{display:grid; grid-template-columns:auto 1fr auto; gap:.42em .8em; align-items:center; margin-top:.15em}
.tr-stats label{font-family:var(--display); font-weight:900; font-style:italic; text-transform:uppercase; font-size:.78em; letter-spacing:.08em; color:var(--muted)}
.tr-bar{position:relative; height:.85em; border-radius:.3em; background:rgba(255,255,255,.1); border:.1em solid var(--ink); overflow:hidden; transform:skewX(-14deg)}
.tr-bar i{position:absolute; left:0; top:0; bottom:0; width:0; background:linear-gradient(90deg,var(--teal),var(--yellow) 70%,var(--orange)); background-size:var(--bw,100%) 100%; transition:width .45s cubic-bezier(.2,.9,.25,1.15)}
.tr-bar::after{content:""; position:absolute; inset:0; background:repeating-linear-gradient(90deg,transparent 0 calc(10% - .12em),rgba(11,15,34,.85) calc(10% - .12em) 10%)}
.tr-stats b{font-family:var(--display); font-weight:900; font-style:italic; font-size:.9em; min-width:1.4em; text-align:right; font-variant-numeric:tabular-nums}

/* ------------------------------------------------------------------ track select */
.tr-trkpick{position:relative; display:flex; align-items:center; gap:.5em; padding:.45em .5em 1.05em; border-radius:.9em; background:rgba(22,27,46,.97); color:#fff; border:.07em solid rgba(255,255,255,.14); box-shadow:0 .4em 1em rgba(0,0,0,.3); pointer-events:auto; touch-action:pan-y; transition:border-color .14s ease,box-shadow .14s ease}
.tr-trkpick.tr-focus{border-color:var(--orange); box-shadow:0 0 0 .1em var(--orange), 0 .5em 1.2em rgba(0,0,0,.35)}
.tr-pick-arr{flex:none; display:grid; place-items:center; width:2.4em; height:2.4em; border-radius:.75em; background:rgba(22,27,46,.97); color:#fff; border:.07em solid rgba(255,255,255,.18); box-shadow:0 .3em .8em rgba(0,0,0,.3); font-style:normal; font-size:1.05em; cursor:pointer; transition:transform .15s ease,background-color .15s ease,border-color .15s ease}
.tr-pick-arr:hover{background:var(--orange); border-color:transparent; color:#111522; transform:scale(1.06)}
.tr-pick-arr:active{transform:scale(.96)}
.tr-pick-mid{flex:1; min-width:0; display:flex; align-items:center; gap:.7em; animation:tr-pick-in .22s cubic-bezier(.2,.9,.3,1.2)}
@keyframes tr-pick-in{from{opacity:0; transform:translateX(.8em)}to{opacity:1; transform:none}}
.tr-pick-mid > .tr-trknum{width:2.2em; height:2.2em; font-size:1.05em}
.tr-pick-txt{flex:1; min-width:0; display:flex; flex-direction:column; gap:.15em}
.tr-pick-txt .tr-trkname{font-size:1.45em; white-space:nowrap; overflow:hidden; text-overflow:ellipsis}
.tr-pick-sub{display:flex; align-items:center; gap:.8em}
.tr-pick-n{font-family:var(--display); font-weight:900; font-style:italic; font-size:.78em; letter-spacing:.06em; opacity:.6}
.tr-pick-mid > .tr-medal{font-size:.95em; flex:none}
.tr-pick-dots{position:absolute; left:0; right:0; bottom:.35em; display:flex; justify-content:center; gap:.32em}
.tr-pick-dots i{width:.5em; height:.5em; border-radius:50%; background:rgba(255,255,255,.25); cursor:pointer; transition:width .15s,background .15s}
.tr-pick-dots i.on{width:1.3em; border-radius:.3em; background:var(--orange)}
.tr-trknum{display:grid; place-items:center; flex:none; width:1.9em; height:1.9em; border-radius:50%; background:var(--orange); color:#fff; border:.15em solid var(--ink); font-family:var(--display); font-weight:900; font-style:italic; font-size:1em}
.tr-trkname{font-family:var(--display); font-weight:900; font-style:italic; text-transform:uppercase; font-size:.98em; line-height:1.05; letter-spacing:.02em}
.tr-stars{display:inline-flex; gap:.08em; font-size:.85em; line-height:1}
.tr-stars i{font-style:normal; color:rgba(128,128,150,.45)}
.tr-stars i.on{color:var(--orange); text-shadow:0 0 .02em var(--ink)}
.tr-trkdetail{display:flex; flex-direction:column; gap:.45em}
.tr-td-top{display:flex; gap:.9em; align-items:center}
.tr-td-info{flex:1; min-width:0; display:flex; flex-direction:column; gap:.45em}
.tr-td-map{flex:none; width:6.2em; height:6.2em; overflow:visible; animation:tr-pick-in .25s ease-out}
.tr-td-map path{fill:none; stroke-linejoin:round; stroke-linecap:round}
.tr-td-map .o{stroke:var(--ink); stroke-width:9}
.tr-td-map .f{stroke:var(--cream); stroke-width:5.5}
.tr-td-map .d{stroke:#3a4474; stroke-width:1.4; stroke-dasharray:3 4}
.tr-td-map .bo{stroke:var(--ink); stroke-width:7.7}
.tr-td-map .bf{stroke:#b8f0d2; stroke-width:4.5}
.tr-td-map .s{fill:var(--orange); stroke:var(--ink); stroke-width:2}
.tr-td-desc{font-size:.95em; color:var(--cream); opacity:.9; min-height:2.5em; line-height:1.3}
.tr-td-meta{display:flex; gap:1.6em; align-items:flex-end}
.tr-meta{display:flex; flex-direction:column; gap:.1em}
.tr-meta small{font-family:var(--display); font-weight:900; font-style:italic; text-transform:uppercase; font-size:.68em; letter-spacing:.1em; color:var(--muted)}
.tr-meta b{font-family:var(--display); font-weight:900; font-style:italic; font-size:1.15em; font-variant-numeric:tabular-nums}
.tr-meta b.rec{color:var(--yellow)}
.tr-rows{display:flex; flex-direction:column; gap:.35em}
/* two selector rows side by side (championship: difficulty + opponents) */
.tr-pair{display:grid; grid-template-columns:1fr 1fr; gap:.5em}
.tr-pair .tr-row{padding-left:.8em; padding-right:.5em; gap:.4em}
.tr-pair .tr-sel b{min-width:5.8em; white-space:nowrap}

/* ------------------------------------------------------------------ options / controls */
.tr-options .tr-mid{width:46em; justify-content:center}
.tr-controls .tr-mid{justify-content:center}
.tr-cols{display:grid; grid-template-columns:1.05fr 1fr; gap:.9em}
.tr-cols h3{margin:0 0 .6em; font-family:var(--display); font-weight:900; font-style:italic; text-transform:uppercase; font-size:1em; letter-spacing:.1em; color:var(--yellow)}
.tr-keys{display:grid; grid-template-columns:auto 1fr; gap:.55em 1em; align-items:center; font-weight:600; font-size:.98em}
.tr-keys .k{display:flex; gap:.3em; align-items:center; flex-wrap:wrap}
.tr-keys .k em{font-style:normal; color:var(--muted); font-size:.8em; margin:0 .1em}
.tr-items{display:flex; flex-direction:column; gap:.5em}
.tr-item{display:flex; gap:.7em; align-items:center}
.tr-item-ic{flex:none; display:grid; place-items:center; width:2.3em; height:2.3em; border-radius:.6em; background:rgba(255,255,255,.1); border:.14em solid var(--ink); font-size:1.15em}
.tr-item b{display:block; font-family:var(--display); font-weight:900; font-style:italic; text-transform:uppercase; font-size:.9em; letter-spacing:.03em}
.tr-item small{display:block; font-size:.82em; color:var(--muted); line-height:1.25}
.tr-foot-row{display:flex; justify-content:center; flex-wrap:wrap; gap:.8em; margin-top:.3em}
.tr-foot-row .tr-btn{min-width:14em; justify-content:center}
.tr-foot-row .tr-btn.tr-focus{transform:scale(1.04)}
.tr-foot-row .tr-btn.tr-focus::before{display:none}

/* ------------------------------------------------------------------ HUD */
.tr-hud{pointer-events:none; font-family:var(--display); font-weight:900; font-style:italic}
.tr-hud .tr-st{-webkit-text-stroke:.16em var(--ink); paint-order:stroke fill}
.tr-h-pos{position:absolute; left:calc(1.6em + var(--sal)); top:calc(1.1em + var(--sat)); display:flex; align-items:flex-end; gap:.5em; transform:rotate(-3deg); transform-origin:left top}
.tr-h-posn{font-size:5.4em; line-height:.85; color:var(--cream); -webkit-text-stroke:.09em var(--ink); paint-order:stroke fill; text-shadow:.045em .06em 0 var(--orange),.08em .1em 0 var(--ink)}
.tr-h-posn sup{font-size:.42em; vertical-align:.95em; margin-left:.04em; letter-spacing:.02em}
.tr-h-pos.p1 .tr-h-posn{color:var(--yellow)}
.tr-h-post{font-size:1.7em; color:var(--cream); opacity:.95; padding-bottom:.1em}
.tr-h-pos.pop .tr-h-posn{animation:tr-pop .35s cubic-bezier(.2,1.6,.4,1)}
/* place gained / lost: an arrow beside the number that pops in and fades */
.tr-h-posd{align-self:center; width:1.5em; height:1.7em; opacity:0; filter:drop-shadow(.08em .1em 0 var(--ink))}
.tr-h-posd.up{background:#3fe07a; clip-path:polygon(50% 0,100% 55%,68% 55%,68% 100%,32% 100%,32% 55%,0 55%)}
.tr-h-posd.down{background:#ff4d5e; clip-path:polygon(32% 0,68% 0,68% 45%,100% 45%,50% 100%,0 45%,32% 45%)}
.tr-h-posd.run{animation:tr-posd 1.3s ease-out both}
@keyframes tr-posd{0%{opacity:0; transform:translateY(.5em) scale(.6)}15%{opacity:1; transform:none}70%{opacity:1}100%{opacity:0; transform:translateY(-.3em)}}
.tr-h-posd.down.run{animation-name:tr-posdd}
@keyframes tr-posdd{0%{opacity:0; transform:translateY(-.5em) scale(.6)}15%{opacity:1; transform:none}70%{opacity:1}100%{opacity:0; transform:translateY(.3em)}}
@keyframes tr-pop{0%{transform:scale(1.5)}100%{transform:scale(1)}}
.tr-h-lap{position:absolute; left:calc(1.7em + var(--sal)); top:calc(7.6em + var(--sat)); display:flex; align-items:baseline; gap:.5em; padding:.3em .9em .26em .8em; background:rgba(11,15,34,.72); border:.14em solid var(--ink); border-radius:.6em; transform:skewX(-8deg)}
.tr-h-lap small{font-size:.8em; letter-spacing:.14em; color:var(--yellow)}
.tr-h-lap b{font-size:1.5em; font-variant-numeric:tabular-nums}
.tr-h-lap.final{background:var(--orange)}
/* the gap to the best lap so far, for a few seconds after each lap */
.tr-h-lapd{font-style:normal; font-weight:800; font-size:1.05em; font-variant-numeric:tabular-nums; padding:.05em .4em; border-radius:.35em; display:none}
.tr-h-lapd.ahead{display:inline-block; background:#1f9d55; color:#fff}
.tr-h-lapd.behind{display:inline-block; background:#c9303e; color:#fff}
.tr-h-lapd.run{animation:tr-lapd 3.2s ease-out both}
@keyframes tr-lapd{0%{opacity:0; transform:scale(.6)}8%{opacity:1; transform:scale(1.1)}14%{transform:none}85%{opacity:1}100%{opacity:0}}
.tr-h-lap.final small{color:var(--ink)}
.tr-h-times{position:absolute; right:calc(1.4em + var(--sar)); top:calc(1.1em + var(--sat)); display:grid; grid-template-columns:auto auto; gap:.12em .8em; align-items:baseline; padding:.55em .95em .5em; background:rgba(11,15,34,.72); border:.14em solid var(--ink); border-radius:.7em; font-variant-numeric:tabular-nums}
.tr-h-times small{font-size:.7em; letter-spacing:.14em; color:var(--muted); text-align:right}
.tr-h-times b{font-size:1.2em; text-align:right; min-width:4.6em}
.tr-h-times b.big{font-size:1.75em; color:var(--cream)}
.tr-h-times b.best{color:var(--yellow)}
.tr-h-times .dim{opacity:.75}
.tr-h-top{position:absolute; left:50%; top:calc(1.1em + var(--sat)); transform:translateX(-50%); display:flex; flex-direction:column; align-items:center; gap:.5em}
.tr-h-toprow{display:flex; align-items:stretch; gap:.6em}
.tr-h-item{position:relative; display:flex; align-items:center; gap:.7em; padding:.4em .9em .4em .45em; background:rgba(11,15,34,.72); border:.14em solid var(--ink); border-radius:.9em; min-width:11.5em}
.tr-h-lvl{display:none; position:absolute; right:-.6em; bottom:-.45em; font-size:.44em; font-style:italic; line-height:1.1; padding:.12em .4em .06em; border-radius:.45em; background:var(--pink); color:#fff; border:.16em solid var(--ink)}
.tr-h-item.lvl2 .tr-h-lvl{display:block}
.tr-h-itemic{position:relative; flex:none; display:grid; place-items:center; width:2.05em; height:2.05em; border-radius:.32em; font-size:1.55em; font-style:normal; background:rgba(255,255,255,.08); border:.09em dashed rgba(255,255,255,.3)}
.tr-h-item.has .tr-h-itemic{background:var(--ic,var(--yellow)); color:#141828; border:.09em solid var(--ink); box-shadow:0 .1em 0 var(--ink); animation:tr-wiggle 1.2s ease-in-out infinite}
.tr-h-item.pop .tr-h-itemic{animation:tr-pop .4s cubic-bezier(.2,1.6,.4,1)}
@keyframes tr-wiggle{0%,100%{transform:rotate(-4deg)}50%{transform:rotate(4deg)}}
.tr-h-itemic svg,.tr-h-pwic svg,.tr-item-ic svg,.tr-cd-pwic svg{width:66%; height:66%; display:block}
.tr-h-itemic svg.tr-art,.tr-item-ic svg.tr-art{width:92%; height:92%}
.tr-h-power.ready .tr-h-pwic{color:#fff}
.tr-h-itemt{display:flex; flex-direction:column; gap:.2em; line-height:1}
.tr-h-itemt b{font-size:1em; text-transform:uppercase; letter-spacing:.03em; white-space:nowrap}
.tr-h-itemt small{font-family:var(--body); font-style:normal; font-weight:700; font-size:.7em; color:var(--muted); display:flex; align-items:center; gap:.4em; letter-spacing:.04em}
.tr-h-itemt .tr-key{font-size:.9em; height:1.5em; box-shadow:0 .12em 0 var(--ink)}
.tr-h-item:not(.has) .tr-h-itemt b{color:var(--muted)}
.tr-h-item:not(.has) .tr-h-itemt small{visibility:hidden}
.tr-h-speed{position:absolute; right:calc(1.4em + var(--sar)); bottom:calc(1.2em + var(--sab)); width:13em; height:11.2em}
.tr-h-speed svg{position:absolute; inset:0; width:100%; height:100%; overflow:visible}
.tr-h-arcbg{fill:none; stroke:rgba(11,15,34,.78); stroke-width:15; stroke-linecap:round}
.tr-h-arcbg2{fill:none; stroke:rgba(255,255,255,.14); stroke-width:9; stroke-linecap:round}
.tr-h-arc{fill:none; stroke:url(#tr-speedgrad); stroke-width:9; stroke-linecap:round; stroke-dasharray:100 200; stroke-dashoffset:100}
.tr-h-speed.boost .tr-h-arc{stroke:var(--pink); filter:drop-shadow(0 0 3px var(--pink))}
.tr-h-kmh{position:absolute; left:0; right:0; top:3.5em; text-align:center; line-height:1}
.tr-h-kmh b{display:block; font-size:3.5em; font-variant-numeric:tabular-nums; -webkit-text-stroke:.1em var(--ink); paint-order:stroke fill; text-shadow:.04em .06em 0 var(--ink)}
.tr-h-kmh small{font-size:.8em; letter-spacing:.2em; color:var(--yellow); -webkit-text-stroke:.22em var(--ink); paint-order:stroke fill}
.tr-h-boost{position:absolute; left:50%; bottom:.5em; transform:translateX(-50%) skewX(-10deg); padding:.14em .8em .1em; border-radius:.4em; border:.14em solid var(--ink); background:rgba(11,15,34,.72); color:rgba(255,255,255,.3); font-size:.85em; letter-spacing:.2em; white-space:nowrap}
.tr-h-speed.boost .tr-h-boost{background:var(--pink); color:#fff; box-shadow:0 0 1.2em rgba(255,61,119,.8); animation:tr-flick .12s steps(2) infinite}
.tr-h-speed.boost.n2 .tr-h-arc{stroke:#b050ff; filter:drop-shadow(0 0 4px #b050ff)}
.tr-h-speed.boost.n2 .tr-h-boost{background:#9b3cff; box-shadow:0 0 1.4em rgba(176,80,255,.9)}
.tr-h-speed.boost.n3 .tr-h-arc{stroke:#fff0b0; filter:drop-shadow(0 0 6px #ffd84a)}
.tr-h-speed.boost.n3 .tr-h-boost{background:linear-gradient(90deg,#fff6d0,#ffd84a); color:var(--ink); box-shadow:0 0 1.8em rgba(255,216,74,.95)}
@keyframes tr-flick{50%{filter:brightness(1.35)}}
.tr-h-map{position:absolute; left:calc(1.4em + var(--sal)); bottom:calc(1.2em + var(--sab)); width:14.5em; height:14.5em; background:rgba(11,15,34,.6); border:.14em solid var(--ink); border-radius:1.1em; overflow:hidden}
.tr-h-map canvas{position:absolute; inset:0; width:100%; height:100%; display:block; will-change:transform}
html.tr-mirror .tr-h-map{transform:scaleX(-1)}
.tr-td-map.mirror{transform:scaleX(-1)} /* mirror mode: the map turns the same way as the flipped view */
.tr-h-alerts{position:absolute; left:50%; top:31%; transform:translateX(-50%); display:flex; flex-direction:column; align-items:center; gap:.6em}
.tr-h-wrong,.tr-h-jam{transform:skewX(-8deg); display:none; align-items:center; gap:.5em; padding:.3em 1.1em .24em; background:var(--pink); color:#fff; border:.16em solid var(--ink); border-radius:.6em; box-shadow:0 .25em 0 var(--ink); font-size:2em; letter-spacing:.08em; white-space:nowrap}
.tr-h-wrong.on{display:flex; animation:tr-blink .5s steps(1) infinite}
.tr-h-jam{background:#7c5cff; font-size:1.5em}
.tr-h-jam.on{display:flex; animation:tr-jit .14s steps(2) infinite}
@keyframes tr-jit{0%{transform:skewX(-8deg) translate(-.09em,.04em)}50%{transform:skewX(-8deg) translate(.09em,-.04em)}}
@keyframes tr-blink{50%{opacity:.25}}
.tr-h-count{position:absolute; left:50%; top:40%; transform:translate(-50%,-50%); font-size:14em; line-height:1; color:var(--yellow); -webkit-text-stroke:.07em var(--ink); paint-order:stroke fill; text-shadow:.035em .045em 0 var(--orange),.06em .08em 0 var(--ink); opacity:0; white-space:nowrap}
.tr-h-count.go{color:var(--green)}
.tr-h-count.run{animation:tr-count .95s cubic-bezier(.2,1.3,.4,1) both}
.tr-h-count.go.run{animation:tr-count-go 1.2s cubic-bezier(.2,1.3,.4,1) both}
@keyframes tr-count{0%{opacity:0; transform:translate(-50%,-50%) scale(2.2) rotate(-8deg)}22%{opacity:1; transform:translate(-50%,-50%) scale(1) rotate(-3deg)}75%{opacity:1; transform:translate(-50%,-50%) scale(.95) rotate(-3deg)}100%{opacity:0; transform:translate(-50%,-50%) scale(.7) rotate(-3deg)}}
@keyframes tr-count-go{0%{opacity:0; transform:translate(-50%,-50%) scale(.4)}18%{opacity:1; transform:translate(-50%,-50%) scale(1.15) rotate(-4deg)}70%{opacity:1; transform:translate(-50%,-50%) scale(1.05) rotate(-4deg)}100%{opacity:0; transform:translate(-50%,-50%) scale(1.9) rotate(-4deg)}}
.tr-h-flash{position:absolute; left:50%; top:22%; transform:translate(-50%,-50%) skewX(-8deg); padding:.3em 1.4em .24em; background:var(--yellow); color:var(--ink); border:.16em solid var(--ink); border-radius:.6em; box-shadow:0 .25em 0 var(--ink); font-size:2.1em; letter-spacing:.05em; white-space:nowrap; opacity:0; visibility:hidden}
.tr-h-flash.on{visibility:visible; animation:tr-flash-in .3s cubic-bezier(.2,1.5,.4,1) both}
.tr-h-flash.out{visibility:visible; animation:tr-flash-out .25s ease-in both}
@keyframes tr-flash-in{from{opacity:0; transform:translate(-50%,-50%) skewX(-8deg) scale(.5)}to{opacity:1; transform:translate(-50%,-50%) skewX(-8deg) scale(1)}}
@keyframes tr-flash-out{from{opacity:1; transform:translate(-50%,-50%) skewX(-8deg)}to{opacity:0; transform:translate(-50%,-90%) skewX(-8deg)}}

/* ---- signature power + style meter (next to the item slot) */
.tr-h-power{display:none; position:relative; align-items:center; gap:.55em; padding:.4em .85em .4em .45em; background:rgba(11,15,34,.72); border:.14em solid var(--ink); border-radius:.9em; min-width:10.5em}
.tr-h-power.on{display:flex}
.tr-h-pwic{flex:none; display:grid; place-items:center; width:2.05em; height:2.05em; border-radius:50%; font-size:1.55em; font-style:normal; background:rgba(255,255,255,.08); border:.09em solid rgba(255,255,255,.3); filter:grayscale(.85); opacity:.65}
.tr-h-pwt{flex:1; min-width:0; display:flex; flex-direction:column; gap:.3em; line-height:1}
.tr-h-pwt b{font-size:.82em; text-transform:uppercase; letter-spacing:.03em; white-space:nowrap; color:var(--muted)}
.tr-h-pwbar{position:relative; height:.62em; border-radius:.3em; background:rgba(255,255,255,.12); border:.1em solid var(--ink); overflow:hidden; transform:skewX(-14deg)}
.tr-h-pwbar i{position:absolute; inset:0; transform-origin:0 50%; transform:scaleX(0); background:linear-gradient(90deg,var(--teal),#3aa0ff 55%,var(--pink)); transition:transform .15s linear}
.tr-h-pwrdy{display:none; align-items:center; gap:.4em; font-size:.7em; color:var(--yellow); letter-spacing:.1em; text-transform:uppercase}
.tr-h-pwrdy .tr-key{font-size:.9em; height:1.5em; box-shadow:0 .12em 0 var(--ink)}
.tr-h-power.ready{border-color:var(--pink); background:rgba(60,14,44,.86); animation:tr-glow .7s ease-in-out infinite}
@keyframes tr-glow{0%,100%{box-shadow:0 0 .5em rgba(255,61,119,.55)}50%{box-shadow:0 0 1.5em rgba(255,61,119,.95)}}
.tr-h-power.ready .tr-h-pwic{filter:none; opacity:1; background:var(--pink); border:.09em solid var(--ink); box-shadow:0 .1em 0 var(--ink); animation:tr-wiggle .6s ease-in-out infinite}
.tr-h-power.ready .tr-h-pwt b{color:#fff}
.tr-h-power.ready .tr-h-pwbar{display:none}
.tr-h-power.ready .tr-h-pwrdy{display:flex}
/* ---- stunt mode: timer under the top row, score where the position sits */
.tr-h-timer{display:none; align-items:baseline; gap:.6em; padding:.22em 1em .16em; background:rgba(11,15,34,.78); border:.14em solid var(--ink); border-radius:.7em; transform:skewX(-8deg)}
.tr-hud.stunt .tr-h-timer{display:flex}
.tr-h-timer small{font-size:.8em; letter-spacing:.14em; color:var(--yellow)}
.tr-h-timer b{font-size:2.1em; line-height:1; font-variant-numeric:tabular-nums; min-width:3.5em; text-align:center}
.tr-h-timer.low{background:var(--pink); animation:tr-danger .5s ease-in-out infinite}
.tr-h-timer.low small{color:#fff}
.tr-h-score{position:absolute; left:calc(1.6em + var(--sal)); top:calc(1.1em + var(--sat)); display:none; flex-direction:column; gap:.1em; line-height:1; transform:rotate(-3deg); transform-origin:left top}
.tr-hud.stunt .tr-h-score{display:flex}
.tr-h-score small{font-size:1em; letter-spacing:.18em; color:var(--yellow); -webkit-text-stroke:.24em var(--ink); paint-order:stroke fill}
.tr-h-score b{font-size:3.7em; color:var(--cream); font-variant-numeric:tabular-nums; -webkit-text-stroke:.09em var(--ink); paint-order:stroke fill; text-shadow:.045em .06em 0 var(--orange),.08em .1em 0 var(--ink); transform-origin:left center}
.tr-h-score b.pop{animation:tr-pop2 .28s cubic-bezier(.2,1.6,.4,1)}
@keyframes tr-pop2{0%{transform:scale(1.16)}100%{transform:scale(1)}}
.tr-hud.stunt .tr-h-pos,.tr-hud.stunt .tr-h-lap,.tr-hud.stunt .tr-h-item{display:none !important}
/* ---- Battery battle: the player's cells where the lap counter is, the clock at the top */
.tr-h-bat{position:absolute; left:calc(1.7em + var(--sal)); top:calc(7.6em + var(--sat)); display:none; align-items:center; gap:.7em; padding:.42em .9em .38em .8em; background:rgba(11,15,34,.72); border:.14em solid var(--ink); border-radius:.6em}
.tr-h-bat small{font-size:.8em; letter-spacing:.14em; color:var(--yellow)}
.tr-hud.battle .tr-h-bat{display:flex}
.tr-hud.battle .tr-h-lap,.tr-hud.battle .tr-h-times{display:none !important}
.tr-hud.battle .tr-h-timer{display:flex}
.tr-h-cells{display:flex; gap:.3em; padding-top:.2em}
.tr-h-cells i{position:relative; width:.66em; height:1.3em; border-radius:.16em; border:.1em solid rgba(255,255,255,.3); background:rgba(255,255,255,.07)}
.tr-h-cells i::before{content:""; position:absolute; left:26%; right:26%; top:-.3em; height:.2em; border-radius:.08em .08em 0 0; background:rgba(255,255,255,.3)}
.tr-h-cells i.on{background:#55e07a; border-color:#d8ffe2; box-shadow:0 0 .5em rgba(85,224,122,.65)}
.tr-h-cells i.on::before{background:#d8ffe2}
.tr-h-bat[data-n="2"] i.on{background:#ffc928; border-color:#fff3c4; box-shadow:0 0 .5em rgba(255,201,40,.65)}
.tr-h-bat[data-n="1"] i.on{background:#ff4a3d; border-color:#ffd2cd; box-shadow:0 0 .6em rgba(255,74,61,.8); animation:tr-danger .5s ease-in-out infinite}
.tr-h-bat.pop[data-d="down"]{animation:tr-bat-loss .5s ease-out}
.tr-h-bat.pop[data-d="up"]{animation:tr-bat-gain .45s ease-out}
@keyframes tr-bat-loss{0%{transform:translateX(0); border-color:#ff4a3d; background:rgba(120,20,20,.85)}20%{transform:translateX(-.35em)}40%{transform:translateX(.3em)}60%{transform:translateX(-.2em)}100%{transform:none}}
@keyframes tr-bat-gain{0%{transform:scale(1); border-color:#55e07a}40%{transform:scale(1.14)}100%{transform:none}}
.tr-h-timer em{display:none; font-style:normal; font-size:.8em; letter-spacing:.1em; color:rgba(255,255,255,.78); padding-left:.7em; margin-left:.1em; border-left:.1em solid rgba(255,255,255,.22)}
.tr-hud.battle .tr-h-timer em{display:block}
.tr-hud.battle .tr-h-timer b{min-width:2.4em}
.tr-h-timer.sd{border-color:#ff4a3d; background:rgba(60,12,16,.86)}
.tr-h-timer.sd small{color:#ff9d94}
.tr-res-cells{display:inline-flex; gap:.22em; vertical-align:middle}
.tr-res-cells i{width:.5em; height:.95em; border-radius:.12em; background:#55e07a; border:.08em solid #d8ffe2}
/* ---- elimination countdown */
.tr-h-elim{display:none; align-items:center; gap:.6em; padding:.2em .7em .16em .9em; background:rgba(11,15,34,.8); border:.14em solid var(--ink); border-radius:.7em; transform:skewX(-8deg); white-space:nowrap}
.tr-h-elim.on{display:flex}
.tr-h-elim small{font-size:.78em; letter-spacing:.12em; color:var(--yellow)}
.tr-h-elim b{font-size:1.7em; line-height:1; min-width:1.3em; text-align:center; font-variant-numeric:tabular-nums}
.tr-h-elim em{font-style:inherit; font-size:.74em; letter-spacing:.08em; padding:.26em .6em .18em; border-radius:.4em; background:rgba(255,255,255,.14)}
.tr-h-elim.hot b{color:var(--yellow)}
.tr-h-elim.tick b{animation:tr-pop .3s cubic-bezier(.2,1.6,.4,1)}
.tr-h-elim.danger{background:var(--pink); box-shadow:0 0 1.4em rgba(255,61,119,.85); animation:tr-danger .45s ease-in-out infinite}
.tr-h-elim.danger small,.tr-h-elim.danger b{color:#fff}
.tr-h-elim.danger em{background:var(--ink)}
@keyframes tr-danger{50%{transform:skewX(-8deg) scale(1.07)}}
/* ---- ghost delta (time trial) */
.tr-h-ghost{display:none; align-items:baseline; gap:.5em; padding:.2em .8em .14em; background:rgba(11,15,34,.78); border:.14em solid var(--ink); border-radius:.6em; transform:skewX(-8deg)}
.tr-h-ghost.on{display:flex}
.tr-h-ghost small{font-size:.72em; letter-spacing:.14em; color:var(--muted)}
.tr-h-ghost b{font-size:1.3em; font-variant-numeric:tabular-nums; color:#ff9db4; min-width:3em; text-align:right}
.tr-h-ghost.ahead b{color:var(--green)}
/* ---- drift charge: arc segments around the speedo (desktop) / pips above the speed (touch). tier colours: blue, orange, pink */
.tr-h-darcs{opacity:0; transition:opacity .2s}
.tr-h-darcs.on{opacity:1}
.tr-h-darcbg{fill:none; stroke:rgba(11,15,34,.78); stroke-width:6; stroke-linecap:round}
.tr-h-darc{fill:none; stroke:var(--dc,#3aa0ff); stroke-width:3.4; stroke-linecap:round; stroke-dasharray:100 200; stroke-dashoffset:100; filter:drop-shadow(0 0 2px var(--dc,#3aa0ff))}
.tr-h-darcs .s1,.tr-h-pips .s1{--dc:#3aa0ff}
.t1 .s2,.t2 .s1,.t2 .s2{--dc:var(--orange)}
.t2 .s3,.t3 .s1,.t3 .s2,.t3 .s3{--dc:var(--pink)}
.tr-h-darcs.up,.tr-h-pips.up{animation:tr-dup .4s ease-out}
@keyframes tr-dup{0%{filter:brightness(2.6)}100%{filter:none}}
.tr-h-darcs.t3 .tr-h-darc,.tr-h-pips.t3 span i{animation:tr-flick .12s steps(2) infinite}
.tr-h-pips{display:none; gap:.28em}
.tr-h-pips span{position:relative; width:2.3em; height:.62em; border-radius:.3em; background:rgba(11,15,34,.75); border:.1em solid var(--ink); overflow:hidden; transform:skewX(-14deg)}
.tr-h-pips span i{position:absolute; inset:0; background:var(--dc,#3aa0ff); transform-origin:0 50%; transform:scaleX(0)}
/* ---- slipstream */
.tr-h-draft{position:absolute; left:50%; top:-2.1em; transform:translateX(-50%) skewX(-10deg); display:flex; align-items:center; gap:.5em; padding:.18em .7em .14em; border-radius:.4em; border:.14em solid var(--ink); background:rgba(11,15,34,.78); white-space:nowrap; opacity:0; transition:opacity .2s}
.tr-h-draft.on{opacity:1}
.tr-h-draft small{font-size:.66em; letter-spacing:.16em; color:var(--teal)}
.tr-h-draft span{position:relative; width:4.6em; height:.5em; border-radius:.25em; background:rgba(255,255,255,.16); overflow:hidden}
.tr-h-draft span i{position:absolute; inset:0; background:linear-gradient(90deg,var(--teal),#fff); transform-origin:0 50%; transform:scaleX(0)}
.tr-h-draft.full{background:var(--teal); animation:tr-flick .12s steps(2) infinite}
.tr-h-draft.full small{color:var(--ink)}
/* ---- stunt feed: combo + toasts, right of the centre so the car stays visible */
.tr-h-feed{position:absolute; left:65%; top:27%; display:flex; flex-direction:column; align-items:flex-start; gap:.4em}
.tr-h-combo{display:none; align-items:center; gap:.55em; padding:.12em .8em .1em .5em; background:rgba(11,15,34,.8); border:.14em solid var(--ink); border-radius:.6em; transform:skewX(-8deg); transform-origin:left center}
.tr-h-combo.on{display:flex}
.tr-h-combo > b{font-size:1.9em; line-height:1.1; min-width:1.4em; text-align:center; color:var(--yellow); -webkit-text-stroke:.12em var(--ink); paint-order:stroke fill}
.tr-h-combo[data-x="3"] > b{color:var(--orange)}
.tr-h-combo[data-x="4"] > b,.tr-h-combo[data-x="5"] > b{color:var(--pink)}
.tr-h-combo.pop > b{animation:tr-pop .3s cubic-bezier(.2,1.6,.4,1)}
.tr-h-combot{display:flex; flex-direction:column; gap:.22em}
.tr-h-combot small{font-size:.6em; line-height:1; letter-spacing:.2em; color:var(--muted)}
.tr-h-combobar{position:relative; width:5em; height:.42em; border-radius:.25em; background:rgba(255,255,255,.16); overflow:hidden}
.tr-h-combobar i{position:absolute; inset:0; background:var(--yellow); transform-origin:0 50%}
.tr-h-combo em{font-style:inherit; font-size:1.05em; font-variant-numeric:tabular-nums; color:var(--cream)}
.tr-hud.stunt .tr-h-combo em{display:none}
.tr-h-toasts{display:flex; flex-direction:column; align-items:flex-start; gap:.32em}
.tr-h-toast{display:none; align-items:center; gap:.5em; max-height:2.2em; padding:.16em .55em .1em .7em; border:.13em solid var(--ink); border-radius:.5em; box-shadow:0 .16em 0 var(--ink); background:var(--yellow); color:var(--ink); font-size:1.25em; line-height:1.25; letter-spacing:.04em; white-space:nowrap; text-transform:uppercase; transform:skewX(-8deg); transform-origin:left center; overflow:hidden}
.tr-h-toast.run{display:flex; animation:tr-toast 1.9s both}
.tr-h-toast em{font-style:inherit; font-size:.85em; padding:.12em .45em .04em; border-radius:.3em; background:var(--ink); color:var(--yellow); font-variant-numeric:tabular-nums}
.tr-h-toast em:empty{display:none}
.tr-h-toast.boost{background:#3aa0ff; color:#fff}
.tr-h-toast.bonus{background:var(--green)}
.tr-h-toast.warn{background:var(--pink); color:#fff}
@keyframes tr-toast{0%{opacity:0; transform:skewX(-8deg) translateX(1.4em) scale(.6)}7%{opacity:1; transform:skewX(-8deg) scale(1.14)}13%{transform:skewX(-8deg) scale(1)}82%{opacity:1; transform:skewX(-8deg); max-height:2.2em; margin-bottom:0}100%{opacity:0; transform:skewX(-8deg) translateY(-.3em); max-height:0; margin-bottom:-.6em}}
/* ---- full-screen effects (ui.screenFx) */
.tr-sfx{position:absolute; inset:0; display:none; overflow:hidden; pointer-events:none}
.tr-sfx.run{display:block}
.tr-sfx-flash.run{background:#fff; animation:tr-sflash var(--d,260ms) ease-out both}
@keyframes tr-sflash{0%{opacity:.85}100%{opacity:0}}
.tr-sfx-mud i{position:absolute; margin:-5em 0 0 -6em; border-radius:58% 42% 63% 37% / 45% 55% 40% 60%; opacity:0;
  background:radial-gradient(circle at 36% 30%,#9c6c38 0%,#6d4421 45%,#44280f 100%); box-shadow:inset -.5em -.6em 0 rgba(0,0,0,.18),0 0 0 .3em rgba(68,40,15,.5),1.6em 2.6em 0 -1.1em #5a3719,-2.2em 1.4em 0 -1.4em #6d4421}
.tr-sfx-mud.run i{animation:tr-mud var(--d,2400ms) cubic-bezier(.3,0,.7,1) both}
@keyframes tr-mud{0%{opacity:0; transform:rotate(var(--rot,0deg)) scale(.2)}4%{opacity:.97; transform:rotate(var(--rot,0deg)) scale(1.14)}8%{transform:translateY(0) rotate(var(--rot,0deg)) scale(1)}40%{opacity:.95; transform:translateY(.8em) rotate(var(--rot,0deg)) scale(1)}100%{opacity:0; transform:translateY(13em) rotate(var(--rot,0deg)) scale(.85)}}
.tr-sfx-jam.run{background:repeating-linear-gradient(0deg,rgba(124,92,255,.2) 0 .16em,transparent .16em .55em); animation:tr-jam var(--d,1500ms) linear both}
@keyframes tr-jam{0%{opacity:0}4%{opacity:1}85%{opacity:1}100%{opacity:0}}
.tr-sfx-jam i{position:absolute; left:-5%; right:-5%; height:7%; top:20%; background:rgba(255,61,119,.3); mix-blend-mode:screen; animation:tr-jbar .37s steps(1) infinite}
.tr-sfx-jam i:nth-child(2){height:4%; background:rgba(25,211,197,.35); animation-duration:.29s; animation-delay:-.1s}
.tr-sfx-jam i:nth-child(3){height:11%; background:rgba(255,255,255,.14); animation-duration:.53s; animation-delay:-.2s}
@keyframes tr-jbar{0%{top:12%; transform:translateX(-2%)}20%{top:64%; transform:translateX(3%)}40%{top:33%; transform:translateX(-1%)}60%{top:81%; transform:translateX(2%)}80%{top:5%; transform:translateX(-3%)}}
.tr-sfx-squash.run{box-shadow:inset 0 0 7em rgba(11,15,34,.75)}
.tr-sfx-squash i{position:absolute; left:0; right:0; height:20%; background:var(--ink); animation:tr-sq var(--d,1200ms) cubic-bezier(.3,1.3,.5,1) both}
.tr-sfx-squash i:first-child{top:0; transform-origin:50% 0; border-bottom:.3em solid var(--yellow)}
.tr-sfx-squash i:last-child{bottom:0; transform-origin:50% 100%; border-top:.3em solid var(--yellow)}
/* Blackout: night falls on a rival's screen, a small window stays open in front of the car */
.tr-sfx-dark.run{background:radial-gradient(ellipse 26% 30% at 50% 64%,rgba(0,0,0,0) 0%,rgba(3,2,10,.62) 52%,rgba(1,1,5,.97) 100%); animation:tr-dark var(--d,4000ms) linear both}
.tr-sfx-dark i{position:absolute; inset:0; background:radial-gradient(ellipse 60% 55% at 50% 60%,transparent 60%,rgba(255,138,31,.22) 100%); animation:tr-darkp 1.1s ease-in-out infinite}
@keyframes tr-dark{0%{opacity:0}9%{opacity:1}86%{opacity:1}100%{opacity:0}}
@keyframes tr-darkp{0%,100%{opacity:.35}50%{opacity:.9}}
/* the caster's banner: the ultimate's name across the screen in its colour */
.tr-ulti{position:absolute; left:0; right:0; top:17%; display:none; justify-content:center; pointer-events:none; --uc:#ffd23f}
.tr-ulti.run{display:flex}
.tr-ulti > *{animation:tr-ulti 1.9s cubic-bezier(.2,.9,.25,1) both}
.tr-ulti-ic{width:3.4em; height:3.4em; border-radius:.7em; background:var(--uc); color:#10131f; display:grid; place-items:center; transform:skewX(-10deg); box-shadow:0 0 1.6em var(--uc),0 .2em 0 rgba(0,0,0,.45)}
.tr-ulti-ic svg{width:64%; height:64%; transform:skewX(10deg)}
.tr-ulti-tx{display:flex; flex-direction:column; justify-content:center; margin-left:.55em; padding:.15em 1.8em .2em .9em; background:linear-gradient(90deg,rgba(9,11,20,.88),rgba(9,11,20,.6) 75%,transparent); border-left:.22em solid var(--uc); transform:skewX(-10deg); animation-delay:.05s}
.tr-ulti-tx small{font-family:var(--ui); font-weight:700; font-size:.78em; letter-spacing:.24em; text-transform:uppercase; color:var(--uc); opacity:.9}
.tr-ulti-tx b{font-family:var(--display); font-weight:900; font-style:italic; font-size:2.6em; line-height:1; letter-spacing:.02em; color:#fff; text-shadow:0 0 .35em var(--uc),0 .06em 0 rgba(0,0,0,.6)}
.tr-ulti.gold .tr-ulti-ic{background:linear-gradient(135deg,#fff3b0,#ffcf3a 40%,#c98a12 75%,#ffe680); box-shadow:0 0 2em #ffcf3a,0 0 .5em #fff7d0 inset,0 .2em 0 rgba(0,0,0,.45)}
.tr-ulti.gold .tr-ulti-tx{background:linear-gradient(90deg,rgba(40,28,4,.92),rgba(40,28,4,.62) 75%,transparent)}
.tr-ulti.gold .tr-ulti-tx b{background:linear-gradient(180deg,#fff9d6,#ffcf3a 55%,#e09a18); -webkit-background-clip:text; background-clip:text; color:transparent; text-shadow:none; filter:drop-shadow(0 0 .25em rgba(255,207,58,.7))}
@keyframes tr-ulti{0%{opacity:0; transform:translateX(-2.5em) skewX(-10deg)}12%{opacity:1; transform:translateX(0) skewX(-10deg)}80%{opacity:1; transform:translateX(.6em) skewX(-10deg)}100%{opacity:0; transform:translateX(3em) skewX(-10deg)}}
/* a rival's ultimate reaches the player: the screen edge glows in its colour, who and what at the top */
.tr-uwarn{position:absolute; inset:0; display:none; pointer-events:none; --uc:#ff3d77}
.tr-uwarn.run{display:block; box-shadow:inset 0 0 5em var(--uc); animation:tr-uwarn var(--d,1800ms) ease-out both}
.tr-uwarn span{position:absolute; top:9%; left:50%; transform:translateX(-50%); display:flex; gap:.5em; align-items:baseline; padding:.3em .9em; border-radius:.5em; background:rgba(9,11,20,.82); border:1px solid var(--uc); white-space:nowrap}
.tr-uwarn b{font-family:var(--ui); font-weight:700; font-size:.95em; color:#fff}
.tr-uwarn em{font-family:var(--display); font-weight:900; font-style:italic; font-size:1.2em; color:var(--uc); letter-spacing:.03em}
.tr-uwarn i{display:none; font-style:normal; font-family:var(--ui); font-weight:700; font-size:.78em; letter-spacing:.16em; text-transform:uppercase; color:var(--muted)}
.tr-uwarn.hit i{display:inline}
.tr-uwarn.hit{box-shadow:inset 0 0 7em var(--uc)}
.tr-uwarn.hit::before{content:''; position:absolute; inset:0; background:var(--uc); animation:tr-uhit .45s ease-out both}
.tr-uwarn.hit span{transform:translateX(-50%) scale(1.12); top:11%}
@keyframes tr-uhit{0%{opacity:.42}100%{opacity:0}}
/* what the player's ultimate did, under its banner */
.tr-ures{position:absolute; left:0; right:0; top:calc(17% + 4.6em); display:none; justify-content:center; pointer-events:none; --uc:#ffd23f}
.tr-ures.run{display:flex}
.tr-ures span{display:flex; align-items:center; gap:.55em; padding:.32em 1.1em .32em .45em; border-radius:.55em; background:rgba(9,11,20,.86); border:1px solid var(--uc); box-shadow:0 0 1.2em color-mix(in srgb,var(--uc) 45%,transparent); white-space:nowrap; animation:tr-ures var(--d,2600ms) ease-out both}
.tr-ures i{width:1.7em; height:1.7em; border-radius:.4em; background:var(--uc); color:#10131f; display:grid; place-items:center}
.tr-ures i svg{width:70%; height:70%}
.tr-ures em{font-family:var(--display); font-weight:900; font-style:italic; font-size:1.05em; color:var(--uc); letter-spacing:.03em}
.tr-ures b{font-family:var(--ui); font-weight:700; font-size:1em; color:#fff}
@keyframes tr-ures{0%{opacity:0; transform:translateY(-.5em) scale(.92)}7%{opacity:1; transform:none}88%{opacity:1}100%{opacity:0}}
/* markers on the cars an ultimate hit (a bobbing chevron), arrows at the edge for the ones off screen */
.tr-umarks{position:absolute; inset:0; pointer-events:none}
.tr-umarks i{position:absolute; display:none; width:1.5em; height:1.1em; margin:-1.1em 0 0 -.75em; --uc:#ffd23f; background:var(--uc);
  clip-path:polygon(0 0,50% 55%,100% 0,100% 40%,50% 100%,0 40%); filter:drop-shadow(0 0 .35em var(--uc)); animation:tr-umark .7s ease-in-out infinite alternate}
.tr-umarks i.edge{width:2em; height:2em; margin:-1em 0 0 -1em; clip-path:polygon(0 15%,100% 50%,0 85%,22% 50%); transform:rotate(var(--a,0rad)); animation:tr-umarke .6s ease-in-out infinite alternate}
@keyframes tr-umark{0%{transform:translateY(-.3em)}100%{transform:translateY(.15em)}}
@keyframes tr-umarke{0%{opacity:.65}100%{opacity:1}}
/* event ticker (top right, under the times): hits, ultimates, the winner, knockouts */
.tr-h-ticker{position:absolute; right:calc(1.4em + var(--sar)); bottom:calc(13.2em + var(--sab)); display:flex; flex-direction:column; justify-content:flex-end; align-items:flex-end; gap:.25em; pointer-events:none; max-width:min(28em, 45%)}
.tr-tick{display:flex; align-items:center; gap:.42em; padding:.24em .65em .22em; border-radius:.45em; background:rgba(9,11,20,.74); border-right:.2em solid rgba(255,255,255,.22); font-family:var(--ui); font-size:.84em; white-space:nowrap; max-width:100%; overflow:hidden; animation:tr-tick var(--d,4200ms) ease-out both}
.tr-tick b{font-weight:700; color:#fff; overflow:hidden; text-overflow:ellipsis}
.tr-tick b.me{color:var(--yellow)}
.tr-tick span{color:var(--muted); font-weight:600}
.tr-tick em{display:inline-flex; align-items:center; gap:.25em; font-style:normal; font-weight:800; font-size:.9em; letter-spacing:.05em; text-transform:uppercase; color:var(--tc,#9fd8ff)}
.tr-tick em i{display:inline-grid; width:1.4em; height:1.4em}
.tr-tick em i svg{width:100%; height:100%}
@keyframes tr-tick{0%{opacity:0; transform:translateX(.8em)}6%{opacity:1; transform:none}82%{opacity:1}100%{opacity:0}}
html.tr-touch .tr-tick:nth-last-child(n+4){display:none} /* touch: three lines, so the feed stays clear of the item button */
html.tr-touch .tr-h-ticker{bottom:auto; top:calc(var(--tb) + 9.6em + var(--sat))}
/* highlight replay: a badge top left, the moment's caption, how to skip */
.tr-replay{position:absolute; inset:0; display:none; flex-direction:column; align-items:flex-start; gap:.35em; padding:calc(7% + 1em + var(--sat)) 1em 0 calc(1.6em + var(--sal)); pointer-events:none}
.tr-replay.on{display:flex}
.tr-replay.on > *{animation:tr-rowin .4s ease-out both}
.tr-replay-tag{display:inline-flex; align-items:center; gap:.5em; padding:.3em .8em .28em .6em; border-radius:.4em; background:#e8304f; color:#fff; font-family:var(--ui); font-weight:800; font-size:.95em; letter-spacing:.22em; text-transform:uppercase}
.tr-replay-tag i{width:.6em; height:.6em; border-radius:50%; background:#fff; animation:tr-rec 1s steps(2,jump-none) infinite}
@keyframes tr-rec{0%{opacity:1}100%{opacity:.2}}
.tr-replay b{font-family:var(--display); font-weight:900; font-style:italic; font-size:1.6em; color:#fff; text-shadow:0 .08em .3em rgba(0,0,0,.8); max-width:30em}
.tr-replay small{display:flex; align-items:center; gap:.4em; font-family:var(--ui); font-weight:600; font-size:.85em; color:var(--muted); text-shadow:0 .06em .2em rgba(0,0,0,.8)}
.tr-replay small > span{display:inline-flex; align-items:center; gap:.4em}
/* cinema bars while the replay plays */
.tr-coach{position:absolute; left:0; right:0; margin:0 auto; top:calc(17% + var(--sat)); display:none; flex-direction:column; align-items:center; gap:.5em; width:36em; max-width:calc(100% - 2em); pointer-events:none}
.tr-coach.on{display:flex; animation:tr-rowin .35s ease-out both}
.tr-coach-box{display:flex; align-items:center; gap:.9em; width:100%; padding:.7em 1em; background:rgba(14,19,44,.94); border:.07em solid var(--line); border-left:.3em solid var(--orange); border-radius:.8em; box-shadow:0 .5em 1.4em rgba(0,0,0,.35)}
.tr-coach-n{flex:0 0 auto; font-family:var(--ui); font-weight:800; font-size:.85em; color:var(--muted); letter-spacing:.06em}
.tr-coach-tx{flex:1; min-width:0}
.tr-coach-tx b{display:block; font-family:var(--display); font-weight:900; font-style:italic; text-transform:uppercase; font-size:1.25em; color:#fff}
.tr-coach-tx p{margin:.15em 0 0; font-family:var(--ui); font-weight:600; font-size:1em; line-height:1.3; color:var(--cream)}
.tr-coach-keys{flex:0 0 auto; display:flex; gap:.3em}
.tr-coach-keys .tr-key{font-size:1em}
.tr-coach-ok{display:none; flex:0 0 auto; width:2em; height:2em; border-radius:50%; background:var(--green); color:#0b2a12; font-weight:900; font-size:1.1em; place-items:center}
.tr-coach.done .tr-coach-box{border-left-color:var(--green)}
.tr-coach.done .tr-coach-keys{display:none}
.tr-coach.done .tr-coach-ok{display:grid; animation:tr-rowin .25s ease-out both}
.tr-coach-skip{pointer-events:auto; cursor:pointer; min-height:2.2em; padding:.3em 1em; border-radius:.6em; border:.07em solid rgba(255,255,255,.18); background:rgba(14,19,44,.8); color:var(--muted); font:inherit; font-family:var(--ui); font-weight:700; font-size:.85em}
.tr-coach-skip:hover{color:#fff; border-color:rgba(255,255,255,.4)}
html.tr-touch .tr-coach-skip{min-height:40px}
.tr-podl{position:absolute; left:0; right:0; bottom:calc(5% + var(--sab)); display:none; flex-direction:column; align-items:center; gap:.3em; pointer-events:none; text-align:center}
.tr-podl.on{display:flex}
.tr-podl.on > *{animation:tr-rowin .45s ease-out both}
.tr-podl.on > b{animation-delay:.1s} .tr-podl.on > div{animation-delay:.25s} .tr-podl.on > small{animation-delay:.6s}
.tr-podl-tag{padding:.28em .9em .24em; border-radius:.4em; background:var(--yellow); color:#1a1300; font-family:var(--ui); font-weight:800; font-size:.9em; letter-spacing:.24em; text-transform:uppercase}
.tr-podl > b{font-family:var(--display); font-weight:900; font-style:italic; font-size:3em; line-height:1.05; color:#fff; text-shadow:0 .06em .3em rgba(0,0,0,.85); max-width:14em; overflow:hidden; text-overflow:ellipsis; white-space:nowrap}
.tr-podl > div{display:flex; gap:1.6em; font-family:var(--ui); font-weight:700; font-size:1.15em; color:#fff; text-shadow:0 .06em .25em rgba(0,0,0,.85)}
.tr-podl > div span{display:inline-flex; align-items:baseline; gap:.45em}
.tr-podl > div i{font-style:normal; font-size:.8em; letter-spacing:.12em; text-transform:uppercase; color:var(--muted)}
.tr-podl > div em{font-style:normal; max-width:11em; overflow:hidden; text-overflow:ellipsis; white-space:nowrap}
.tr-podl .me{color:var(--yellow)}
.tr-podl small{display:flex; align-items:center; gap:.4em; margin-top:.3em; font-family:var(--ui); font-weight:600; font-size:.85em; color:var(--muted); text-shadow:0 .06em .2em rgba(0,0,0,.8)}
.tr-podl small > span{display:inline-flex; align-items:center; gap:.4em}
/* photo mode (src/ui/photo.js): the picture stays clear; the controls sit in the corners */
.tr-photo{position:absolute; inset:0; display:none; z-index:40; font-family:var(--ui)}
.tr-photo.on{display:block}
.tr-ph-decor{position:absolute; inset:0; width:100%; height:100%; pointer-events:none}
.tr-ph-stage{position:absolute; inset:0; pointer-events:auto; touch-action:none; cursor:grab}
.tr-ph-stage:active{cursor:grabbing}
.tr-ph-ui{position:absolute; inset:0; pointer-events:none; transition:opacity .2s}
.tr-photo.bare .tr-ph-ui{opacity:0; visibility:hidden}
.tr-ph-top{position:absolute; left:calc(1em + var(--sal)); top:calc(1em + var(--sat)); display:flex; align-items:center; gap:.8em}
.tr-ph-top b{font-family:var(--display); font-weight:900; font-style:italic; font-size:1.5em; text-transform:uppercase; color:#fff; text-shadow:0 .06em .3em rgba(0,0,0,.8)}
.tr-ph-hint{font-size:.85em; font-weight:600; color:#fff; opacity:.85; text-shadow:0 .06em .25em rgba(0,0,0,.9)}
.tr-ph-b{pointer-events:auto; cursor:pointer; min-height:2.6em; padding:.5em 1.1em; border-radius:.7em; border:.07em solid rgba(255,255,255,.16); background:rgba(22,27,46,.96); color:#fff; font:inherit; font-weight:700; font-size:1em; box-shadow:0 .3em .9em rgba(0,0,0,.3)}
.tr-ph-b:hover{border-color:rgba(255,255,255,.35)}
.tr-ph-b.go{background:var(--orange); border-color:transparent; color:#111522; font-weight:800}
.tr-ph-b.go:hover{background:#ff8434}
.tr-ph-panel{position:absolute; left:calc(1em + var(--sal)); bottom:calc(1em + var(--sab)); width:34em; max-width:calc(100% - 17em - var(--sal) - var(--sar)); pointer-events:auto; background:rgba(14,19,44,.94); border:.07em solid var(--line); border-radius:.9em; padding:.6em; box-shadow:0 .5em 1.4em rgba(0,0,0,.35)}
.tr-ph-tabs{display:flex; gap:.35em; margin-bottom:.55em}
.tr-ph-tab{flex:1; cursor:pointer; min-height:2.3em; border-radius:.6em; border:.07em solid transparent; background:rgba(255,255,255,.06); color:var(--muted); font:inherit; font-weight:700; font-size:.95em}
.tr-ph-tab.on{background:rgba(255,107,26,.16); border-color:var(--orange); color:#fff}
.tr-ph-body{display:flex; flex-direction:column; gap:.5em; min-height:5.2em}
.tr-ph-row{display:flex; flex-wrap:wrap; gap:.4em; align-items:center}
.tr-ph-row.tray{flex-wrap:nowrap; overflow-x:auto; padding-bottom:.2em; scrollbar-width:thin}
.tr-ph-chip{cursor:pointer; min-height:2.2em; padding:.35em .9em; border-radius:.6em; border:.07em solid rgba(255,255,255,.16); background:rgba(255,255,255,.05); color:#fff; font:inherit; font-weight:600; font-size:.92em}
.tr-ph-chip:hover{border-color:rgba(255,255,255,.35)}
.tr-ph-chip.on{background:var(--orange); border-color:transparent; color:#111522; font-weight:800}
.tr-ph-chip.off{opacity:.4; pointer-events:none}
.tr-ph-st{flex:0 0 auto; cursor:pointer; width:3.3em; height:3.3em; padding:.15em; border-radius:.6em; border:.07em solid rgba(255,255,255,.14); background:rgba(255,255,255,.05)}
.tr-ph-st:hover{border-color:var(--orange)}
.tr-ph-st img{width:100%; height:100%; display:block; pointer-events:none}
.tr-ph-sl{display:flex; align-items:center; gap:.8em; font-weight:600; font-size:.92em; color:var(--muted)}
.tr-ph-sl span{width:3.2em}
.tr-ph-sl input{flex:1; accent-color:var(--orange); height:1.6em; cursor:pointer}
.tr-ph-note{color:var(--muted); font-size:.82em; font-weight:500}
.tr-ph-actions{position:absolute; right:calc(1em + var(--sar)); bottom:calc(1em + var(--sab)); display:flex; flex-direction:column; align-items:stretch; gap:.5em}
.tr-ph-actions .go{font-size:1.2em; min-height:3em; padding:.5em 1.4em}
.tr-ph-flash{position:absolute; inset:0; background:#fff; opacity:0; pointer-events:none}
.tr-ph-flash.on{animation:tr-ph-flash .45s ease-out}
@keyframes tr-ph-flash{0%{opacity:.85} 100%{opacity:0}}
.tr-ph-result{position:absolute; inset:0; display:none; place-items:center; background:rgba(8,11,28,.72); pointer-events:auto}
.tr-ph-result.on{display:grid; animation:tr-fade .25s ease-out}
.tr-ph-card{display:flex; flex-direction:column; align-items:center; gap:.8em; max-width:calc(100% - 2em); padding:.9em; background:rgba(14,19,44,.97); border:.07em solid var(--line); border-radius:1em; box-shadow:0 1em 3em rgba(0,0,0,.5)}
.tr-ph-card img{display:block; max-width:min(46em,100%); max-height:56cqh; border-radius:.5em; background:#000}
.tr-ph-card small{min-height:1.2em; color:var(--muted); font-weight:600; font-size:.9em}
.tr-ph-card .tr-ph-row{justify-content:center}
html.tr-touch .tr-ph-b{min-height:44px} html.tr-touch .tr-ph-chip, html.tr-touch .tr-ph-tab{min-height:40px}
html.tr-touch .tr-ph-st{width:44px; height:44px}
.tr-replay.on::before, .tr-replay.on::after{content:""; position:absolute; left:0; right:0; height:7%; background:#000}
.tr-replay.on::before{top:0} .tr-replay.on::after{bottom:0}
@keyframes tr-uwarn{0%{opacity:0}10%{opacity:1}25%{opacity:.55}40%{opacity:1}80%{opacity:1}100%{opacity:0}}
@keyframes tr-sq{0%{transform:scaleY(0)}10%{transform:scaleY(1.2)}18%{transform:scaleY(.92)}26%{transform:scaleY(1)}80%{transform:scaleY(1)}100%{transform:scaleY(0)}}

/* ------------------------------------------------------------------ pause */
.tr-pause{background:rgba(8,11,28,.66); pointer-events:auto}
.tr-pause.on{animation:tr-fade .18s ease-out}
.tr-pause-box{position:absolute; left:50%; top:50%; transform:translate(-50%,-52%); width:25em; display:flex; flex-direction:column; align-items:stretch; gap:1.1em}
.tr-pause-box h2{margin:0 0 .1em; text-align:center; font-family:var(--display); font-weight:900; font-style:italic; text-transform:uppercase; font-size:3.6em; line-height:1; color:var(--cream); -webkit-text-stroke:.11em var(--ink); paint-order:stroke fill; text-shadow:.05em .07em 0 var(--orange),.09em .12em 0 var(--ink); transform:rotate(-3deg)}
.tr-pause-box .tr-btn{justify-content:center}
.tr-pause-box .tr-btn.tr-focus{transform:scale(1.05)}
.tr-pause-box .tr-btn.tr-focus::before{display:none}
.tr-pause .tr-hints{left:50%; transform:translateX(-50%)}

/* ------------------------------------------------------------------ results */
.tr-results{background:rgba(8,11,28,.6); pointer-events:auto}
.tr-results.on{animation:tr-fade .3s ease-out}
.tr-res-box{position:absolute; left:50%; top:50%; transform:translate(-50%,-50%); width:72em; max-width:calc(100% - 3em - var(--sal) - var(--sar)); max-height:calc(100% - 2em - var(--sat) - var(--sab)); display:flex; flex-direction:column; gap:.75em}
.tr-res-head{display:flex; align-items:flex-end; justify-content:space-between; gap:1em; padding:0 .4em}
.tr-res-head h2{margin:0; font-family:var(--display); font-weight:900; font-style:italic; text-transform:uppercase; font-size:2.9em; line-height:1; color:var(--cream); -webkit-text-stroke:.12em var(--ink); paint-order:stroke fill; text-shadow:.05em .07em 0 var(--orange),.09em .12em 0 var(--ink)}
.tr-res-head h2 em{color:var(--yellow); font-style:inherit}
.tr-res-sub{display:flex; align-items:center; gap:.6em; flex-wrap:wrap; justify-content:flex-end; padding-bottom:.3em}
.tr-res-sub span.t{font-family:var(--display); font-weight:900; font-style:italic; text-transform:uppercase; letter-spacing:.08em; color:var(--muted); font-size:.95em}
.tr-badge{display:inline-flex; align-items:center; gap:.4em; font-family:var(--display); font-weight:900; font-style:italic; text-transform:uppercase; font-size:.95em; letter-spacing:.06em; padding:.34em .8em .28em; background:var(--pink); color:#fff; border:.16em solid var(--ink); border-radius:.55em; box-shadow:.12em .16em 0 var(--ink); transform:rotate(-3deg); animation:tr-badge 1s ease-in-out infinite; white-space:nowrap}
@keyframes tr-badge{50%{transform:rotate(-3deg) scale(1.08)}}
.tr-res-body{display:flex; gap:.8em; min-height:0; align-items:flex-start}
.tr-res-body .tr-card{padding:.6em .7em; min-width:0; overflow:auto; max-height:100%; touch-action:pan-x pan-y; -webkit-overflow-scrolling:touch}
.tr-res-main{flex:1 1 auto}
.tr-res-champ{flex:0 0 auto}
.tr-res-champ h3{margin:.1em .3em .45em; font-family:var(--display); font-weight:900; font-style:italic; text-transform:uppercase; font-size:.95em; letter-spacing:.08em; color:var(--yellow); display:flex; justify-content:space-between}
.tr-res-champ h3 span{color:var(--muted)}
.tr-table{width:100%; border-collapse:separate; border-spacing:0 .22em; font-variant-numeric:tabular-nums}
.tr-table th{font-family:var(--display); font-weight:900; font-style:italic; text-transform:uppercase; font-size:.68em; letter-spacing:.12em; color:var(--muted); text-align:left; padding:0 .8em .15em; white-space:nowrap}
.tr-table td{padding:.36em .8em .32em; background:rgba(255,255,255,.06); font-weight:700; font-size:.98em; white-space:nowrap}
.tr-table td:first-child{border-radius:.55em 0 0 .55em; font-family:var(--display); font-weight:900; font-style:italic; width:3em}
.tr-table td:last-child{border-radius:0 .55em .55em 0}
.tr-table .r{text-align:right}
.tr-table td.n{font-family:var(--display); font-weight:900; font-style:italic; text-transform:uppercase; letter-spacing:.02em}
.tr-table td.c{color:var(--muted)}
.tr-table tr.me td{background:var(--yellow); color:var(--ink)}
.tr-table tr.me td.c{color:#5a4a10}
.tr-table tr{animation:tr-rowin .35s ease-out both}
@keyframes tr-rowin{from{opacity:0; transform:translateX(-1em)}to{opacity:1; transform:none}}
.tr-table .pts{color:var(--teal); font-family:var(--display); font-weight:900; font-style:italic}
.tr-table tr.me .pts{color:var(--orange-d)}
.tr-podium{display:flex; align-items:flex-end; justify-content:center; gap:.5em; height:10.5em; padding-top:.4em}
.tr-pod{display:flex; flex-direction:column; align-items:center; justify-content:flex-end; width:13em; animation:tr-rise .6s cubic-bezier(.2,1.2,.3,1) both}
.tr-pod b{font-family:var(--display); font-weight:900; font-style:italic; text-transform:uppercase; font-size:1.05em; margin-bottom:.1em; text-shadow:0 .1em .2em rgba(0,0,0,.8); white-space:nowrap}
.tr-pod small{font-weight:800; font-size:.8em; color:var(--yellow); margin-bottom:.3em; text-shadow:0 .1em .2em rgba(0,0,0,.8)}
.tr-pod div{width:100%; display:grid; place-items:center; border:.16em solid var(--ink); border-bottom:0; border-radius:.7em .7em 0 0; font-family:var(--display); font-weight:900; font-style:italic; font-size:2.2em; color:var(--ink)}
.tr-pod.p1 div{height:2.6em; background:var(--yellow)} .tr-pod.p2 div{height:1.9em; background:#cfd6ea} .tr-pod.p3 div{height:1.4em; background:#e39a5c}
.tr-pod.p1{animation-delay:.25s} .tr-pod.p3{animation-delay:.12s}
.tr-pod.me b{color:var(--yellow)}
.tr-pod.me b::after{content:" \\2605"}
@keyframes tr-rise{from{transform:translateY(3em); opacity:0}to{transform:none; opacity:1}}
.tr-res-btns{display:flex; justify-content:center; gap:1em; padding:.2em 0 .4em}
.tr-res-btns .tr-btn{min-width:13em; justify-content:center}
.tr-res-btns .tr-btn.tr-focus{transform:scale(1.06)}
.tr-res-btns .tr-btn.tr-focus::before{display:none}

/* ------------------------------------------------------------------ multiplayer: host / join */
.tr-note{text-align:center; font-size:.92em; font-weight:600; color:var(--muted); text-shadow:0 .08em .2em rgba(0,0,0,.8)}
.tr-note b{font-family:var(--display); font-weight:900; font-style:italic; text-transform:uppercase; letter-spacing:.06em; font-size:.9em; color:var(--yellow); margin-right:.3em}
.tr-mp .tr-side{width:38%; min-width:31em; max-width:37em; justify-content:center; gap:.8em; top:calc(1em + var(--sat))}
.tr-mp-form{display:flex; flex-direction:column; gap:.6em; padding-right:1.2em}
.tr-mp.busy .tr-mp-form{display:none}
.tr-mp-or{display:flex; align-items:center; gap:.8em; margin:.25em 0 .05em; font-family:var(--display); font-weight:900; font-style:italic; text-transform:uppercase; font-size:.72em; letter-spacing:.16em; color:var(--muted); text-shadow:0 .08em .2em rgba(0,0,0,.8)}
.tr-mp-or::before,.tr-mp-or::after{content:""; flex:1; height:.16em; border-radius:.1em; background:var(--line)}
.tr-mp .tr-row{background:rgba(22,29,62,.82)}
.tr-mp .tr-row.tr-focus{background:rgba(72,62,30,.92)}
.tr-input.tr-code{width:6.6em; font-size:1.3em; letter-spacing:.32em; text-indent:.32em; text-transform:uppercase; padding:.2em .2em}
.tr-input.tr-code::placeholder{color:rgba(255,255,255,.28)}
.tr-mp-msg{min-height:1.3em; padding-left:.3em; font-size:.92em; font-weight:700; color:var(--muted); text-shadow:0 .08em .2em rgba(0,0,0,.8)}
.tr-mp-msg.err{color:#ffb0c6; animation:tr-shake .3s}
@keyframes tr-shake{25%{transform:translateX(-.3em)}75%{transform:translateX(.3em)}}
.tr-mp-foot{display:flex; flex-wrap:wrap; gap:.7em}
.tr-mp-foot .tr-btn{min-width:9em; justify-content:center}
.tr-mp-busy{display:none; align-items:center; gap:1.1em; margin-right:1.2em; padding:1.1em 1.2em}
.tr-mp.busy .tr-mp-busy{display:flex}
.tr-spinner{flex:none; width:2.5em; height:2.5em; border-radius:50%; border:.36em solid rgba(255,255,255,.16); border-top-color:var(--yellow); border-right-color:var(--orange); animation:tr-spin .8s linear infinite}
.tr-mp-busyt{flex:1; min-width:0; display:flex; flex-direction:column; gap:.15em}
.tr-mp-busyt b{font-family:var(--display); font-weight:900; font-style:italic; text-transform:uppercase; font-size:1.35em; letter-spacing:.03em}
.tr-mp-busyt small{font-size:.9em; font-weight:600; color:var(--muted)}
.tr-mp-busy .tr-btn.tr-focus{transform:none}
.tr-mp-busy .tr-btn.tr-focus::before{display:none}

/* ------------------------------------------------------------------ multiplayer: lobby */
.tr-lobby .tr-side{gap:.6em; top:calc(1.3em + var(--sat))}
.tr-lb-a,.tr-lb-b{display:contents}
.tr-lb-status{margin-left:auto; display:flex; align-items:center; gap:.5em; font-size:.8em; font-weight:700; color:var(--muted); letter-spacing:.03em; text-shadow:0 .08em .2em rgba(0,0,0,.8); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; min-width:0}
.tr-lb-status::before{content:""; flex:none; width:.62em; height:.62em; border-radius:50%; background:var(--green); box-shadow:0 0 .5em var(--green)}
.tr-lb-code{display:flex; align-items:center; gap:1.2em; padding:.55em 1em .6em}
.tr-lb-code small{display:block; font-family:var(--display); font-weight:900; font-style:italic; text-transform:uppercase; font-size:.68em; letter-spacing:.1em; color:var(--muted); margin-bottom:.25em}
.tr-lb-codebox{flex:none}
.tr-lb-codebox b{display:block; font-family:var(--display); font-weight:900; font-style:italic; font-size:3.3em; line-height:.95; letter-spacing:.12em; color:var(--yellow); -webkit-text-stroke:.1em var(--ink); paint-order:stroke fill; text-shadow:.05em .07em 0 var(--orange),.09em .12em 0 var(--ink); user-select:text; -webkit-user-select:text}
.tr-lb-linkwrap{flex:1; min-width:0}
.tr-lb-links{display:flex; flex-direction:column; gap:.25em; border-radius:.6em}
.tr-lb-link{display:flex; align-items:center; gap:.6em; padding:.26em .55em .24em .7em; border-radius:.5em; background:rgba(255,255,255,.07); border:.12em solid transparent; cursor:pointer; pointer-events:auto; transition:background .1s,border-color .1s}
.tr-lb-link span{flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; font-family:ui-monospace,"SF Mono",Menlo,Consolas,monospace; font-size:.84em; font-weight:600; user-select:text; -webkit-user-select:text}
.tr-lb-link em{flex:none; font-family:var(--display); font-weight:900; font-style:italic; text-transform:uppercase; font-size:.66em; letter-spacing:.08em; color:var(--teal)}
.tr-lb-link:hover,.tr-lb-links.tr-focus .tr-lb-link:first-child{background:rgba(255,208,46,.16); border-color:var(--yellow)}
.tr-lb-link.copied{background:rgba(110,224,106,.18); border-color:var(--green)}
.tr-lb-link.copied em{color:var(--green)}
.tr-lb-players{padding:.55em .7em .65em}
.tr-lb-players h3{display:flex; justify-content:space-between; gap:1em; margin:0 .2em .4em; font-family:var(--display); font-weight:900; font-style:italic; text-transform:uppercase; font-size:.82em; letter-spacing:.1em; color:var(--yellow)}
.tr-lb-players h3 span:last-child{color:var(--muted); letter-spacing:.05em}
.tr-lb-grid{display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); grid-template-rows:repeat(4,2.3em); grid-auto-flow:column; gap:.28em .5em} /* 12 seats */
.tr-lb-p{display:flex; align-items:center; gap:.55em; min-width:0; padding:0 .6em 0 .45em; border-radius:.55em; background:rgba(255,255,255,.08); border:.12em solid transparent}
.tr-lb-p .tr-carsvg{flex:none; width:2.7em; height:1.44em}
.tr-lb-ic{flex:none; display:grid; place-items:center; width:2.7em; font-size:1em; color:var(--muted)}
.tr-lb-pn{flex:1; min-width:0; display:flex; flex-direction:column; line-height:1.08}
.tr-lb-pn b{display:flex; align-items:center; gap:.3em; min-width:0; font-family:var(--display); font-weight:900; font-style:italic; text-transform:uppercase; font-size:.88em; letter-spacing:.02em}
.tr-lb-pn b span{overflow:hidden; text-overflow:ellipsis; white-space:nowrap}
.tr-lb-pn small{font-size:.7em; font-weight:600; color:var(--muted); white-space:nowrap; overflow:hidden; text-overflow:ellipsis}
.tr-lb-crown{flex:none; font-style:normal; color:var(--yellow); font-size:1.15em; line-height:.8; text-shadow:0 .06em 0 var(--ink)}
.tr-lb-tag{flex:none; font-family:var(--display); font-weight:900; font-style:italic; text-transform:uppercase; font-size:.6em; letter-spacing:.1em; padding:.22em .55em .16em; border-radius:.4em; background:var(--yellow); color:var(--ink)}
.tr-lb-p.you{background:rgba(255,208,46,.17); border-color:rgba(255,208,46,.75)}
.tr-lb-p.bot{background:rgba(255,255,255,.035); border:.12em dashed var(--line)}
.tr-lb-p.bot b{color:var(--muted)}
.tr-lb-p.open{background:none; border:.12em dashed rgba(255,255,255,.08); justify-content:center; text-align:center}
.tr-lb-p.open b{justify-content:center; color:rgba(169,179,214,.45); font-size:.72em; letter-spacing:.1em}
.tr-lobby .tr-rows .tr-row{background:rgba(22,29,62,.82); padding-top:.3em; padding-bottom:.3em}
.tr-lobby .tr-rows .tr-row.tr-focus{background:rgba(72,62,30,.92)}
.tr-lobby .tr-sel b{min-width:9.5em; white-space:nowrap}
.tr-lobby:not(.host) [data-r="rows"], .tr-lobby:not(.host) [data-r="go"], .tr-lobby.host .tr-lb-guest{display:none}
.tr-lb-guest{display:flex; flex-direction:column; gap:.6em}
.tr-lb-guest .tr-td-meta{gap:1.4em; flex-wrap:wrap}
.tr-lb-wait{font-family:var(--display); font-weight:900; font-style:italic; text-transform:uppercase; font-size:1.1em; letter-spacing:.08em; color:var(--yellow)}
.tr-lb-wait i{font-style:normal; animation:tr-dots 1.2s infinite both}
.tr-lb-wait i:nth-child(2){animation-delay:.2s} .tr-lb-wait i:nth-child(3){animation-delay:.4s}
@keyframes tr-dots{0%,60%,100%{opacity:.2}30%{opacity:1}}
.tr-lb-foot{display:flex; gap:.7em}
.tr-lb-foot .tr-btn{flex:1; justify-content:center}
.tr-lb-foot .tr-btn.tr-focus{transform:scale(1.03)}
.tr-lb-foot .tr-btn.tr-focus::before{display:none}
/* ---- Quick race / Ranked, the track vote, friends, invites */
.tr-mp-quick{display:grid; grid-template-columns:1.25fr 1fr; gap:.6em}
.tr-mp-quick .tr-btn{flex-direction:column; align-items:flex-start; gap:.15em}
.tr-mp-quick .tr-btn.tr-go{align-items:flex-start}
.tr-mp-quick .tr-btn-s{font-size:.78em}
.tr-mp-quick.two{grid-template-columns:1fr 1fr; margin-top:-.2em}
.tr-mp-quick.two.solo{grid-template-columns:1fr}
.tr-mp-quick.two .tr-btn{padding-top:.5em; padding-bottom:.5em}
.tr-quick-bar{display:flex; align-items:center; gap:.8em; margin:0 .2em .55em; padding:.45em .7em; border-radius:.6em; background:rgba(255,107,26,.12); border:.08em solid rgba(255,107,26,.5)}
.tr-quick-bar.ranked{background:rgba(255,208,46,.1); border-color:rgba(255,208,46,.55)}
.tr-quick-mode{font-weight:800; text-transform:uppercase; letter-spacing:.12em; font-size:.78em; color:var(--orange)}
.tr-quick-bar.ranked .tr-quick-mode{color:var(--yellow)}
.tr-quick-seats{flex:1; min-width:0; font-size:.8em; font-weight:600; color:var(--muted); white-space:nowrap; overflow:hidden; text-overflow:ellipsis}
.tr-quick-t{font-weight:800; font-size:1.05em; font-variant-numeric:tabular-nums; color:#fff; white-space:nowrap}
.tr-quick-t.soon{color:var(--orange); animation:tr-pulse .9s ease-in-out infinite}
@keyframes tr-pulse{50%{opacity:.55}}
.tr-vote-card{padding:.55em .7em .65em}
.tr-vote-card h3{display:flex; justify-content:space-between; gap:1em; margin:0 .2em .45em; font-weight:800; text-transform:uppercase; font-size:.78em; letter-spacing:.12em; color:var(--cream)}
.tr-vote-card h3 span:last-child{color:var(--muted); letter-spacing:.05em}
.tr-vote-rows{display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); gap:.45em}
.tr-btn.tr-vote{flex-direction:column; align-items:flex-start; justify-content:center; gap:.1em; padding:.5em .8em; min-width:0}
.tr-btn.tr-vote .tr-btn-l{white-space:nowrap; overflow:hidden; text-overflow:ellipsis; max-width:100%}
.tr-btn.tr-vote .tr-btn-s{font-size:.74em}
.tr-btn.tr-vote.mine{border-color:var(--teal); box-shadow:0 0 0 .1em var(--teal), 0 .4em 1em rgba(0,0,0,.28)}
.tr-btn.tr-vote.mine .tr-btn-s{color:var(--teal)}
.tr-vote-go,.tr-vote-t.soon{color:var(--orange)}
.tr-vote-go{margin:.5em .2em 0; font-weight:800; text-transform:uppercase; letter-spacing:.1em; font-size:.8em; animation:tr-pulse .9s ease-in-out infinite}
.tr-vote-t{font-variant-numeric:tabular-nums}
.tr-res-vote{margin-top:.6em}
/* the weekend cup in a public room: its tracks, the table so far, the trophy at the end */
.tr-cup-card h3 span:first-child{display:flex; align-items:baseline; gap:.8em; min-width:0}
.tr-cup-card h3 small{font-size:.9em; font-weight:700; letter-spacing:.05em; color:var(--muted); text-transform:none; white-space:nowrap}
.tr-cup-tracks{display:flex; gap:.4em; margin:0 .1em .45em}
.tr-cup-trk{flex:1 1 0; min-width:0; display:flex; align-items:center; gap:.45em; padding:.34em .55em; border-radius:.5em; background:rgba(255,255,255,.05); border:.08em solid rgba(255,255,255,.09); font-weight:700; font-size:.82em; color:var(--muted); white-space:nowrap; overflow:hidden; text-overflow:ellipsis}
.tr-cup-trk i{flex:none; font-style:normal; font-weight:800; font-size:.86em; width:1.5em; height:1.5em; display:grid; place-items:center; border-radius:50%; background:rgba(255,255,255,.1)}
.tr-cup-trk.done{opacity:.5; text-decoration:line-through}
.tr-cup-trk.next{color:var(--cream); border-color:var(--orange); background:rgba(255,107,26,.14)}
.tr-cup-trk.next i{background:var(--orange); color:#1a1206}
.tr-cup-rows{display:flex; flex-wrap:wrap; gap:.35em .4em; margin:0 .1em}
.tr-cup-row{display:flex; align-items:center; gap:.45em; padding:.26em .6em .26em .32em; border-radius:2em; background:rgba(255,255,255,.06); font-size:.82em; max-width:100%}
.tr-cup-row i{flex:none; font-style:normal; font-weight:800; font-size:.86em; min-width:1.55em; height:1.55em; padding:0 .2em; display:grid; place-items:center; border-radius:1em; background:rgba(255,255,255,.12); color:var(--cream)}
.tr-cup-row.p1 i{background:#ffd23f; color:#1a1206}
.tr-cup-row.p2 i{background:#cfd6e4; color:#1a1206}
.tr-cup-row.p3 i{background:#e0975a; color:#1a1206}
.tr-cup-row b{font-weight:700; color:var(--cream); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; max-width:9em}
.tr-cup-row em{font-style:normal; font-weight:800; color:var(--muted); font-variant-numeric:tabular-nums}
.tr-cup-row.you{background:rgba(255,107,26,.2); box-shadow:inset 0 0 0 .08em var(--orange)}
.tr-cup-row.you em{color:var(--orange)}
.tr-cup-note{margin:0 .2em; font-size:.82em; color:var(--muted)}
.tr-cup-won{display:flex; align-items:baseline; flex-wrap:wrap; gap:.2em .8em; margin:.5em .1em 0; padding:.45em .7em; border-radius:.55em; background:rgba(255,255,255,.07); border:.08em solid rgba(255,255,255,.14)}
.tr-cup-won b{font-weight:800; color:var(--cream)}
.tr-cup-won span{font-size:.86em; font-weight:700; color:var(--muted); text-transform:capitalize}
.tr-cup-won.gold{border-color:#ffd23f; background:rgba(255,210,63,.13)}
.tr-cup-won.silver{border-color:#cfd6e4; background:rgba(207,214,228,.12)}
.tr-cup-won.bronze{border-color:#e0975a; background:rgba(224,151,90,.13)}
.tr-lobby.pub .tr-lb-code{opacity:.8}
.tr-friends .tr-side{width:40%; min-width:32em; max-width:40em; gap:.6em; top:calc(1em + var(--sat))}
.tr-fr-add{display:flex; gap:.6em; align-items:stretch}
.tr-fr-add .tr-rows{flex:1; min-width:0}
.tr-fr-add > .tr-btn{min-width:6em}
.tr-fr-card{display:flex; flex-direction:column; gap:.3em; max-height:52vh; overflow:auto}
.tr-fr-row{display:flex; align-items:center; gap:.7em; padding:.35em .45em .35em .6em; border-radius:.6em; background:rgba(255,255,255,.05)}
.tr-fr-row.req{background:rgba(25,211,197,.08); border:.08em solid rgba(25,211,197,.35)}
.tr-fr-name{flex:1; min-width:0; display:flex; flex-direction:column; line-height:1.15}
.tr-fr-name b{font-weight:800; white-space:nowrap; overflow:hidden; text-overflow:ellipsis}
.tr-fr-name small{font-size:.76em; font-weight:600; color:var(--muted)}
.tr-fr-act{display:flex; gap:.35em; flex:none}
.tr-fr-act .tr-btn.tr-small{padding:.32em .8em .3em; font-size:.85em}
.tr-fr-sub{margin:.5em .2em .1em; font-weight:800; text-transform:uppercase; font-size:.74em; letter-spacing:.12em; color:var(--muted)}
.tr-fr-empty{padding:.6em .4em; color:var(--muted); font-weight:600; font-size:.92em}
.tr-fr-empty.err{color:#ffb0c6}
.tr-fr-party{display:flex; flex-direction:column; gap:.45em}
.tr-fr-party h3{display:flex; justify-content:space-between; margin:0 .2em; font-weight:800; text-transform:uppercase; font-size:.78em; letter-spacing:.12em; color:var(--cream)}
.tr-fr-party h3 span:last-child{color:var(--muted)}
.tr-fr-chips{display:flex; flex-wrap:wrap; gap:.35em}
.tr-fr-chip{display:inline-flex; align-items:center; gap:.4em; padding:.25em .7em; border-radius:2em; background:rgba(255,255,255,.08); font-weight:700; font-size:.9em}
.tr-fr-chip.lead{background:rgba(255,107,26,.16); border:.08em solid rgba(255,107,26,.6)}
.tr-fr-chip small{font-size:.72em; color:var(--orange); text-transform:uppercase; letter-spacing:.08em}
.tr-fr-note{margin:0 .2em; font-size:.82em; color:var(--muted)}
.tr-dot{flex:none; width:.6em; height:.6em; border-radius:50%; background:rgba(255,255,255,.22)}
.tr-dot.online{background:var(--green); box-shadow:0 0 .45em var(--green)}
.tr-dot.lobby{background:var(--yellow); box-shadow:0 0 .45em var(--yellow)}
.tr-dot.racing{background:var(--orange); box-shadow:0 0 .45em var(--orange)}
.tr-dot.none{background:none; border:.1em solid rgba(255,255,255,.25)}
.tr-invites{position:absolute; right:calc(1em + var(--sar, 0px)); top:calc(4.2em + var(--sat)); z-index:60; display:flex; flex-direction:column; gap:.5em; width:22em; max-width:calc(100% - 2em); pointer-events:none}
.tr-invite{display:flex; flex-direction:column; gap:.5em; padding:.7em .8em; border-radius:.8em; background:rgba(22,27,46,.97); border:.08em solid rgba(255,107,26,.6); box-shadow:0 .6em 1.4em rgba(0,0,0,.45); pointer-events:auto; animation:tr-invite-in .25s ease-out both}
.tr-invite-t{display:flex; flex-direction:column; line-height:1.2}
.tr-invite-t b{font-weight:800}
.tr-invite-t small{font-size:.82em; color:var(--muted)}
.tr-invite-b{display:flex; gap:.4em}
.tr-invite-b .tr-btn{flex:1; justify-content:center; font:inherit; font-weight:700}
@keyframes tr-invite-in{from{opacity:0; transform:translateX(1em)}}
.tr-hum{display:inline-block; margin-left:.7em; padding:.2em .5em .14em; border-radius:.4em; background:var(--teal); color:var(--ink); font-family:var(--display); font-weight:900; font-style:italic; font-size:.58em; letter-spacing:.1em; vertical-align:.2em}
.tr-table tr.me .tr-hum{background:var(--ink); color:var(--yellow)}
/* ---- leaderboards and profile (builds with the ONLINE flag) */
.tr-boards .tr-side{gap:.6em; top:calc(1.3em + var(--sat))}
.tr-boards .tr-rows .tr-row{background:rgba(22,29,62,.82)}
.tr-boards .tr-rows .tr-row.tr-focus{background:rgba(72,62,30,.92)}
.tr-bd-card{flex:1 1 auto; min-height:8em; padding:.5em .65em; overflow:auto; touch-action:pan-x pan-y; -webkit-overflow-scrolling:touch}
.tr-bd-card.tr-focus{border-color:var(--yellow)}
.tr-bd-table td{cursor:pointer}
.tr-bd-table td.n{max-width:11em; overflow:hidden; text-overflow:ellipsis}
.tr-bd-table tr.cur td{background:rgba(255,255,255,.17)}
.tr-bd-table tr.cur td:first-child{box-shadow:inset .32em 0 0 var(--orange)}
.tr-bd-card.tr-focus .tr-bd-table tr.cur td{background:rgba(255,208,46,.3)}
.tr-bd-table tr.me td, .tr-bd-card.tr-focus .tr-bd-table tr.me.cur td{background:var(--yellow)}
.tr-bd-table tr.apart td{border-top:.55em solid transparent; background-clip:padding-box}
.tr-bd-dot{display:inline-block; width:.62em; height:.62em; margin-right:.5em; border-radius:50%; background:var(--teal); vertical-align:.04em}
.tr-bd-dot.y{background:var(--yellow)} .tr-bd-dot.p{background:var(--pink)}
.tr-table tr.me .tr-bd-dot{box-shadow:0 0 0 .12em var(--ink)}
.tr-bd-empty{height:100%; min-height:7em; display:flex; flex-direction:column; align-items:center; justify-content:center; gap:.8em; padding:0 1em; text-align:center; font-weight:700; line-height:1.4; color:var(--muted)}
.tr-bd-empty .err, .tr-bd-status .err{color:#ffb0c6}
.tr-bd-status{display:flex; justify-content:space-between; align-items:baseline; gap:1em; min-height:1.3em; padding:0 .3em; font-size:.9em; font-weight:700; color:var(--muted); text-shadow:0 .08em .2em rgba(0,0,0,.8)}
.tr-bd-status b{flex:none; font-family:var(--display); font-weight:900; font-style:italic; text-transform:uppercase; font-size:.85em; letter-spacing:.06em}
.tr-pf-info{padding:0 .3em; font-size:.92em; font-weight:600; line-height:1.4; color:var(--muted); text-shadow:0 .08em .2em rgba(0,0,0,.8)}
/* a password row: the field, and Show / Hide next to it */
.tr-secret{display:flex; align-items:center; gap:.45em; min-width:0}
.tr-secret .tr-input{width:14em; min-width:0}
.tr-eye{flex:none; min-width:3.6em; padding:.34em .5em .3em; border-radius:.5em; border:.14em solid var(--line); font-family:var(--display); font-weight:900; font-style:italic; font-size:.72em; letter-spacing:.06em; text-transform:uppercase; text-align:center; color:var(--muted); cursor:pointer}
.tr-eye:hover, .tr-row.tr-focus .tr-eye{color:var(--cream); border-color:rgba(255,255,255,.4)}
.tr-pf-foot{display:flex; gap:.7em; margin-top:.3em}
.tr-pf-foot .tr-btn{min-width:9em; justify-content:center}
.tr-pf-foot .tr-btn.tr-focus{transform:scale(1.03)}
.tr-pf-foot .tr-btn.tr-focus::before{display:none}
.tr-btn.tr-danger, .tr-btn.tr-danger.tr-focus{background:var(--pink); border-color:transparent; color:#fff}
.tr-btn.tr-danger.tr-focus{box-shadow:0 0 0 .12em #fff, 0 .5em 1.4em rgba(255,61,119,.4)}
.tr-btn.tr-danger .tr-btn-ic{color:inherit}
.tr-rw-globe{flex:none; width:1.9em; height:1.9em; display:grid; place-items:center; border-radius:50%; background:var(--teal); color:var(--ink); border:.14em solid var(--ink); font-family:var(--display); font-weight:900; font-style:normal}
.tr-rw-board.hot .tr-rw-globe{background:var(--yellow)}

/* ------------------------------------------------------------------ oil drops, garage, match history */
.tr-drop{flex:none; vertical-align:-.15em; filter:drop-shadow(0 0 .22em rgba(214,70,255,.75)) drop-shadow(0 .06em 0 rgba(0,0,0,.6))}
.tr-drops{display:inline-flex; align-items:center; gap:.3em; white-space:nowrap}
.tr-drops b{font-family:var(--display); font-weight:900; font-style:italic; color:#f0c6ff; letter-spacing:.03em}
.tr-chip.tr-drops{background:#241034; border-color:#c04dff; color:#f0c6ff}
/* the wallet: always on screen in the menus, top right, so the player knows what they can spend */
/* ---- career (Online.jsx Career): six dark cards in a 3x2 grid */
.tr-career{font-family:var(--ui)}
.tr-cr-head{position:absolute; left:calc(2.6em + var(--sal)); top:calc(1em + var(--sat)); pointer-events:auto}
.tr-cr-wait{position:absolute; left:50%; top:45%; transform:translate(-50%,-50%); padding:1.2em 2em; font-weight:600; color:var(--muted)}
.tr-cr-grid{position:absolute; left:calc(2.6em + var(--sal)); right:calc(2.6em + var(--sar)); top:calc(4.6em + var(--sat)); bottom:calc(5.4em + var(--sab)); max-width:84em; margin:0 auto; display:grid; grid-template-columns:1fr 1.15fr 1fr; grid-template-rows:1fr 1fr; gap:.9em; pointer-events:auto; animation:tr-hub-in .36s cubic-bezier(.2,.9,.3,1) both}
.tr-cr-card{position:relative; display:flex; flex-direction:column; gap:.55em; min-height:0; overflow:hidden; padding:.9em 1.1em; border-radius:1em; background:rgba(22,27,46,.97); border:.08em solid rgba(255,255,255,.16); box-shadow:0 .5em 1.4em rgba(0,0,0,.35)}
.tr-cr-card h3{display:flex; align-items:center; gap:.5em; margin:0; font-size:.78em; font-weight:700; letter-spacing:.18em; text-transform:uppercase; color:#c3cae0}
.tr-cr-card h3 .tr-btn-icsvg{width:1.45em; height:1.45em; color:var(--orange)}
.tr-cr-card h3 em{margin-left:auto; font-style:normal; letter-spacing:.06em; text-transform:none; font-weight:600; color:#8f98b3}
.tr-cr-lv{display:flex; align-items:center; gap:.9em}
.tr-cr-lv > span{flex:1; display:flex; flex-direction:column; gap:.3em; min-width:0}
.tr-cr-lv small{font-size:.82em; font-weight:600; color:#dfe4f2}
.tr-cr-num{display:grid; place-items:center; flex:none; width:2.3em; height:2.3em; border-radius:.55em; background:linear-gradient(160deg,#ff8a3d,var(--orange) 55%,#d94e05); color:#121522; font-family:var(--ui); font-weight:800; font-size:1.9em; box-shadow:0 .2em .7em rgba(255,107,26,.35); transform:skewX(-8deg)}
.tr-cr-num.sm{font-size:1.45em; background:linear-gradient(160deg,#5cf0e3,var(--teal) 55%,#0a978c); box-shadow:0 .2em .7em rgba(25,211,197,.3)}
.tr-cr-dim{color:#8f98b3 !important; font-weight:500 !important; white-space:nowrap; overflow:hidden; text-overflow:ellipsis}
.tr-cr-bar{display:block; height:.5em; border-radius:.3em; background:rgba(255,255,255,.08); overflow:hidden}
.tr-cr-bar > i{display:block; height:100%; border-radius:inherit; background:linear-gradient(90deg,#ff9a4d,var(--orange)); transition:width .5s cubic-bezier(.2,.9,.3,1)}
.tr-cr-bar.done > i{background:linear-gradient(90deg,#8ff0a0,var(--green))}
.tr-cr-bar.season > i{background:linear-gradient(90deg,#6ff3e8,var(--teal))}
.tr-cr-note{margin:auto 0 0; font-size:.74em; line-height:1.35; color:#8f98b3}
.tr-cr-ch{list-style:none; margin:0; padding:0; display:flex; flex-direction:column; gap:.55em}
.tr-cr-ch li{display:flex; flex-direction:column; gap:.28em}
.tr-cr-ch li > span{display:flex; align-items:baseline; justify-content:space-between; gap:.6em}
.tr-cr-ch b{font-weight:600; font-size:.92em; color:#fff}
.tr-cr-ch small{font-size:.72em; color:#8f98b3; white-space:nowrap}
.tr-cr-ch li.done b{color:#a8f0b0}
.tr-cr-streak{display:flex; align-items:center; gap:.7em; margin-top:auto; padding-top:.5em; border-top:.06em solid rgba(255,255,255,.08)}
.tr-cr-streak small{font-size:.7em; font-weight:700; letter-spacing:.16em; text-transform:uppercase; color:#8f98b3}
.tr-cr-streak b{margin-left:auto; font-weight:700; font-size:.9em}
.tr-cr-dots{display:flex; gap:.32em}
.tr-cr-dots i{width:.85em; height:.85em; border-radius:50%; background:rgba(255,255,255,.1); border:.08em solid rgba(255,255,255,.12)}
.tr-cr-dots i.on{background:var(--orange); border-color:#ffb27a; box-shadow:0 0 .5em rgba(255,107,26,.5)}
.tr-cr-dots i.gift{border-radius:.2em; transform:rotate(45deg) scale(.9)}
.tr-cr-dots i.gift.on{background:var(--yellow); border-color:#fff2b0}
.tr-cr-event{background:linear-gradient(160deg,rgba(54,30,12,.97),rgba(22,27,46,.97) 55%); border-color:rgba(255,107,26,.45)}
.tr-cr-evtitle{display:flex; flex-direction:column; gap:.3em}
.tr-cr-evtitle > b{font-size:1.5em; font-weight:800; color:#fff; line-height:1.05}
.tr-cr-twist{font-size:.8em; color:#dfe4f2}
.tr-cr-twist small{display:inline-block; margin-right:.5em; padding:.12em .5em; border-radius:.35em; background:rgba(255,107,26,.2); color:#ffb27a; font-weight:700; letter-spacing:.04em}
.tr-cr-evme{display:flex; gap:.6em}
.tr-cr-evme > span{flex:1; padding:.35em .55em; border-radius:.55em; background:rgba(0,0,0,.25)}
.tr-cr-evme small{display:block; font-size:.62em; font-weight:700; letter-spacing:.12em; text-transform:uppercase; color:#8f98b3}
.tr-cr-evme b{font-size:1.15em; font-weight:800}
.tr-cr-board{list-style:none; margin:0; padding:0; display:flex; flex-direction:column; gap:.18em; font-size:.82em}
.tr-cr-board li{display:flex; align-items:center; gap:.6em; padding:.18em .5em; border-radius:.4em}
.tr-cr-board li i{width:1.4em; font-style:normal; font-weight:700; color:#8f98b3}
.tr-cr-board li span{flex:1; overflow:hidden; text-overflow:ellipsis; white-space:nowrap}
.tr-cr-board li b{font-weight:700}
.tr-cr-board li.you{background:rgba(255,107,26,.16); color:#fff}
.tr-cr-board li.empty{color:#8f98b3}
.tr-cr-event .tr-btn{margin-top:auto; justify-content:center}
.tr-cr-tiers{display:grid; grid-template-columns:repeat(30,1fr); gap:.14em; margin-top:auto}
.tr-cr-tiers i{height:.55em; border-radius:.15em; background:rgba(255,255,255,.08)}
.tr-cr-tiers i.on{background:var(--teal)}
.tr-cr-tiers i.big{height:.9em; margin-top:-.35em; background:rgba(255,255,255,.18)}
.tr-cr-tiers i.big.on{background:var(--yellow)}
.tr-cr-ranked{--rc:#7c86a6}
.tr-cr-rank{display:flex; align-items:center; gap:.8em}
.tr-cr-rank b{display:block; font-size:1.35em; font-weight:800; color:var(--rc)}
.tr-cr-rank small{font-size:.8em; color:#dfe4f2}
.tr-cr-shield{display:grid; place-items:center; width:2.6em; height:2.6em; border-radius:.7em; background:radial-gradient(circle at 35% 30%,rgba(255,255,255,.25),transparent 60%),var(--rc); color:#121522; box-shadow:0 0 1em color-mix(in srgb,var(--rc) 45%,transparent)}
.tr-cr-shield .tr-btn-icsvg{width:62%; height:62%}
.tr-cr-shield.none{background:rgba(255,255,255,.08); color:#8f98b3; box-shadow:none}
.tr-cr-look .tr-rows{display:flex; flex-direction:column; gap:.3em}
.tr-cr-look .tr-row{padding:.32em .6em; font-size:.86em}
.tr-cr-lookrow{position:relative}
.tr-cr-lookrow::before{content:""; position:absolute; left:-.5em; top:50%; width:.32em; height:60%; transform:translateY(-50%); border-radius:.2em; background:var(--lc,transparent)}
.tr-cr-foot{position:absolute; left:calc(2.6em + var(--sal)); right:calc(2.6em + var(--sar)); bottom:calc(2.4em + var(--sab)); max-width:84em; margin:0 auto; display:flex; align-items:center; justify-content:space-between; gap:1em; pointer-events:auto}
.tr-cr-foot .tr-btn{min-width:9em; justify-content:center}
/* ---- trophies, the collection book, rivals, the crew, the cup (Extras.jsx) ---- */
.tr-tabs{display:flex; gap:.2em; margin-left:.6em; padding:.2em; border-radius:.8em; background:rgba(22,27,46,.95); border:.08em solid rgba(255,255,255,.16); font-family:var(--ui); pointer-events:auto}
.tr-tabs.tr-focus{border-color:var(--orange); box-shadow:0 0 0 .14em rgba(255,107,26,.28)}
.tr-tab{position:relative; appearance:none; border:0; margin:0; background:transparent; color:#aab3cf; font:inherit; font-weight:700; font-size:.86em; padding:.42em .95em; border-radius:.6em; cursor:pointer; white-space:nowrap}
.tr-tab:hover{color:#fff; background:rgba(255,255,255,.07)}
.tr-tab.on{background:var(--orange); color:#fff}
.tr-tab i{position:absolute; top:-.35em; right:-.25em; min-width:1.35em; height:1.35em; padding:0 .3em; border-radius:1em; background:var(--pink); color:#fff; font-style:normal; font-size:.7em; display:grid; place-items:center}
.tr-ex-body{position:absolute; left:calc(2.6em + var(--sal)); right:calc(2.6em + var(--sar)); top:calc(4.6em + var(--sat)); bottom:calc(5.4em + var(--sab)); max-width:84em; margin:0 auto; display:grid; gap:.9em; min-height:0; pointer-events:auto; font-family:var(--ui); animation:tr-hub-in .36s cubic-bezier(.2,.9,.3,1) both}
.tr-ex-body > .tr-card, .tr-ex-body .tr-col-car{background:rgba(22,27,46,.97); border:.08em solid rgba(255,255,255,.16); -webkit-backdrop-filter:none; backdrop-filter:none}
.tr-ex-body > .tr-card{display:flex; flex-direction:column; gap:.5em; min-height:0; min-width:0}
.tr-scroll{position:relative; overflow-y:auto; -webkit-overflow-scrolling:touch; overscroll-behavior:contain; scrollbar-width:thin; scrollbar-color:rgba(255,255,255,.25) transparent}
.tr-at{display:block; min-width:0}
.tr-extras .tr-fr-add > .tr-at:last-child .tr-btn{min-width:6em; height:100%}
.tr-extras .tr-fr-sub{display:flex; justify-content:space-between; gap:1em; margin:.2em .2em 0}
.tr-extras .tr-fr-sub span:last-child:not(:first-child){color:var(--orange); letter-spacing:.06em}
.tr-extras .tr-btn.tr-small{padding:.32em .85em .3em; font-size:.88em}
.tr-extras .tr-cr-foot .tr-btn.tr-small{padding:.4em 1em .38em; font-size:1em}
/* trophies */
.tr-tro{grid-template-columns:1fr 17em}
.tr-tro-shelf{padding:.6em 1.1em .2em}
.tr-tro-grid{--row:6.5em; display:grid; grid-template-columns:repeat(auto-fill,minmax(4.7em,1fr)); grid-auto-rows:var(--row); background:repeating-linear-gradient(180deg,transparent 0,transparent calc(var(--row) - 1.05em),#6f4733 calc(var(--row) - 1.05em),#4a2f22 calc(var(--row) - .55em),rgba(0,0,0,.4) calc(var(--row) - .55em),transparent calc(var(--row) - .1em),transparent var(--row))}
.tr-tro-tile{position:relative; display:flex; align-items:flex-end; justify-content:center; padding-bottom:1em; cursor:pointer; border-radius:.7em .7em 0 0}
.tr-tro-tile .tr-trophy{height:4.9em; width:auto; transition:transform .15s cubic-bezier(.2,1.4,.4,1)}
.tr-tro-tile.got .tr-trophy{filter:drop-shadow(0 0 .35em rgba(255,201,60,.35))}
.tr-tro-tile.tr-focus{background:linear-gradient(180deg,rgba(255,107,26,0),rgba(255,107,26,.22))}
.tr-tro-tile.tr-focus .tr-trophy{transform:translateY(-.25em) scale(1.12)}
.tr-tro-tile.tr-focus::after{content:""; position:absolute; left:18%; right:18%; bottom:.55em; height:.22em; border-radius:.2em; background:var(--orange)}
.tr-tro-pip{position:absolute; left:26%; right:26%; bottom:1.25em; height:.22em; border-radius:.2em; background:rgba(0,0,0,.6); overflow:hidden}
.tr-tro-pip i{display:block; height:100%; background:var(--teal)}
.tr-tro-info{align-items:center; text-align:center; gap:.45em; padding:1.2em 1.1em}
.tr-tro-info .tr-trophy.big{height:8.5em; width:auto; margin-bottom:.2em; animation:tr-pop .3s cubic-bezier(.2,1.6,.4,1)}
.tr-tro-info.got .tr-trophy.big{filter:drop-shadow(0 0 .8em rgba(255,201,60,.45))}
.tr-tro-info > b{font-size:1.3em; font-weight:800; line-height:1.1}
.tr-tro-info > p{margin:0; font-size:.9em; line-height:1.35; color:#c3cae0}
.tr-tro-tier{font-size:.68em; font-weight:800; letter-spacing:.18em; text-transform:uppercase; color:#d98a4e}
.tr-tro-tier.t-silver{color:#cfd6e6} .tr-tro-tier.t-gold{color:#ffc93c}
.tr-tro-prog{display:flex; flex-direction:column; gap:.3em; width:100%; margin-top:.3em}
.tr-tro-prog small{font-size:.78em; font-weight:700; color:#8f98b3}
.tr-tro-done{display:inline-flex; align-items:center; gap:.5em; margin-top:.3em; font-size:.86em; font-weight:700; color:var(--green)}
.tr-tro-done .tr-rw-tick{font-size:.62em}
.tr-tro-pay{display:inline-flex; align-items:center; gap:.35em; margin-top:auto; padding:.3em .8em; border-radius:2em; background:rgba(192,77,255,.14); border:.08em solid rgba(192,77,255,.5); font-size:.82em; font-weight:700; color:#f0c6ff}
.tr-tro-pay .tr-dropic{width:1em; height:1em}
/* the collection book */
.tr-col{grid-template-rows:auto 1fr}
.tr-col-top{flex-direction:row !important; align-items:center; gap:1.6em !important; padding:.8em 1.4em 1.9em}
.tr-col-count{display:flex; flex-direction:column; line-height:1.05; flex:none}
.tr-col-count b{font-size:2.3em; font-weight:800; color:var(--orange)}
.tr-col-count small{font-size:.72em; font-weight:700; letter-spacing:.08em; text-transform:uppercase; color:#8f98b3}
.tr-col-track{position:relative; flex:1; margin-right:3.2em}
.tr-col-track .tr-cr-bar{height:.7em}
.tr-col-step{position:absolute; top:-.28em; transform:translateX(-50%); display:flex; flex-direction:column; align-items:center; gap:.12em; white-space:nowrap}
.tr-col-step i{width:1.25em; height:1.25em; border-radius:50%; background:#1a2036; border:.16em solid #5a6488}
.tr-col-step.done i{background:var(--green); border-color:#fff}
.tr-col-step b{font-size:.74em; font-weight:800}
.tr-col-step small{font-size:.62em; font-weight:600; color:#8f98b3}
.tr-col-step.done small{color:var(--green)}
.tr-col-grid{display:grid; grid-template-columns:repeat(4,1fr); grid-auto-rows:minmax(4.4em,1fr); gap:.6em; min-height:0; padding:.1em}
.tr-col-car{display:flex; align-items:center; gap:.9em; padding:.5em 1em; border-radius:.8em; cursor:pointer; min-width:0}
.tr-col-car .tr-carsvg{width:4.4em; height:auto; flex:none; filter:drop-shadow(0 .15em 0 rgba(0,0,0,.45))}
.tr-col-car.none .tr-carsvg{opacity:.55}
.tr-col-car.full{border-color:rgba(255,201,60,.7); background:linear-gradient(135deg,rgba(255,201,60,.14),rgba(22,27,46,.97) 55%)}
.tr-col-car.tr-focus{border-color:var(--orange); box-shadow:0 0 0 .14em rgba(255,107,26,.28)}
.tr-col-name{flex:1; min-width:0; display:flex; flex-direction:column; gap:.4em; line-height:1.15}
.tr-col-name b{font-weight:800; font-size:1em; white-space:nowrap; overflow:hidden; text-overflow:ellipsis}
.tr-col-name small{margin-left:.35em; font-size:.74em; font-weight:700; color:#8f98b3; white-space:nowrap}
.tr-col-sws{display:flex; align-items:center; gap:.3em; min-width:0}
.tr-col-sw{flex:none; width:1.35em; height:1.35em; border-radius:50%; background:transparent; border:.12em dashed rgba(255,255,255,.22)}
.tr-col-sw.on{background:linear-gradient(135deg,var(--c1) 0 55%,var(--c2) 55% 100%); border:.1em solid rgba(255,255,255,.85); box-shadow:0 .1em .25em rgba(0,0,0,.5)}
/* 4:3: smaller car pictures and swatches so each book page keeps its name and count on one line */
@container stage (max-aspect-ratio:3/2){
  .tr-col-car{gap:.6em; padding:.5em .7em}
  .tr-col-car .tr-carsvg{width:3.4em}
  .tr-col-sw{width:1.15em; height:1.15em}
}
/* rivals */
.tr-riv{grid-template-columns:1.7fr 1fr}
.tr-riv-card{gap:.35em !important; padding:.7em .8em}
.tr-riv-row, .tr-crew-row{display:flex; align-items:center; gap:.75em; padding:.4em .5em .4em .6em; border-radius:.6em; background:rgba(255,255,255,.05)}
.tr-riv-n{display:grid; place-items:center; flex:none; min-width:1.8em; height:1.6em; border-radius:.45em; background:rgba(255,255,255,.08); font-style:normal; font-weight:800; font-size:.8em; color:#c3cae0}
.tr-riv-rec{display:flex; flex-direction:column; align-items:center; gap:.12em; flex:none; width:6.2em}
.tr-riv-rec b{font-size:1.15em; font-weight:800; line-height:1}
.tr-riv-rec b i{font-style:normal; margin:0 .18em; color:#8f98b3}
.tr-riv-rec small{font-size:.64em; font-weight:700; letter-spacing:.1em; text-transform:uppercase; color:#8f98b3}
.tr-riv-bar{display:block; width:100%; height:.3em; border-radius:.2em; background:rgba(255,95,134,.55); overflow:hidden}
.tr-riv-bar i{display:block; height:100%; background:var(--green)}
.tr-riv-row.up .tr-riv-rec small{color:var(--green)} .tr-riv-row.down .tr-riv-rec small{color:#ff8fab}
.tr-riv-how{gap:.6em !important}
.tr-riv-how h3{display:flex; align-items:center; gap:.5em; margin:0; font-size:.78em; font-weight:700; letter-spacing:.18em; text-transform:uppercase; color:#c3cae0}
.tr-riv-how h3 .tr-btn-icsvg{width:1.45em; height:1.45em; color:var(--orange)}
.tr-riv-how p{margin:0; font-size:.88em; line-height:1.4; color:#c3cae0}
/* the crew */
.tr-crew{grid-template-columns:1.15fr 1fr 1fr}
.tr-crew.none{grid-template-columns:1fr 1.3fr}
.tr-crew > .tr-card{gap:.4em !important; padding:.8em .9em}
.tr-crew-head{display:flex; align-items:center; gap:.8em}
.tr-crew-head > span:nth-child(2){flex:1; min-width:0; display:flex; flex-direction:column; line-height:1.15}
.tr-crew-head b{font-size:1.25em; font-weight:800; white-space:nowrap; overflow:hidden; text-overflow:ellipsis}
.tr-crew-head small{font-size:.76em; font-weight:600; color:#8f98b3}
.tr-crew-tag{flex:none; padding:.18em .5em .14em; border-radius:.4em; background:#12172a; border:.1em solid var(--teal); color:var(--teal); font-weight:800; font-size:.8em; letter-spacing:.1em}
.tr-crew-tag.big{font-size:1.15em; padding:.3em .6em .24em}
.tr-crew-row.you{background:rgba(25,211,197,.1); box-shadow:inset 0 0 0 .08em rgba(25,211,197,.4)}
.tr-crew-pts{flex:none; font-weight:800; text-align:right}
.tr-crew-pts small{margin-left:.25em; font-size:.66em; font-weight:700; color:#8f98b3; text-transform:uppercase; letter-spacing:.08em}
.tr-crew-create .tr-btn, .tr-cup-play .tr-btn{justify-content:center}
.tr-crew-leave{margin-top:auto; align-self:flex-start}
.tr-crew-leave .tr-btn{opacity:.8}
.tr-crew .tr-cr-note{margin-top:.2em}
.tr-lb-crew{flex:none; font-style:normal; font-family:var(--ui); font-weight:800; font-size:.72em; letter-spacing:.08em; padding:.1em .35em .06em; border-radius:.3em; border:.1em solid var(--teal); color:var(--teal); background:#12172a; text-transform:uppercase}
.tr-lb-rec{flex:none; font-family:var(--ui); font-weight:800; font-size:.72em; padding:.18em .5em; border-radius:.4em; background:rgba(255,255,255,.1); color:#c3cae0}
.tr-lb-rec.up{background:rgba(110,224,106,.18); color:var(--green)} .tr-lb-rec.down{background:rgba(255,95,134,.18); color:#ff8fab}
/* the weekend cup */
.tr-cup{grid-template-columns:1.25fr 1fr}
.tr-cup > .tr-card{gap:.6em !important}
.tr-cup-title{display:flex; align-items:center; gap:.9em}
.tr-cup-title .tr-trophy{height:4.6em; width:auto; flex:none; filter:drop-shadow(0 0 .6em rgba(255,201,60,.4))}
.tr-cup-title span{display:flex; flex-direction:column; line-height:1.15; min-width:0}
.tr-cup-title b{font-size:1.5em; font-weight:800}
.tr-cup-title small{font-size:.8em; font-weight:600; color:#8f98b3}
.tr-cup-tracks{list-style:none; margin:0; padding:0; display:grid; grid-template-columns:1fr 1fr; gap:.35em}
.tr-cup-tracks li{display:flex; align-items:center; gap:.6em; padding:.4em .6em; border-radius:.55em; background:rgba(255,255,255,.05); font-size:.9em}
.tr-cup-tracks li i{display:grid; place-items:center; flex:none; width:1.6em; height:1.6em; border-radius:50%; background:var(--orange); color:#fff; font-style:normal; font-weight:800; font-size:.8em}
.tr-cup-tracks li span{flex:1; font-weight:700; white-space:nowrap; overflow:hidden; text-overflow:ellipsis}
.tr-cup-tracks li small{font-size:.74em; color:#8f98b3}
.tr-cup-pay{display:flex; gap:.5em}
.tr-cup-pay > span{flex:1; display:flex; flex-direction:column; align-items:center; gap:.1em; padding:.45em .4em; border-radius:.6em; background:rgba(0,0,0,.25); text-align:center}
.tr-cup-pay .tr-trophy{height:2.9em; width:auto}
.tr-cup-pay b{font-weight:800; font-size:.92em}
.tr-cup-pay small{font-size:.66em; font-weight:600; color:#8f98b3}
.tr-cup-play{margin-top:auto}
.tr-cup-past{display:flex; flex-wrap:wrap; gap:.5em}
.tr-cup-past > span{display:flex; flex-direction:column; align-items:center; width:5.2em; text-align:center}
.tr-cup-past .tr-trophy{height:3em; width:auto}
.tr-cup-past small{font-size:.62em; font-weight:600; color:#8f98b3; line-height:1.2}
/* the notice bar of the main menu */
.tr-hub.three{grid-template-columns:1.3fr 1fr 1fr 1fr}
.tr-hub.three .tr-tile-mode .tr-tile-s{font-size:.78em}
.tr-hub.noted{grid-template-rows:auto 1fr 1fr auto}
.tr-hub.noted > .tr-hub-low{grid-row:4}
.tr-hubnote{grid-column:1 / -1; grid-row:1; align-self:start; display:flex; align-items:center; gap:.8em; padding:.45em .55em .45em .8em; border-radius:.9em; background:rgba(22,27,46,.97); border:.08em solid rgba(25,211,197,.55); box-shadow:0 .4em 1.1em rgba(0,0,0,.35); animation:tr-rowin .35s ease-out both}
.tr-hubnote.k-gift{border-color:rgba(255,201,60,.7)} .tr-hubnote.k-cup{border-color:rgba(255,107,26,.7)}
.tr-hubnote-ic{flex:none; display:grid; place-items:center; width:2.2em; height:2.2em; border-radius:.6em; background:rgba(25,211,197,.16); color:var(--teal)}
.tr-hubnote.k-gift .tr-hubnote-ic{background:rgba(255,201,60,.16); color:var(--yellow)} .tr-hubnote.k-cup .tr-hubnote-ic{background:rgba(255,107,26,.16); color:var(--orange)}
.tr-hubnote-ic .tr-btn-icsvg{width:1.4em; height:1.4em}
.tr-hubnote-t{flex:1; min-width:0; display:flex; flex-direction:column; line-height:1.2}
.tr-hubnote-t b{font-weight:800; white-space:nowrap; overflow:hidden; text-overflow:ellipsis}
.tr-hubnote-t small{font-size:.82em; font-weight:600; color:#aab3cf; white-space:nowrap; overflow:hidden; text-overflow:ellipsis}
.tr-hubnote-more{flex:none; font-style:normal; font-weight:800; font-size:.78em; color:#8f98b3}
.tr-hubnote .tr-btn.tr-small{font-size:.9em}
/* results: trophies and the collection */
.tr-rw-tro{background:linear-gradient(90deg,rgba(255,201,60,.26),rgba(255,201,60,.05))}
.tr-rw-tro .tr-trophy{height:2.3em; width:auto}
.tr-rw-col{background:linear-gradient(90deg,rgba(25,211,197,.2),rgba(25,211,197,.04)); border-color:rgba(25,211,197,.5)}
.tr-rw-riv{background:linear-gradient(90deg,rgba(255,255,255,.12),rgba(255,255,255,.03)); border-color:rgba(255,255,255,.3)}
.tr-rw-riv .tr-rw-lvbig{width:auto; min-width:1.9em; padding:0 .45em; border-radius:1em; background:#39426a; font-size:.86em}
.tr-rw-riv.upd .tr-rw-lvbig{background:var(--green); color:var(--ink)} .tr-rw-riv.down .tr-rw-lvbig{background:var(--pink)}
.tr-rw-riv .tr-rw-ic{width:auto; min-width:2.5em}
.tr-rw-wb .tr-rw-lvbig{background:var(--yellow); color:var(--ink); font-size:.86em}
.tr-rw-dare .tr-input{margin-top:.3em; width:100%; font-size:.8em}
.tr-rw-dare.err .tr-rw-globe{background:var(--pink); color:#fff}
.tr-cr-list{list-style:none; margin:0; padding:0; display:flex; flex-direction:column; gap:.3em}
.tr-cr-list li{display:flex; align-items:center; gap:.6em; padding:.3em .5em; border-radius:.5em; background:rgba(255,255,255,.04); font-size:.84em}
.tr-cr-list li i{display:grid; place-items:center; flex:none; min-width:1.8em; height:1.5em; border-radius:.4em; background:rgba(255,255,255,.08); font-style:normal; font-weight:700; font-size:.85em; color:#c3cae0; box-shadow:inset .22em 0 0 var(--lc,transparent)}
.tr-cr-list li span{flex:1; font-weight:600; color:#fff; overflow:hidden; text-overflow:ellipsis; white-space:nowrap}
.tr-cr-list li small{font-size:.78em; color:#8f98b3; white-space:nowrap}
.tr-cr-list li.got{background:rgba(25,211,197,.1)}
.tr-cr-list li.got i{background:var(--teal); color:#121522}
.tr-cr-ladder{display:grid; grid-template-columns:repeat(6,1fr); gap:.25em}
.tr-cr-ladder span{display:flex; flex-direction:column; align-items:center; padding:.3em .1em; border-radius:.45em; background:rgba(255,255,255,.04); border-bottom:.18em solid var(--tc)}
.tr-cr-ladder b{font-size:.62em; font-weight:700; color:#dfe4f2}
.tr-cr-ladder small{font-size:.56em; color:#8f98b3; min-height:1.2em}
.tr-cr-ladder span.on{background:color-mix(in srgb,var(--tc) 22%,transparent)}
.tr-hub-small.three{grid-template-columns:1fr 1fr 1fr}
.tr-pill-driver.tap{cursor:pointer}
.tr-pill-driver.tap:hover{border-color:rgba(255,107,26,.7)}
.tr-pill-xp{display:block; height:.22em; margin-top:.25em; border-radius:.2em; background:rgba(255,255,255,.12); overflow:hidden}
.tr-pill-xp > i{display:block; height:100%; background:var(--orange)}
.tr-topbar{position:absolute; top:calc(1em + var(--sat)); right:calc(1.4em + var(--sar)); z-index:5; display:flex; align-items:center; gap:.6em; font-size:1.25em; pointer-events:none}
.tr-menu:not(.on) .tr-topbar{display:none}
.tr-pill{display:flex; align-items:center; gap:.55em; padding:.36em 1em .36em .42em; border-radius:2em; background:rgba(22,27,46,.94); border:.06em solid rgba(255,255,255,.14); box-shadow:0 .3em .9em rgba(0,0,0,.25); font-family:var(--ui); pointer-events:auto; white-space:nowrap}
.tr-pill b{display:block; font-family:var(--ui); font-weight:700; font-size:1.05em; color:#fff; line-height:1.05; max-width:9em; overflow:hidden; text-overflow:ellipsis}
.tr-pill small{display:block; font-size:.52em; font-weight:600; letter-spacing:.16em; text-transform:uppercase; color:#9aa2b6; line-height:1.35}
.tr-pill-av{display:grid; place-items:center; flex:none; width:1.8em; height:1.8em; border-radius:50%; background:var(--orange); color:#111522; font-weight:800; font-size:.95em}
.tr-pill-stats{gap:1.1em; padding-left:1em}
.tr-pill-stats > span{display:flex; align-items:center; gap:.4em}
.tr-pill-stats .tr-medal{font-size:.62em}
.tr-wallet{position:relative; display:flex; align-items:center; gap:.55em; padding:.36em 1em .36em .5em; border-radius:2em; background:rgba(36,18,56,.96); border:.06em solid rgba(192,77,255,.6); box-shadow:0 .3em .9em rgba(0,0,0,.25), 0 0 1em rgba(192,77,255,.28); font-family:var(--ui); pointer-events:auto; cursor:default}
.tr-wallet .tr-drop{width:1.55em; height:1.55em}
.tr-wallet b{font-family:var(--ui); font-weight:800; font-size:1.15em; color:#fff; letter-spacing:.01em; line-height:1.05}
.tr-wallet small{display:block; font-size:.5em; font-weight:600; letter-spacing:.16em; text-transform:uppercase; color:#e3b6ff; line-height:1.3}
.tr-wallet span{display:flex; flex-direction:column; align-items:flex-start}
.tr-wallet.bump{animation:tr-wallet-bump .6s cubic-bezier(.2,1.4,.3,1)}
@keyframes tr-wallet-bump{0%{transform:scale(1)}30%{transform:scale(1.18)}100%{transform:scale(1)}}
.tr-wallet em{position:absolute; right:.6em; top:100%; margin-top:.2em; font-style:normal; font-family:var(--display); font-weight:900; font-size:.8em; pointer-events:none; animation:tr-wallet-delta 1.6s ease-out both}
.tr-wallet em.up{color:var(--green)} .tr-wallet em.down{color:#ffb0c6}
@keyframes tr-wallet-delta{0%{opacity:0; transform:translateY(-.4em)}15%{opacity:1; transform:none}75%{opacity:1}100%{opacity:0; transform:translateY(.5em)}}
.tr-rw-drops .tr-rw-dropic{width:1.9em; height:1.9em}
.tr-rw-drops b{color:#f0c6ff}
.tr-garage .tr-side, .tr-matches .tr-side{gap:.5em; top:calc(1.1em + var(--sat))}
.tr-garage .tr-rows .tr-row{background:rgba(22,29,62,.82)}
.tr-garage .tr-rows .tr-row.tr-focus{background:rgba(72,62,30,.92)}
.tr-gg-card{padding:.55em .8em}
.tr-gg-card .tr-stats b small{margin-left:.35em; font-size:.75em}
.tr-gg-card .tr-stats b.up small{color:#8dffb0} .tr-gg-card .tr-stats b.down small{color:#ffb0c6}
.tr-gg-rows{display:flex; flex-direction:column; gap:.3em}
.tr-gg-row{position:relative}
.tr-gg-row .tr-row{padding-right:7.6em}
.tr-gg-tag{position:absolute; right:.7em; top:50%; transform:translateY(-50%); display:inline-flex; align-items:center; gap:.25em; padding:.18em .5em .12em; border-radius:.45em; background:rgba(255,255,255,.1); color:var(--muted); font-family:var(--display); font-weight:900; font-style:italic; font-size:.72em; letter-spacing:.06em; text-transform:uppercase; pointer-events:none}
.tr-gg-tag.on{background:var(--teal); color:var(--ink)}
button.tr-gg-tag{pointer-events:auto; cursor:pointer; border:0; margin:0; font-size:.8em; padding:.32em .65em .26em; -webkit-tap-highlight-color:transparent; transition:transform .1s, filter .1s}
button.tr-gg-tag:hover{filter:brightness(1.2); transform:translateY(-50%) scale(1.06)}
button.tr-gg-tag:active{transform:translateY(-50%) scale(.96)}
.tr-gg-tag.fit{background:var(--yellow); color:var(--ink)}
.tr-gg-tag.buy{background:#3a1458; color:#fff; box-shadow:0 0 0 .14em #c04dff, 0 0 .7em rgba(192,77,255,.55)}
.tr-gg-tag.buy.ask{background:var(--green); color:var(--ink); box-shadow:0 0 0 .14em #fff, 0 0 .9em rgba(110,224,106,.8); animation:tr-pulse 1s ease-in-out infinite}
.tr-gg-tag.buy.busy{opacity:.6; pointer-events:none}
.tr-gg-tag.off{opacity:.55}
.tr-mh-detail{padding:.45em .65em; max-height:14em; overflow:auto}
.tr-matches td small{display:block; font-size:.72em; font-weight:600; color:var(--muted)}
.tr-matches td:first-child small{display:inline}
.tr-pf-link{width:100%; margin-top:.5em; font-size:.8em}

/* ------------------------------------------------------------------ multiplayer: session chat + spectator bar */
.tr-chat{position:absolute; display:flex; flex-direction:column; gap:.4em; width:25em; pointer-events:none; z-index:1}
.tr-chat.off{display:none}
.tr-chat.lobby{right:calc(2.4em + var(--sar)); bottom:calc(3.6em + var(--sab)); padding:.7em; background:var(--panel); border:.14em solid var(--ink); border-radius:.9em; box-shadow:0 .25em 0 var(--ink)}
.tr-chat.race{left:calc(1.4em + var(--sal)); bottom:calc(16.8em + var(--sab)); width:24em}
.tr-chat-log{display:flex; flex-direction:column; justify-content:flex-end; gap:.2em; font-size:.92em; line-height:1.3; overflow:hidden}
.tr-chat.lobby .tr-chat-log{height:10.6em}
.tr-chat-l{overflow-wrap:anywhere; text-shadow:0 .08em .2em rgba(0,0,0,.9)}
.tr-chat-l b{color:var(--teal); margin-right:.4em; font-weight:800}
.tr-chat-l b::after{content:":"}
.tr-chat-l.self b{color:var(--yellow)}
.tr-chat-l.sys{color:var(--muted); font-style:italic; font-size:.92em}
.tr-chat.race .tr-chat-l{align-self:flex-start; padding:.16em .55em; background:rgba(11,15,34,.62); border-radius:.45em; animation:tr-chat-fade 10s linear both}
.tr-chat.race.open .tr-chat-l{animation:none; opacity:1}
.tr-chat.race.open .tr-chat-log{max-height:14em}
@keyframes tr-chat-fade{0%{opacity:0; transform:translateX(-.6em)}3%{opacity:1; transform:none}85%{opacity:1}100%{opacity:0}}
.tr-chat-bar{display:flex; gap:.4em; pointer-events:auto}
.tr-chat.race:not(.open) .tr-chat-bar{display:none}
.tr-chat-in{flex:1; min-width:0; font:inherit; font-size:.95em; color:var(--cream); background:rgba(0,0,0,.45); border:.14em solid var(--line); border-radius:.5em; padding:.38em .6em; outline:none; user-select:text; -webkit-user-select:text}
.tr-chat-in:focus{border-color:var(--yellow); background:rgba(0,0,0,.65); box-shadow:0 0 0 .16em rgba(255,208,46,.35)}
.tr-chat-in::placeholder{color:rgba(255,255,255,.4)}
.tr-chat-send{flex:none; font:inherit; font-family:var(--display); font-weight:900; font-style:italic; text-transform:uppercase; font-size:.8em; letter-spacing:.04em; color:var(--ink); background:var(--yellow); border:.16em solid var(--ink); border-radius:.55em; padding:0 .9em; cursor:pointer; box-shadow:0 .14em 0 var(--ink)}
.tr-chat-open{align-self:flex-start; display:flex; align-items:center; gap:.45em; pointer-events:auto; cursor:pointer; font:inherit; font-size:.9em; color:var(--cream); background:rgba(11,15,34,.62); border:.14em solid var(--ink); border-radius:.6em; padding:.25em .5em}
.tr-chat-open .tr-key{font-size:.85em; height:1.55em; min-width:1.55em}
.tr-spec{position:absolute; left:50%; bottom:calc(1.4em + var(--sab)); transform:translateX(-50%); display:flex; align-items:center; gap:.6em; pointer-events:auto}
.tr-chat-l.react span{font-family:var(--display); font-weight:900; font-style:italic; letter-spacing:.02em}
/* reactions: a button bottom left (above the chat), the six calls in a row next to it */
.tr-react{position:absolute; left:calc(1em + var(--sal)); bottom:calc(12.5em + var(--sab)); display:flex; align-items:center; gap:.45em; pointer-events:auto; z-index:2}
.tr-react-btn{width:2.5em; height:2.5em; display:grid; place-items:center; padding:0; cursor:pointer; color:var(--cream); background:rgba(11,15,34,.7); border:.14em solid var(--line); border-radius:.7em}
.tr-react-btn svg{width:1.4em; height:1.4em}
.tr-react.open .tr-react-btn, .tr-react-btn:hover{border-color:var(--yellow); color:var(--yellow)}
.tr-react-row{display:flex; flex-wrap:wrap; gap:.35em; animation:tr-react-in .16s ease-out both}
@keyframes tr-react-in{0%{opacity:0; transform:translateX(-.5em)}100%{opacity:1; transform:none}}
.tr-react-row button{display:flex; align-items:center; gap:.35em; cursor:pointer; font:inherit; font-family:var(--display); font-weight:900; font-style:italic; font-size:.92em; color:var(--rc); background:rgba(11,15,34,.85); border:.14em solid var(--rc); border-radius:.6em; padding:.3em .65em}
.tr-react-row button:hover{background:var(--rc); color:var(--ink)}
.tr-react-row .tr-key{font-size:.75em; height:1.5em; min-width:1.5em; font-style:normal}
html.tr-touch .tr-react{left:auto; right:calc(1em + var(--sar)); top:calc(.6em + var(--sat) + var(--tb) + .6em); bottom:auto; flex-direction:row-reverse; align-items:flex-start}
html.tr-touch .tr-react-btn{width:var(--tb); height:var(--tb); min-width:44px; min-height:44px}
html.tr-touch .tr-react-row{flex-direction:column; align-items:flex-end}
html.tr-touch .tr-react-row button{min-height:40px}
.tr-spec-mid{display:flex; flex-direction:column; align-items:center; gap:.1em; min-width:13em; padding:.35em 1.1em .4em; background:rgba(11,15,34,.78); border:.14em solid var(--ink); border-radius:.7em; transform:skewX(-8deg)}
.tr-spec-mid small{font-family:var(--display); font-weight:900; font-style:italic; text-transform:uppercase; letter-spacing:.18em; font-size:.72em; color:var(--pink)}
.tr-spec-mid b{font-family:var(--display); font-weight:900; font-style:italic; font-size:1.35em; color:var(--cream); max-width:12em; overflow:hidden; text-overflow:ellipsis; white-space:nowrap}
.tr-spec-mid em{font-style:normal; font-size:.72em; font-weight:700; color:var(--muted); letter-spacing:.04em}
.tr-spec-arrow{display:grid; place-items:center; width:2.6em; height:2.6em; font-size:1em; color:#111522; background:var(--orange); border:none; border-radius:50%; box-shadow:0 .3em .9em rgba(0,0,0,.35); cursor:pointer; transition:transform .12s ease}
.tr-spec-arrow:active{transform:scale(.94)}

/* ================================================================== progression: locks, paints, powers, medals, modes */
.tr-lock{width:.8em; height:.88em; flex:none; vertical-align:-.08em}
.tr-medal{display:inline-grid; place-items:center; flex:none; width:1.5em; height:1.5em; border-radius:50%; border:.13em solid var(--ink); font-style:normal; font-size:.9em; line-height:1; color:rgba(11,15,34,.75); box-shadow:inset 0 -.14em 0 rgba(0,0,0,.22), inset 0 .12em 0 rgba(255,255,255,.5), 0 .1em 0 var(--ink); text-shadow:0 .05em 0 rgba(255,255,255,.5)}
.tr-medal.gold{background:radial-gradient(circle at 35% 30%,#fff3b0,#ffc61a 55%,#e09a00)}
.tr-medal.silver{background:radial-gradient(circle at 35% 30%,#ffffff,#cfd6e6 55%,#8f9bb8)}
.tr-medal.bronze{background:radial-gradient(circle at 35% 30%,#ffd9b0,#e08a45 55%,#a85a22)}
.tr-medal.none{background:rgba(255,255,255,.07); border-style:dashed; border-color:rgba(255,255,255,.28); box-shadow:none}
/* car select: locked tiles, lock hint, signature power, paint row */
.tr-cartile.locked .tr-carsvg, .tr-cartile.locked .tr-carimg{filter:grayscale(1) brightness(.5); opacity:.75}
.tr-cartile.locked span{opacity:.6}
.tr-mastery{position:absolute; right:.3em; top:.25em; display:grid; place-items:center; width:1.45em; height:1.45em; border-radius:.35em; background:#1c2340; border:.08em solid var(--orange); color:#ffb27a; font-style:normal; font-weight:800; font-size:.72em; font-family:var(--ui)}
.tr-mastery.max{background:var(--orange); color:#121522}
.tr-cd-mastery{display:flex; flex-direction:column; gap:.2em; margin-left:auto; margin-right:.6em; width:6.5em}
.tr-cd-mastery small{font-family:var(--ui); font-size:.62em; font-weight:700; letter-spacing:.12em; text-transform:uppercase; color:#ffb27a; white-space:nowrap}
.tr-cd-mastery .tr-cr-bar{height:.32em}
.tr-tilelock{position:absolute; right:.3em; top:.25em; display:grid; place-items:center; width:1.5em; height:1.5em; border-radius:50%; background:var(--ink); color:var(--yellow); font-size:.8em; box-shadow:0 0 0 .1em rgba(255,255,255,.25)}
.tr-cartile.sel .tr-tilelock{background:var(--ink)}
.tr-cd-lock{display:flex; align-items:center; gap:.5em; min-height:1.25em; font-size:.95em; font-weight:700; color:var(--cream); animation:tr-nudge .4s ease-out}
.tr-cd-lock .tr-lock{color:var(--yellow); font-size:1.15em}
.tr-cd-lock b{font-family:var(--display); font-weight:900; font-style:italic; text-transform:uppercase; letter-spacing:.06em; color:var(--yellow)}
.tr-cardetail.locked .tr-stats{opacity:.6}
@keyframes tr-nudge{0%{transform:translateX(0)} 20%{transform:translateX(-.35em)} 45%{transform:translateX(.3em)} 70%{transform:translateX(-.15em)} 100%{transform:translateX(0)}}
.tr-btn.tr-locked{filter:grayscale(.9) brightness(.75)}
.tr-cd-power{display:flex; align-items:center; gap:.7em; padding:.45em .6em; border-radius:.7em; background:linear-gradient(90deg,rgba(255,61,119,.2),rgba(255,61,119,.04)); border:.12em solid rgba(255,61,119,.45)}
.tr-cd-pwic{flex:none; display:grid; place-items:center; width:2.1em; height:2.1em; border-radius:.6em; background:var(--pink); border:.14em solid var(--ink); box-shadow:.1em .12em 0 var(--ink); font-size:1.15em; line-height:1}
.tr-cd-pwt{min-width:0; display:grid; grid-template-columns:auto 1fr; align-items:baseline; column-gap:.6em}
.tr-cd-pwt small{grid-column:1 / -1; font-family:var(--display); font-weight:900; font-style:italic; text-transform:uppercase; font-size:.62em; letter-spacing:.12em; color:#ff9dbb}
.tr-cd-pwt small .tr-key{font-size:.95em; padding:.05em .4em; vertical-align:.05em}
.tr-cd-pwt b{font-family:var(--display); font-weight:900; font-style:italic; text-transform:uppercase; font-size:1.02em; letter-spacing:.03em; white-space:nowrap}
.tr-cd-pwt em{font-style:normal; font-size:.84em; color:var(--muted); font-weight:600; line-height:1.2; overflow:hidden; display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical}
.tr-paints{display:flex; align-items:center; gap:.7em; padding:.3em .6em .3em .7em; margin:0 -.3em; border-radius:.7em; border:.14em solid transparent; background:rgba(255,255,255,.05); cursor:pointer; pointer-events:auto}
.tr-paints.tr-focus{background:rgba(255,208,46,.16); border-color:var(--yellow); box-shadow:0 0 1em rgba(255,208,46,.22)}
.tr-paints label{font-family:var(--display); font-weight:900; font-style:italic; text-transform:uppercase; font-size:.78em; letter-spacing:.08em; color:var(--muted)}
.tr-paints.tr-focus label{color:var(--yellow)}
.tr-pswatches{display:flex; gap:.45em; flex:none}
.tr-paint{position:relative; display:grid; place-items:center; width:1.9em; height:1.9em; border-radius:50%; border:.15em solid var(--ink); background:linear-gradient(135deg,var(--c) 0 58%,var(--a) 58% 100%); box-shadow:0 .14em 0 var(--ink); cursor:pointer; color:#fff; transition:transform .1s}
.tr-paint.sel{transform:scale(1.12); box-shadow:0 0 0 .14em var(--cream), 0 .14em 0 .14em var(--ink)}
.tr-paints.tr-focus .tr-paint.cur{box-shadow:0 0 0 .16em var(--yellow), 0 .14em 0 .16em var(--ink)}
.tr-paint.locked{filter:saturate(.35) brightness(.55)}
.tr-paint.locked .tr-lock{font-size:.85em; filter:drop-shadow(0 .05em .1em #000)}
.tr-pname{min-width:0; flex:1; display:flex; flex-direction:column; line-height:1.15; text-align:right}
.tr-pname b{font-family:var(--display); font-weight:900; font-style:italic; text-transform:uppercase; font-size:.82em; letter-spacing:.04em; white-space:nowrap; overflow:hidden; text-overflow:ellipsis}
.tr-pname em{font-style:normal; font-size:.76em; font-weight:700; color:var(--yellow); white-space:nowrap; overflow:hidden; text-overflow:ellipsis}
.tr-pname.locked{animation:tr-nudge .4s ease-out}
.tr-pname.locked b{color:var(--muted)}
/* track select: medal on the tile, feature chips, medal targets */
.tr-td-feat{display:flex; flex-wrap:wrap; gap:.35em}
.tr-fchip{font-family:var(--display); font-weight:900; font-style:italic; text-transform:uppercase; font-size:.66em; letter-spacing:.08em; padding:.28em .65em .22em; border-radius:2em; background:rgba(25,211,197,.16); border:.12em solid rgba(25,211,197,.55); color:#9ff3ec; white-space:nowrap}
.tr-td-targets{display:flex; align-items:center; gap:.9em; flex-wrap:wrap; padding-top:.35em; border-top:.1em solid var(--line)}
.tr-td-targets small{font-family:var(--display); font-weight:900; font-style:italic; text-transform:uppercase; font-size:.68em; letter-spacing:.1em; color:var(--muted)}
.tr-target{display:inline-flex; align-items:center; gap:.35em; font-family:var(--display); font-weight:900; font-style:italic; font-size:.95em; font-variant-numeric:tabular-nums; opacity:.62}
.tr-target .tr-medal{font-size:.62em}
.tr-target.got{opacity:1; color:var(--yellow)}
.tr-target.got::after{content:"✓"; font-style:normal; font-size:.8em; color:var(--green); margin-left:-.1em}
.tr-td-note{font-size:.84em; font-weight:700; color:#ffb1c8; font-style:italic}
/* options: two columns that fill top to bottom */
.tr-options .tr-mid{width:64em}
.tr-options .tr-rows{display:grid; grid-auto-flow:column; grid-template-columns:1fr 1fr; gap:.4em .9em}
.tr-options .tr-row{min-height:2.75em}
.tr-options .tr-slider{width:9.5em}
.tr-options .tr-input{width:10em}
.tr-options .tr-row.tr-unlockall .tr-row-l{color:#ff9dbb}
.tr-note.warn{color:var(--yellow)}
/* controls: the pickup list grew to 14. The panel takes the stage's width; when the lists are taller than the
   stage the cards scroll inside (auto margins centre the column only while it fits, so the title and the
   buttons are never pushed off the top or bottom) */
.tr-controls .tr-mid{width:94em; justify-content:flex-start}
.tr-controls .tr-head{margin-top:auto}
.tr-controls .tr-foot-row{margin-bottom:auto}
.tr-controls .tr-cols{flex:0 1 auto; min-height:0; grid-template-columns:minmax(0,.78fr) minmax(0,1.3fr); grid-template-rows:minmax(0,1fr)}
.tr-controls .tr-cols .tr-card{min-height:0; overflow:auto; overscroll-behavior:contain; touch-action:pan-x pan-y; -webkit-overflow-scrolling:touch; scrollbar-width:thin; scrollbar-color:rgba(255,255,255,.25) transparent}
.tr-controls .tr-items.many{grid-template-columns:repeat(auto-fill,minmax(15.5em,1fr))}
.tr-controls .tr-note{flex:none}
/* the key column gives way first (the key caps wrap) so the descriptions keep a readable width */
.tr-controls .tr-keys{grid-template-columns:minmax(0,auto) minmax(11em,1fr)}
.tr-cols h3 span{float:right; font-size:.72em; letter-spacing:.06em; color:var(--muted); text-transform:none; font-family:var(--body); font-weight:700; font-style:italic; padding-top:.25em}
.tr-items.many{display:grid; grid-template-columns:1fr 1fr; gap:.45em .9em}
.tr-items.many .tr-item-ic{width:2em; height:2em; font-size:1.05em}
.tr-items.many .tr-item small{font-size:.78em; line-height:1.2}
.tr-controls .tr-keys{font-size:.92em; gap:.45em .9em}
/* car select, desktop and tablet: a landscape stage is always ~52.6em tall (the root font follows its short side),
   so the column has to fit that whatever the screen. It runs down to just above the key hints, and with the
   championship's Difficulty / Opponents row the stats go two by two (as on phones) so Start stays clear of the hints */
@container stage (min-height:521px){
  .tr-carsel .tr-side{gap:.55em; bottom:calc(2.9em + var(--sab))}
  html.tr-touch .tr-carsel .tr-side{bottom:calc(1.2em + var(--sab))}
  .tr-carsel .tr-side:has(.tr-pair:not(.tr-empty)) .tr-stats{grid-template-columns:auto 1fr auto auto 1fr auto}
}
/* results: rewards column, stunt score, eliminated rows */
.tr-res-side{flex:0 0 22em; min-width:0; max-height:100%; display:flex; flex-direction:column; gap:.8em}
.tr-res-side .tr-res-champ{flex:0 1 auto}
.tr-res-rew{flex:none; display:flex; flex-direction:column; gap:.6em}
.tr-rw-score{display:flex; flex-direction:column; align-items:center; padding:.2em 0 .1em; text-align:center}
.tr-rw-score small{font-family:var(--display); font-weight:900; font-style:italic; text-transform:uppercase; font-size:.72em; letter-spacing:.14em; color:var(--muted)}
.tr-rw-score b{font-family:var(--display); font-weight:900; font-style:italic; font-size:3em; line-height:1.05; color:var(--cream); -webkit-text-stroke:.07em var(--ink); paint-order:stroke fill; font-variant-numeric:tabular-nums; animation:tr-pop2 .5s cubic-bezier(.2,1.6,.4,1) both}
.tr-rw-score.best b{color:var(--yellow)}
.tr-rw-score span{font-size:.85em; font-weight:700; color:var(--muted)}
.tr-rw-medal{display:flex; align-items:center; gap:.7em; padding:.45em .7em; border-radius:.7em; background:rgba(255,255,255,.06)}
.tr-rw-medal .tr-medal{font-size:1.5em; animation:tr-pop2 .5s cubic-bezier(.2,1.6,.4,1) .15s both}
.tr-rw-medal b, .tr-rw b{display:block; font-family:var(--display); font-weight:900; font-style:italic; text-transform:uppercase; font-size:.95em; letter-spacing:.03em}
.tr-rw-medal small, .tr-rw small{display:block; font-size:.8em; color:var(--muted); font-weight:600; line-height:1.2}
.tr-rw-list{display:flex; flex-direction:column; gap:.4em}
.tr-rw{display:flex; align-items:center; gap:.7em; padding:.45em .7em; border-radius:.7em; background:linear-gradient(90deg,rgba(255,208,46,.22),rgba(255,208,46,.05)); border:.12em solid rgba(255,208,46,.5); animation:tr-rowin .4s ease-out both}
.tr-rw.car{background:linear-gradient(90deg,rgba(25,211,197,.24),rgba(25,211,197,.05)); border-color:rgba(25,211,197,.55)}
.tr-rw.paint{background:linear-gradient(90deg,rgba(255,61,119,.22),rgba(255,61,119,.05)); border-color:rgba(255,61,119,.5)}
.tr-rw > span:last-child{min-width:0}
.tr-rw-ic{flex:none; display:grid; place-items:center; width:2.5em; height:2.1em}
.tr-rw-ic .tr-medal{font-size:1.25em}
.tr-rw-ic .tr-carsvg{width:2.5em; height:auto; filter:drop-shadow(0 .1em 0 rgba(0,0,0,.5))}
.tr-rw-ic.paint i{width:1.7em; height:1.7em; border-radius:50%; border:.15em solid var(--ink); box-shadow:0 0 0 .1em rgba(255,255,255,.5)}
.tr-badge.pf{background:#f2f4ff; color:var(--ink); animation:none; transform:none}
/* the race podium: car, name, time on each step */
.tr-podium.race{height:9.6em; padding-top:0}
.tr-podium.race .tr-pod{width:12em}
.tr-podium.race .tr-pod div{font-size:1.8em}
.tr-podium.race .tr-pod.p1 div{height:2.2em} .tr-podium.race .tr-pod.p2 div{height:1.6em} .tr-podium.race .tr-pod.p3 div{height:1.15em}
.tr-pod-car{display:block; margin-bottom:-.1em}
.tr-pod-car .tr-carimg{width:7.2em; height:4.1em; margin:0}
.tr-pod-car .tr-carsvg{width:5.4em; height:auto}
.tr-podium.race .tr-pod small{color:var(--muted); font-variant-numeric:tabular-nums}
.tr-podium.race .tr-pod.p1 small{color:var(--yellow)}
/* the race in numbers */
.tr-res-stats{display:grid; grid-template-columns:repeat(6, minmax(0,1fr)); gap:.35em; margin-top:.6em; padding-top:.55em; border-top:1px solid var(--line)}
.tr-res-stats > div{display:flex; flex-direction:column; align-items:center; gap:.05em; padding:.3em .2em; border-radius:.5em; background:rgba(255,255,255,.05); animation:tr-rowin .4s ease-out both}
.tr-res-stats b{font-family:var(--ui); font-weight:800; font-size:1.2em; color:#fff; font-variant-numeric:tabular-nums; white-space:nowrap}
.tr-res-stats small{font-size:.72em; font-weight:700; letter-spacing:.06em; text-transform:uppercase; color:var(--muted); white-space:nowrap}
/* the career sequence: XP, level-up, challenges, streak, drops, rank */
.tr-rw-xp, .tr-rw-rank, .tr-res-rew > .tr-rw-drops{animation:tr-rowin .4s ease-out both}
.tr-rw-xp{display:flex; align-items:center; gap:.7em; padding:.45em .7em; border-radius:.7em; background:rgba(255,255,255,.06)}
.tr-rw-lv{flex:none; width:2.1em; height:2.1em; display:grid; place-items:center; border-radius:.5em; background:var(--orange); color:#fff; font-family:var(--ui); font-weight:800; font-size:1em}
.tr-rw-xpt{flex:1; min-width:0; display:flex; flex-direction:column; gap:.2em}
.tr-rw-xpt b{font-family:var(--ui); font-weight:800; font-size:.95em; color:#fff}
.tr-rw-xpt small{font-size:.78em; color:var(--muted); font-weight:600}
.tr-xpbar{display:block; height:.45em; border-radius:.3em; background:rgba(255,255,255,.12); overflow:hidden}
.tr-xpbar i{display:block; height:100%; background:linear-gradient(90deg,#ff9a3c,var(--orange)); transform-origin:left; transform:scaleX(var(--b,0)); animation:tr-xpfill 1s cubic-bezier(.3,.8,.3,1) both}
@keyframes tr-xpfill{from{transform:scaleX(var(--a,0))} to{transform:scaleX(var(--b,0))}}
.tr-rw-up{background:linear-gradient(90deg,rgba(255,107,26,.3),rgba(255,107,26,.06)); border-color:rgba(255,107,26,.6)}
.tr-rw-up b{color:#ffb27a}
.tr-rw-lvbig{display:grid; place-items:center; width:1.9em; height:1.9em; border-radius:50%; background:var(--orange); color:#fff; font-family:var(--ui); font-weight:800}
.tr-rw-ch{background:linear-gradient(90deg,rgba(110,224,106,.22),rgba(110,224,106,.05)); border-color:rgba(110,224,106,.5)}
.tr-rw-ch .tr-rw-lvbig{background:var(--green); color:var(--ink)}
.tr-rw-tick{width:1.9em; height:1.9em; border-radius:50%; background:var(--green); position:relative}
.tr-rw-tick::after{content:""; position:absolute; left:.62em; top:.36em; width:.45em; height:.85em; border:solid var(--ink); border-width:0 .2em .2em 0; transform:rotate(40deg)}
.tr-rw-rank{--rc:#9fa8c8}
.tr-rw-rkic{flex:none; width:1.9em; height:1.9em; display:grid; place-items:center; border-radius:.45em; background:var(--rc); color:var(--ink); font-family:var(--ui); font-weight:800; transform:rotate(45deg) scale(.85)}
.tr-rw-rkic{font-size:1em}
.tr-rw-rank.upd small{color:var(--green)} .tr-rw-rank.down small{color:#ff8a8a}
.tr-table tr.out td{opacity:.55}
.tr-table tr.out.me td{opacity:1}
.tr-table td.st{font-family:var(--display); font-weight:900; font-style:italic; text-transform:uppercase; letter-spacing:.06em; font-size:.86em}
.tr-table tr.out td.st{color:var(--pink); opacity:1}
.tr-table tr.out.me td.st{color:#b3123f}

/* ================================================================== touch controls (shown while racing on html.tr-touch) */
.tr-tc{pointer-events:none; font-family:var(--display); font-weight:900; font-style:italic}
.tr-tc-top{position:absolute; right:calc(1em + var(--sar)); top:calc(.6em + var(--sat)); display:flex; gap:.5em}
.tr-tc-sm{display:grid; place-items:center; width:var(--tb); height:var(--tb); border-radius:.75em; background:rgba(11,15,34,.72); border:.14em solid var(--ink); color:var(--cream); pointer-events:auto; cursor:pointer; touch-action:none}
.tr-tc-sm svg{width:52%; height:52%; display:block; pointer-events:none}
.tr-tc-sm:active{background:var(--yellow); color:var(--ink)}
.tr-tc-btn{position:absolute; display:flex; flex-direction:column; align-items:center; justify-content:center; gap:.3em; pointer-events:auto; touch-action:none; cursor:pointer; color:var(--cream);
  background:linear-gradient(180deg,rgba(40,48,92,.5),rgba(11,15,34,.58)); border:.13em solid rgba(255,246,224,.5); border-radius:2em;
  box-shadow:inset 0 .12em 0 rgba(255,255,255,.22), 0 .3em .7em rgba(0,0,0,.35); transition:transform .07s ease-out,background .07s,box-shadow .07s,border-color .07s}
.tr-tc-btn > *{pointer-events:none}
.tr-tc-btn b{font-size:.92em; line-height:1; letter-spacing:.14em; text-transform:uppercase; text-shadow:0 .08em .12em rgba(0,0,0,.6)}
.tr-tc-btn small{font-family:var(--body); font-style:normal; font-weight:800; font-size:.6em; line-height:1; letter-spacing:.12em; text-transform:uppercase; opacity:.8}
.tr-tc-btn svg{width:2.9em; height:2.9em; display:block; overflow:visible; filter:drop-shadow(0 .1em .1em rgba(0,0,0,.45))}
.tr-tc-btn.on{transform:scale(.95); border-color:#fff; box-shadow:inset 0 .12em 0 rgba(255,255,255,.4), 0 0 1.3em var(--glow,rgba(255,246,224,.55))}
/* steering: a split rocker under the left thumb, LEFT and RIGHT. Nothing held = straight ahead.
   Pressing one lights it up and nudges its arrow the way the car is turning. */
.tr-tc-steer{bottom:calc(1em + var(--sab)); width:8.8em; height:8.8em; --glow:rgba(255,208,46,.8); overflow:hidden;
  background:linear-gradient(180deg,rgba(52,62,118,.62),rgba(11,15,34,.7)); border-color:rgba(255,246,224,.55)}
.tr-tc-steer::before{content:""; position:absolute; inset:.5em; border-radius:inherit; pointer-events:none;
  background:linear-gradient(180deg,rgba(255,255,255,.14),rgba(255,255,255,0) 55%); border:.1em solid rgba(255,246,224,.14)}
.tr-tc-l{left:calc(1em + var(--sal)); border-radius:3.2em 1.1em 1.1em 3.2em}
.tr-tc-r{left:calc(10.1em + var(--sal)); border-radius:1.1em 3.2em 3.2em 1.1em}
.tr-tc-steer svg{width:4.4em; height:4.4em; transition:translate .08s ease-out}
.tr-tc-steer.on{background:linear-gradient(180deg,rgba(255,232,128,.97),rgba(255,172,24,.97)); color:var(--ink)}
.tr-tc-steer.on::before{background:linear-gradient(180deg,rgba(255,255,255,.5),rgba(255,255,255,0) 60%); border-color:rgba(255,255,255,.5)}
.tr-tc-steer.on svg{filter:none}
.tr-tc-l.on svg{translate:-.35em 0}
.tr-tc-r.on svg{translate:.35em 0}
/* pedals: the gas is the biggest target and sits where the right thumb rests, the brake is one thumb-roll to its left.
   Both are hinged at the bottom like real pedals: pressing tips them away. */
.tr-tc-gas,.tr-tc-brake{justify-content:flex-end; padding-bottom:.9em; overflow:hidden; transform-origin:50% 100%; transform:perspective(26em) rotateX(7deg)}
.tr-tc-gas::before,.tr-tc-brake::before{content:""; position:absolute; inset:.55em .55em 3.6em; border-radius:1.3em 1.3em .5em .5em; pointer-events:none;
  background:repeating-linear-gradient(180deg,rgba(255,255,255,.2) 0 .28em,rgba(0,0,0,.14) .28em .9em)}
.tr-tc-gas{right:calc(1em + var(--sar)); bottom:calc(1em + var(--sab)); width:8.2em; height:11.6em; border-radius:1.8em 1.8em 1.4em 1.4em; --glow:rgba(92,240,120,.85);
  background:linear-gradient(180deg,rgba(104,224,124,.6),rgba(26,132,58,.66)); border-color:rgba(196,255,206,.75)}
.tr-tc-brake{right:calc(10em + var(--sar)); bottom:calc(1em + var(--sab)); width:7.6em; height:8em; border-radius:1.6em 1.6em 1.3em 1.3em; --glow:rgba(255,92,120,.85);
  background:linear-gradient(180deg,rgba(255,110,130,.58),rgba(170,24,60,.66)); border-color:rgba(255,200,208,.75)}
.tr-tc-gas.on,.tr-tc-brake.on{transform:perspective(26em) rotateX(24deg) scale(.97)}
.tr-tc-gas.on{background:linear-gradient(180deg,rgba(140,255,160,.92),rgba(40,180,80,.92))}
.tr-tc-brake.on{background:linear-gradient(180deg,rgba(255,150,165,.92),rgba(220,40,80,.92))}
.tr-tc-gas svg,.tr-tc-brake svg{position:absolute; top:1.5em; width:3em; height:3em}
.tr-tc-brake svg{top:1.1em; width:2.5em; height:2.5em}
/* drift: round, on the thumb arc above the pedals */
.tr-tc-drift{right:calc(10.7em + var(--sar)); bottom:calc(10.1em + var(--sab)); width:6.2em; height:6.2em; border-radius:50%; gap:.1em; --glow:rgba(255,160,40,.9); border-color:rgba(255,196,90,.85);
  background:radial-gradient(circle at 50% 35%,rgba(255,170,50,.42),rgba(11,15,34,.6) 72%)}
.tr-tc-drift svg{width:2.7em; height:2.7em}
.tr-tc-drift b{font-size:.68em}
.tr-tc-drift.on{background:radial-gradient(circle at 50% 35%,rgba(255,214,120,.98),rgba(255,140,20,.95) 75%); color:var(--ink)}
.tr-tc-item{right:calc(2em + var(--sar)); bottom:calc(13.6em + var(--sab)); width:6.4em; height:6.4em; border-radius:50%; gap:0; background:radial-gradient(circle at 50% 32%,rgba(52,62,112,.95),rgba(11,15,34,.92) 78%); border-color:var(--ic,#ffd23f); border-width:.22em; color:#fff; --glow:var(--ic,#ffd23f)}
.tr-tc-item i{font-style:normal; font-size:2.5em; line-height:1}
.tr-tc-item i svg{display:block; width:1.5em; height:1.5em; filter:drop-shadow(0 .06em .1em rgba(0,0,0,.5))}
.tr-tc-item small{font-size:.58em; color:rgba(255,246,224,.85); margin-top:-.1em}
.tr-tc-item.empty{background:rgba(11,15,34,.3); border-color:rgba(255,246,224,.28); color:rgba(255,246,224,.5); box-shadow:none}
.tr-tc-item.empty i{display:none}
.tr-tc-item.empty small{font-size:.8em}
/* analog steering: the pad is the whole bottom-left corner, the rail shows where straight ahead is */
.tr-tc-power{display:none; right:calc(11em + var(--sar)); bottom:calc(17em + var(--sab)); width:5.6em; height:5.6em; border-radius:50%; gap:.02em; --glow:rgba(255,61,119,.95);
  background:rgba(11,15,34,.34); border-color:rgba(255,246,224,.28); color:rgba(255,246,224,.5); box-shadow:none}
.tr-tc.has-power .tr-tc-power{display:flex}
.tr-tc-power i{font-style:normal; font-size:1.9em; line-height:1.15; filter:grayscale(.9); opacity:.6}
.tr-tc-power i svg{display:block; width:1.25em; height:1.25em}
.tr-tc-power.ready{background:radial-gradient(circle at 50% 35%,rgba(255,140,175,.98),rgba(255,61,119,.95) 75%); border-color:var(--ink); color:#fff; animation:tr-glow .7s ease-in-out infinite}
.tr-tc-power.ready i{filter:none; opacity:1}
.tr-tc.auto .tr-tc-power{right:calc(10.7em + var(--sar)); bottom:calc(9.6em + var(--sab))}
/* Drift doubles as the trick button in the air */
.tr-tc-tl{display:none}
.tr-tc-drift.air .tr-tc-dl{display:none}
.tr-tc-drift.air .tr-tc-tl{display:block}
.tr-tc-drift.air{--glow:rgba(25,211,197,.95); border-color:var(--teal); background:radial-gradient(circle at 50% 35%,rgba(25,211,197,.6),rgba(11,15,34,.6) 75%)}
.tr-tc-drift.air.on{background:radial-gradient(circle at 50% 35%,rgba(170,255,245,.98),rgba(25,211,197,.95) 75%)}
.tr-tc-item em{display:none; position:absolute; right:-.3em; top:-.2em; font-style:italic; font-size:.8em; line-height:1.1; padding:.14em .4em .06em; border-radius:.45em; background:var(--pink); color:#fff; border:.15em solid var(--ink)}
.tr-tc-item.lvl2 em{display:block}
/* countdown: hold the gas for a rocket start (the pedal is there even under auto accelerate) */
.tr-tc-revhint{display:none; position:absolute; left:0; right:0; top:.55em; text-align:center; color:#fff; opacity:1 !important; font-size:.56em !important; letter-spacing:.06em !important}
.tr-tc.rev .tr-tc-revhint{display:block}
.tr-tc.rev .tr-tc-gas{border-color:#fff; box-shadow:inset 0 .12em 0 rgba(255,255,255,.4),0 0 1.2em rgba(92,240,120,.8)}
.tr-tc.rev .tr-tc-gas svg{top:2em}
/* auto accelerate: no gas pedal, the brake takes its place */
.tr-tc.auto .tr-tc-gas{display:none}
.tr-tc.auto .tr-tc-brake{right:calc(1em + var(--sar)); width:8.2em; height:9.6em}
.tr-tc.auto .tr-tc-drift{right:calc(10em + var(--sar)); bottom:calc(1.6em + var(--sab)); width:7em; height:7em}
.tr-tc.auto .tr-tc-item{bottom:calc(11.6em + var(--sab))}

/* ================================================================== touch-first devices */
html:not(.tr-touch) .tr-root .tr-if-touch{display:none !important}
html.tr-touch .tr-root .tr-if-keys{display:none !important}
html.tr-touch .tr-hints{display:none}
html.tr-touch .tr-side, html.tr-touch .tr-mid, html.tr-touch .tr-hub{bottom:calc(1.2em + var(--sab))}
html.tr-touch .tr-backbtn{display:grid; min-width:44px; min-height:44px}
html.tr-touch .tr-btn{min-height:44px}
html.tr-touch .tr-row, html.tr-touch .tr-lobby .tr-rows .tr-row{min-height:44px; padding-top:0; padding-bottom:0}
html.tr-touch .tr-arr{min-width:44px; min-height:44px; font-size:1em}
html.tr-touch .tr-slider{height:44px}
html.tr-touch .tr-input{min-height:34px}
html.tr-touch .tr-lb-link{min-height:44px}
html.tr-touch .tr-lb-link:nth-child(n+3){display:none}
html.tr-touch .tr-cartile{min-height:44px}
html.tr-touch .tr-pick-arr{min-width:44px; min-height:44px}
/* race chat: top centre under the item box (the bottom corners belong to the thumbs, the phone keyboard covers the bottom half) */
html.tr-touch .tr-chat.race{left:50%; bottom:auto; top:calc(6.4em + var(--sat)); width:24em; transform:translateX(-50%); align-items:center}
html.tr-touch .tr-chat.race .tr-chat-l{align-self:center}
html.tr-touch .tr-chat.race .tr-chat-bar{width:100%}
html.tr-touch .tr-chat.race:not(.open) .tr-chat-l:nth-last-child(n+4){display:none}
html.tr-touch .tr-spec{bottom:calc(4.8em + var(--sab))}
html.tr-touch .tr-chat-open{min-width:44px; min-height:44px; justify-content:center}
/* the closed-chat button joins the reset / camera / pause row (3 buttons of --tb, .5em gaps) */
html.tr-touch .tr-chat-open-tc{position:absolute; top:calc(.6em + var(--sat)); right:calc(1em + var(--sar) + 3 * var(--tb) + 1.5em); width:var(--tb); height:var(--tb); padding:0; border-radius:.75em; background:rgba(11,15,34,.72); font-size:1em}
html.tr-touch .tr-chat-open-tc span{font-size:1.3em; line-height:1}
html.tr-touch .tr-chat-open-tc:active{background:var(--yellow)}
html.tr-touch .tr-chat-in{min-height:40px}
html.tr-touch .tr-chat-send{min-height:40px}
html.tr-touch .tr-spec-arrow{width:max(44px,2.6em); height:max(44px,2.6em)}
/* HUD: the bottom corners belong to the thumbs */
html.tr-touch .tr-h-times{top:calc(var(--tb) + 1.2em + var(--sat))}
html.tr-touch .tr-h-item{pointer-events:auto; touch-action:none; cursor:pointer; min-height:44px}
html.tr-touch .tr-h-item > *,html.tr-touch .tr-h-power > *{pointer-events:none}
html.tr-touch .tr-h-power{pointer-events:auto; touch-action:none; cursor:pointer; min-height:44px}
html.tr-touch .tr-h-power.on.ready.on{filter:brightness(1.3)}
/* the stunt feed sits left of the centre: the right side belongs to the buttons */
html.tr-touch .tr-h-feed{left:auto; right:63.5%; align-items:flex-end}
html.tr-touch .tr-h-toasts{align-items:flex-end}
html.tr-touch .tr-h-combo,html.tr-touch .tr-h-toast{transform-origin:right center}
html.tr-touch .tr-h-darcs{display:none}
html.tr-touch .tr-h-pips{display:flex; visibility:hidden}
html.tr-touch .tr-h-pips.on{visibility:visible}
html.tr-touch .tr-h-draft{position:static; order:-2; transform:skewX(-10deg)}
html.tr-touch .tr-h-item.has{border-color:var(--yellow)}
html.tr-touch .tr-h-item.on{background:var(--yellow); color:var(--ink)}
html.tr-touch .tr-h-itemt small{display:none}
html.tr-touch .tr-h-map{bottom:auto; top:calc(11.6em + var(--sat)); width:11em; height:11em}
html.tr-touch .tr-h-speed{left:50%; right:auto; bottom:calc(.9em + var(--sab)); width:auto; height:auto; transform:translateX(-50%); display:flex; flex-direction:column; align-items:center; gap:.25em}
html.tr-touch .tr-h-speed svg{display:none}
html.tr-touch .tr-h-kmh{position:static; display:flex; align-items:baseline; gap:.35em}
html.tr-touch .tr-h-kmh b{font-size:2.5em}
html.tr-touch .tr-h-boost{position:static; order:-3; transform:skewX(-10deg); visibility:hidden}
html.tr-touch .tr-h-speed.boost .tr-h-boost{visibility:visible}

/* ================================================================== compact: phone landscape (stage up to 520px high) */
@container stage (max-height:520px){
  .tr-coach{top:calc(19% + var(--sat)); width:30em; gap:.3em}
  .tr-coach-box{padding:.45em .8em; gap:.6em}
  .tr-coach-tx b{font-size:1.05em} .tr-coach-tx p{font-size:.92em}
  .tr-ph-top b{font-size:1.2em} .tr-ph-hint{display:none}
  .tr-ph-panel{width:auto; right:calc(11.5em + var(--sar)); max-width:none; padding:.45em}
  .tr-ph-body{min-height:0; gap:.35em}
  .tr-ph-row{flex-wrap:nowrap; overflow-x:auto; scrollbar-width:none}
  .tr-ph-chip{white-space:nowrap; flex:0 0 auto}
  .tr-ph-note{display:none}
  .tr-ph-card img{max-height:60cqh}
  .tr-cr-head{left:calc(1.6em + var(--sal)); top:calc(.6em + var(--sat)); font-size:.85em}
  .tr-tabs{margin-left:.2em}
  .tr-tab{padding:.36em .7em; font-size:.8em}
  .tr-ex-body{left:calc(1.6em + var(--sal)); right:calc(1.6em + var(--sar)); top:calc(3.6em + var(--sat)); bottom:calc(2.2em + var(--sab)); gap:.5em; font-size:.82em}
  html.tr-touch .tr-ex-body{bottom:calc(1.9em + var(--sab))}
  .tr-tro{grid-template-columns:1fr 13.5em}
  .tr-tro-grid{--row:5.4em; grid-template-columns:repeat(auto-fill,minmax(3.9em,1fr))}
  .tr-tro-tile .tr-trophy{height:4em}
  .tr-tro-info{padding:.6em .7em; gap:.3em}
  .tr-tro-info .tr-trophy.big{height:5.2em}
  .tr-col-top{padding:.5em 1em 2.3em}
  .tr-col-count b{font-size:1.6em}
  .tr-col-grid{grid-auto-rows:minmax(3.6em,auto); gap:.4em; overflow-y:auto}
  .tr-col-car{padding:.35em .55em; gap:.45em}
  .tr-col-car .tr-carsvg{width:2.8em}
  .tr-col-sw{width:1.1em; height:1.1em}
  .tr-riv{grid-template-columns:1fr}
  .tr-riv-how{display:none !important}
  .tr-crew, .tr-crew.none{grid-template-columns:1.1fr 1fr; grid-auto-rows:max-content; align-content:start; overflow-y:auto; -webkit-overflow-scrolling:touch}
  .tr-crew > .tr-card{min-height:min-content; overflow:visible}
  .tr-crew > .tr-crew-board{grid-column:1 / -1}
  .tr-crew.none > .tr-crew-board{grid-column:auto}
  .tr-crew-leave{margin-top:.4em}
  .tr-crew .tr-cr-note, .tr-cup .tr-cr-note{display:block}
  .tr-cup{grid-template-columns:1.3fr 1fr}
  .tr-cup-title .tr-trophy{height:3.2em}
  .tr-cup-pay .tr-trophy{height:2em}
  .tr-cup > .tr-cup-main{overflow-y:auto}
  .tr-hubnote{padding:.3em .4em .3em .6em; gap:.5em; font-size:.88em}
  .tr-hubnote-ic{width:1.8em; height:1.8em}
  .tr-cr-grid{left:calc(1.6em + var(--sal)); right:calc(1.6em + var(--sar)); top:calc(3.6em + var(--sat)); bottom:calc(3.6em + var(--sab)); gap:.5em; font-size:.82em; grid-template-rows:max-content max-content; align-content:start; overflow-y:auto; -webkit-overflow-scrolling:touch; overscroll-behavior:contain}
  html.tr-touch .tr-cr-grid{bottom:calc(.6em + var(--sab))}
  /* the header's back arrow is a 44px touch target: start the cards below it */
  html.tr-touch .tr-cr-grid{top:calc(44px + 1.2em + var(--sat))}
  html.tr-touch .tr-cr-foot .tr-btn{display:none}
  html.tr-touch .tr-cr-foot{pointer-events:none; bottom:calc(.2em + var(--sab))}
  .tr-cr-card{min-height:11.5em}
  .tr-cr-extra{display:none}
  .tr-cr-card{padding:.55em .75em; gap:.35em}
  .tr-cr-note, .tr-cr-board{display:none}
  .tr-cr-num{font-size:1.45em}
  .tr-cr-num.sm{font-size:1.15em}
  .tr-cr-foot{left:calc(1.6em + var(--sal)); right:calc(1.6em + var(--sar)); bottom:calc(.6em + var(--sab))}
  .tr-cr-look .tr-row{padding:.12em .5em}
  .tr-hub-small.three .tr-tile-t b{font-size:.78em}

  .tr-root{font-size:clamp(10px,3.1cqh,14px)}
  .tr-hints,.tr-foot,.tr-note{display:none}
  .tr-backbtn{display:grid}
  .tr-side{left:calc(1.2em + var(--sal)); top:calc(.8em + var(--sat)); bottom:calc(.8em + var(--sab)); width:38em; min-width:0; max-width:calc(100% - 2.4em - var(--sal) - var(--sar)); gap:.5em}
  html.tr-touch .tr-side, html.tr-touch .tr-mid{bottom:calc(.8em + var(--sab))}
  .tr-mid{top:calc(.8em + var(--sat)); bottom:calc(.8em + var(--sab)); max-width:calc(100% - 2.4em - var(--sal) - var(--sar)); gap:.5em}
  .tr-head{gap:.6em; margin-bottom:0}
  .tr-head h2{font-size:1.65em}
  .tr-card{padding:.6em .9em; border-radius:.8em}
  .tr-bottom{flex-direction:row; align-items:stretch; gap:.5em}
  .tr-bottom > .tr-rows{flex:none}
  .tr-bottom > .tr-rows.tr-empty{display:none}
  .tr-bottom > [data-r="go"]{flex:1 1 0; min-width:0; display:flex}
  .tr-bottom > [data-r="go"] > .tr-btn{flex:1; padding-left:.5em; padding-right:.5em}
  .tr-btn.tr-go .tr-btn-l{font-size:1.2em}
  /* selector rows become compact cells: label on top, the two arrows are the left / right half of the cell */
  .tr-cells{display:flex; flex-direction:row; gap:.4em}
  .tr-cells .tr-row{position:relative; flex:0 0 8.5em; flex-direction:column; justify-content:center; align-items:stretch; gap:.15em; padding:.25em 0; min-width:0; text-align:center}
  .tr-cells .tr-row-l{font-size:.66em; letter-spacing:.08em}
  .tr-cells .tr-row.tr-diff{flex-basis:10em} /* "Extra hard" */
  .tr-cells .tr-sel{display:block; padding:0 1.25em}
  .tr-cells .tr-sel b{display:block; min-width:0; font-size:.9em; white-space:nowrap; overflow:hidden; text-overflow:ellipsis}
  .tr-cells .tr-arr, html.tr-touch .tr-cells .tr-arr{position:absolute; top:0; bottom:0; width:50%; height:auto; min-width:0; min-height:0; display:flex; align-items:center; padding:.9em .45em 0; font-size:.8em; background:none; border-radius:.6em}
  .tr-cells .tr-arr.l{left:0; justify-content:flex-start}
  .tr-cells .tr-arr.r{right:0; justify-content:flex-end}
  .tr-cells .tr-arr:hover, .tr-cells .tr-row.tr-focus .tr-arr, .tr-cells .tr-row.tr-focus .tr-arr:hover{background:none; color:var(--yellow)}
  .tr-cells .tr-arr:active{background:rgba(255,208,46,.22)}

  /* title */
  .tr-title-in{gap:.7em; padding-bottom:.6em}
  .tr-title .tr-logo{font-size:7.2em}
  .tr-tagline{font-size:.85em; margin-top:.2em}
  .tr-press{margin-top:.9em; font-size:1.35em}

  /* main menu: logo on top, the six entries in two columns */
  .tr-wordmark{left:calc(1.6em + var(--sal)); top:calc(.8em + var(--sat)); font-size:1.5em}
  .tr-hub{left:calc(1.6em + var(--sal)); right:calc(1.6em + var(--sar)); top:calc(4.6em + var(--sat)); bottom:calc(2.6em + var(--sab)); grid-template-columns:1.6fr 1fr 1fr; gap:.6em}
  .tr-hub-low{grid-template-columns:1.6fr 1fr 1fr; min-height:3.4em}
  .tr-hub.three{grid-template-columns:1.15fr 1fr 1fr 1fr}
  .tr-tile{padding:.65em .85em; border-radius:.9em; gap:.3em}
  .tr-tile.tr-focus{outline-width:.15em; outline-offset:.14em; transform:translateY(-.12em)}
  .tr-tile-s{display:none}
  .tr-tile-t b{font-size:1.2em}
  .tr-tile-ic{width:1.6em; height:1.6em}
  .tr-tile-bar{padding:.5em 6em .6em .9em}
  .tr-tile-bar small{font-size:.7em}
  .tr-tile-bar b{font-size:1.65em}
  .tr-tile-play{right:.75em; bottom:.65em; font-size:.9em; padding:.4em .9em .4em .7em}
  .tr-tile-wide{padding:.45em .85em; gap:.6em}
  .tr-tile-small{padding:.35em; gap:.25em}
  .tr-tile-mode.tr-has-pic .tr-tile-ic{width:2em; height:2em; padding:.35em; border-radius:.6em}
  .tr-tile-small .tr-tile-t b{font-size:.85em}
  .tr-tile-small .tr-tile-ic{width:1.35em; height:1.35em}
  .tr-topbar{top:calc(.7em + var(--sat)); right:calc(1em + var(--sar)); font-size:1em; gap:.45em}
  .tr-pill, .tr-wallet{padding:.3em .75em .26em .4em}
  .tr-pill-stats{gap:.75em; padding-left:.6em}

  /* car select */
  /* sixteen cars: one picture strip of 8 x 2, the name is in the card below */
  .tr-cargrid{grid-template-columns:repeat(8,1fr); gap:.35em}
  .tr-cartile{padding:.15em .1em}
  .tr-cartile span{display:none}
  .tr-carsvg{width:3.2em; height:1.7em}
  .tr-carimg{width:100%; max-width:4.4em; height:2.5em; margin:0}
  .tr-cartile span{font-size:.68em}
  .tr-cardetail{gap:.3em}
  .tr-cd-name{font-size:1.4em}
  .tr-cd-tag{font-size:.85em; min-height:0; white-space:nowrap; overflow:hidden; text-overflow:ellipsis}
  .tr-stats{grid-template-columns:auto 1fr auto auto 1fr auto; gap:.3em .6em; margin-top:0}
  .tr-stats label{font-size:.7em}
  .tr-bar{height:.75em}

  /* track select */
  .tr-trkpick{padding:.3em .4em .85em}
  .tr-pick-arr{width:2.1em; height:2.1em}
  .tr-pick-txt .tr-trkname{font-size:1.2em}
  .tr-pick-mid > .tr-trknum{width:1.9em; height:1.9em; font-size:.95em}
  .tr-pick-dots{bottom:.28em}
  .tr-pick-dots i{width:.42em; height:.42em}
  .tr-pick-dots i.on{width:1.1em}
  .tr-td-map{width:4.6em; height:4.6em}
  .tr-td-top{gap:.6em}
  .tr-td-info{gap:.3em}
  .tr-trkdetail{gap:.3em}
  .tr-td-desc{font-size:.85em; min-height:0; line-height:1.2; display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; overflow:hidden}
  .tr-td-meta{gap:1.2em}
  .tr-meta b{font-size:1em}

  /* options: two columns */
  .tr-options .tr-mid{width:60em; justify-content:flex-start}
  .tr-options .tr-card{padding:.5em .6em; min-height:0; overflow:auto; touch-action:pan-x pan-y; -webkit-overflow-scrolling:touch}
  .tr-options .tr-rows{display:grid; grid-template-columns:1fr 1fr; gap:.35em .6em}
  .tr-options .tr-row{padding-left:.7em; padding-right:.4em; gap:.5em}
  .tr-options .tr-row-l{font-size:.85em; line-height:1.05}
  .tr-options .tr-slider{width:8.5em}
  .tr-options .tr-val{min-width:2.2em}
  .tr-options .tr-rowr{gap:.5em}
  .tr-options .tr-sel b{min-width:4.4em; font-size:.95em}
  .tr-options .tr-input{width:9em}
  .tr-options .tr-foot-row, .tr-controls .tr-foot-row{display:none}

  /* garage: the part rows scroll between the stats card and the buttons (eight rows of 44px do not fit) */
  .tr-garage .tr-side{gap:.4em}
  .tr-garage .tr-gg-rows{position:relative; flex:0 1 auto; min-height:0; overflow-y:auto; overscroll-behavior:contain; touch-action:pan-y; -webkit-overflow-scrolling:touch; scrollbar-width:none; padding:.15em; margin:-.15em}
  .tr-garage .tr-gg-rows::-webkit-scrollbar{display:none}
  .tr-garage .tr-side > :not(.tr-gg-rows){flex:none}
  .tr-garage .tr-mp-msg:empty{display:none}

  /* controls */
  .tr-controls .tr-mid{justify-content:flex-start}
  .tr-cols{min-height:0; gap:.6em}
  .tr-cols .tr-card{min-height:0; overflow:auto; touch-action:pan-x pan-y; -webkit-overflow-scrolling:touch}
  .tr-cols h3{margin-bottom:.4em; font-size:.9em}
  .tr-keys{gap:.4em .8em; font-size:.9em}
  .tr-items{gap:.32em}
  .tr-item-ic{width:1.9em; height:1.9em; font-size:1em}
  .tr-item b{font-size:.82em}
  .tr-item small{font-size:.76em; line-height:1.15}

  /* multiplayer: both fields on top (clear of the on-screen keyboard), the two actions below */
  .tr-mp .tr-side{width:40em; justify-content:flex-start; gap:.6em; top:calc(.8em + var(--sat))}
  .tr-mp-form{display:grid; grid-template-columns:1fr 1fr; gap:.5em .7em; padding-right:0}
  .tr-mp-or{display:none}
  /* Back is the arrow in the header; match history and friends stay reachable on a phone */
  .tr-mp-foot{grid-column:1 / -1; order:6; gap:.5em}
  .tr-mp-foot > .tr-btn:first-child{display:none}
  .tr-mp-foot .tr-btn{min-width:0; flex:1; height:auto; padding:.35em .8em}
  .tr-mp-quick .tr-btn{padding:.45em .7em}
  .tr-mp-form > [data-r="name"]{order:1} .tr-mp-form > [data-r="code"]{order:2}
  .tr-mp-form > [data-r="host"]{order:3} .tr-mp-form > [data-r="join"]{order:4}
  .tr-mp-form > .tr-mp-msg{order:5; grid-column:1 / -1}
  .tr-mp .tr-row, html.tr-touch .tr-mp .tr-row{flex-direction:column; align-items:stretch; gap:.2em; padding:.35em .6em .5em}
  .tr-mp .tr-row-l{font-size:.68em}
  .tr-mp .tr-input{width:100%}
  .tr-mp .tr-secret .tr-input{flex:1; width:auto}
  .tr-mp .tr-btn{height:100%; padding-left:.9em}
  .tr-mp .tr-btn-s{display:none}
  .tr-mp .tr-btn.tr-focus{transform:none}
  .tr-mp .tr-btn.tr-focus::before{display:none}
  .tr-mp-busy{margin-right:0; padding:.8em 1em}

  /* lobby: two columns over (almost) the whole stage */
  .tr-lobby.tr-left::before{background:linear-gradient(90deg,rgba(8,11,28,.9) 0%,rgba(8,11,28,.78) 70%,rgba(8,11,28,.5) 100%)}
  .tr-lobby .tr-side{width:auto; right:calc(1.2em + var(--sar)); max-width:66em; top:calc(.8em + var(--sat)); display:grid; grid-template-columns:1.12fr 1fr; grid-template-rows:auto minmax(0,1fr); gap:.45em .8em}
  .tr-lobby .tr-head{grid-column:1 / -1}
  .tr-lb-a,.tr-lb-b{display:flex; flex-direction:column; gap:.45em; min-width:0; min-height:0}
  .tr-lb-code{gap:.9em; padding:.4em .8em .45em}
  .tr-lb-codebox b{font-size:2.5em}
  .tr-lb-link:nth-child(n+2), html.tr-touch .tr-lb-link:nth-child(n+2){display:none}
  .tr-lb-players{padding:.4em .6em .5em}
  .tr-lb-players h3{font-size:.74em; margin-bottom:.3em}
  .tr-lb-grid{grid-template-rows:repeat(4,2.1em); gap:.24em .4em}
  .tr-lb-p{gap:.35em; padding:0 .4em 0 .3em}
  .tr-lb-p .tr-carsvg{width:2.1em; height:1.12em}
  .tr-lb-tag{font-size:.6em; padding-left:.35em; padding-right:.35em}
  .tr-lobby .tr-cells{display:grid; grid-template-columns:1fr 1fr; gap:.4em}
  .tr-lobby .tr-cells .tr-row{flex:none}
  .tr-lobby .tr-sel b{min-width:0}
  .tr-lb-guest{gap:.4em}
  .tr-lb-foot{gap:.5em}
  .tr-chat.lobby{left:calc(1.2em + var(--sal)); right:auto; bottom:calc(.8em + var(--sab)); width:calc((min(100% - 2.4em - var(--sal) - var(--sar), 66em) - .8em) * .528); padding:.45em .55em; gap:.3em}
  .tr-chat.lobby .tr-chat-log{height:3.8em; font-size:.85em}

  /* HUD */
  .tr-h-pos{left:calc(1em + var(--sal)); top:calc(.6em + var(--sat)); gap:.35em}
  .tr-h-posn{font-size:3.4em}
  .tr-h-post{font-size:1.15em}
  .tr-h-lap{left:calc(1.1em + var(--sal)); top:calc(4.4em + var(--sat)); padding:.2em .7em .16em .6em}
  .tr-h-lap small{font-size:.7em}
  .tr-h-lap b{font-size:1.15em}
  .tr-h-bat{left:calc(1.1em + var(--sal)); top:calc(4.4em + var(--sat)); padding:.3em .7em .26em .6em; gap:.5em}
  .tr-h-bat small{font-size:.7em}
  .tr-h-cells i{width:.56em; height:1.1em}
  .tr-h-times{right:calc(1em + var(--sar)); top:calc(.6em + var(--sat)); padding:.35em .7em .3em; gap:.04em .6em}
  .tr-h-times small{font-size:.62em}
  .tr-h-times b{font-size:1em; min-width:4.3em}
  .tr-h-times b.big{font-size:1.3em}
  .tr-h-times .dim{display:none}
  html.tr-touch .tr-h-times{top:calc(var(--tb) + 1.1em + var(--sat))}
  .tr-h-top{top:calc(.6em + var(--sat)); gap:.35em}
  .tr-h-toprow{gap:.45em}
  .tr-h-item{min-width:0; padding:.3em .8em .3em .35em; gap:.5em}
  .tr-h-power{min-width:8.6em; padding:.3em .7em .3em .35em; gap:.45em}
  .tr-h-pwic{font-size:1.3em}
  .tr-h-pwt b{font-size:.76em}
  .tr-h-timer b{font-size:1.6em}
  .tr-h-score{left:calc(1em + var(--sal)); top:calc(.6em + var(--sat))}
  .tr-h-score small{font-size:.8em}
  .tr-h-score b{font-size:2.5em}
  .tr-h-elim b{font-size:1.35em}
  .tr-h-jam{font-size:1.05em}
  .tr-h-feed{top:32%; gap:.3em}
  .tr-h-combo > b{font-size:1.5em}
  .tr-h-toast{font-size:1.05em}
  .tr-h-itemic{font-size:1.3em}
  .tr-h-itemt b{font-size:.9em}
  .tr-h-speed{right:calc(1em + var(--sar)); bottom:calc(.8em + var(--sab)); width:10em; height:8.6em}
  .tr-h-kmh{top:2.6em}
  .tr-h-kmh b{font-size:2.7em}
  .tr-h-boost{font-size:.75em}
  html.tr-touch .tr-h-speed{bottom:calc(.6em + var(--sab))}
  html.tr-touch .tr-h-kmh b{font-size:2em}
  .tr-h-map{left:calc(1em + var(--sal)); bottom:calc(.8em + var(--sab)); width:10em; height:10em; border-radius:.9em}
  html.tr-touch .tr-h-map{top:calc(7.1em + var(--sat)); width:8.4em; height:8.4em}
  .tr-h-wrong{font-size:1.5em}
  .tr-h-count{font-size:10em}
  .tr-h-flash{font-size:1.5em; top:27%}

  /* pause / results */
  .tr-pause-box{gap:.7em}
  .tr-pause-box h2{font-size:2.6em}
  .tr-res-box{gap:.45em; max-width:calc(100% - 2em - var(--sal) - var(--sar)); max-height:calc(100% - 1.2em - var(--sat) - var(--sab))}
  .tr-res-head h2{font-size:2em}
  .tr-res-sub{padding-bottom:.1em}
  .tr-badge{font-size:.8em}
  .tr-podium{display:none}
  .tr-res-body{gap:.6em}
  .tr-res-body .tr-card{padding:.4em .5em}
  .tr-table{border-spacing:0 .14em}
  .tr-table td{padding:.2em .7em .16em; font-size:.92em}
  .tr-res-box.champ .tr-table .c{display:none}
  .tr-res-btns{padding:0 0 .1em}

  /* ---- progression screens */
  .tr-cd-lock{font-size:.85em; min-height:0}
  .tr-cardetail{display:grid; grid-template-columns:1fr 1fr; gap:.3em .8em; align-items:center}
  .tr-cardetail > .tr-cd-top, .tr-cardetail > .tr-cd-tag, .tr-cardetail > .tr-cd-lock{grid-column:1 / -1}
  .tr-cardetail > .tr-stats{grid-column:1 / -1}
  .tr-cd-power{padding:.25em .45em; gap:.5em; align-self:stretch}
  .tr-cd-pwic{width:1.8em; height:1.8em; font-size:1em}
  .tr-cd-pwt small{display:none}
  .tr-cd-pwt{display:block}
  .tr-cd-pwt b{display:block; font-size:.84em}
  .tr-cd-pwt em{font-size:.72em; line-height:1.1; -webkit-line-clamp:2}
  .tr-paints{flex-wrap:wrap; gap:.45em .5em; padding:.2em .4em; margin:0; align-self:stretch}
  .tr-paints label{display:none}
  .tr-paint{width:2.5em; height:2.5em}
  .tr-pswatches{gap:.5em}
  .tr-pname{flex:1 1 100%; flex-direction:row; gap:.5em; text-align:left; align-items:baseline}
  .tr-pname b{font-size:.72em}
  .tr-pname em{font-size:.68em}
  .tr-cardetail > .tr-cd-power:last-child, .tr-cardetail > .tr-paints:only-of-type{grid-column:auto}
  .tr-td-feat{gap:.25em; flex-wrap:nowrap; overflow:hidden}
  .tr-fchip{font-size:.6em; padding:.2em .55em .16em}
  .tr-td-targets{gap:.7em; padding-top:.25em}
  .tr-target{font-size:.85em}
  .tr-td-note{font-size:.76em; white-space:nowrap; overflow:hidden; text-overflow:ellipsis}
  .tr-options .tr-mid{width:62em}
  .tr-options .tr-row{min-height:0}
  .tr-note.warn{display:block; font-size:.85em}
  .tr-controls .tr-cols{grid-template-columns:.9fr 1.1fr}
  .tr-cols h3 span{display:none}
  .tr-items.many{gap:.3em .6em}
  .tr-items.many .tr-item small{font-size:.7em; line-height:1.12}
  /* leaderboards: the table on the left over the full height, everything else in a column beside it */
  .tr-boards.tr-left::before{background:linear-gradient(90deg,rgba(8,11,28,.9) 0%,rgba(8,11,28,.78) 70%,rgba(8,11,28,.5) 100%)}
  .tr-boards .tr-side{width:auto; right:calc(1.2em + var(--sar)); max-width:66em; top:calc(.8em + var(--sat)); display:grid; grid-template-columns:1.45fr 1fr; grid-template-rows:auto auto minmax(0,1fr) auto auto; gap:.4em .8em}
  .tr-boards .tr-head{grid-column:1 / -1}
  .tr-bd-card{grid-column:1; grid-row:2 / -1; min-height:0; padding:.35em .5em}
  .tr-bd-pick{grid-column:2; grid-row:2}
  .tr-bd-pick .tr-row{flex:1 1 0}
  .tr-bd-pick .tr-row:first-child{flex-grow:1.7}
  .tr-bd-status{grid-column:2; grid-row:3; flex-direction:column; justify-content:flex-start; gap:.4em; padding-top:.2em}
  .tr-bd-go{grid-column:2; grid-row:4}
  .tr-bd-foot{grid-column:2; grid-row:5}
  .tr-bd-table td.n{max-width:8em}
  /* profile: the name and its button side by side, the rest below */
  .tr-mp-form > .tr-pf-info{order:6; grid-column:1 / -1; font-size:.85em}
  .tr-mp-form > .tr-pf-foot{order:7; grid-column:1 / -1; margin-top:0}
  .tr-pf-foot .tr-btn{height:auto}
  .tr-res-side{flex-basis:18em; gap:.5em}
  .tr-res-rew{gap:.4em}
  .tr-rw-score b{font-size:2.2em}
  .tr-rw, .tr-rw-medal{padding:.3em .5em; gap:.5em}
  .tr-rw-ic{width:2.1em; height:1.8em}
  .tr-h-ticker{bottom:calc(10em + var(--sab)); right:calc(1em + var(--sar))}
  html.tr-touch .tr-h-ticker{top:calc(var(--tb) + 6.4em + var(--sat))}
  .tr-tick{font-size:.74em}
  .tr-res-stats{gap:.25em; margin-top:.35em; padding-top:.35em}
  .tr-res-stats > div{padding:.15em .1em}
  .tr-res-stats b{font-size:.95em}
  .tr-res-stats small{font-size:.6em; letter-spacing:.02em}
  .tr-rw-xp{padding:.3em .5em; gap:.5em}
  .tr-replay b{font-size:1.2em}
}

/* the very smallest phones (568x320): drop the nice-to-have lines so nothing is cut off */
@container stage (max-height:345px){
  .tr-carsel .tr-cd-tag{display:none}
  .tr-td-note{display:none}
  .tr-h-feed{font-size:.8em}
}

@media (prefers-reduced-motion:reduce){
  .tr-root *, .tr-root *::before, .tr-root *::after{animation-duration:.01s !important; animation-iteration-count:1 !important; transition-duration:.01s !important}
  .tr-h-count.run{animation-duration:.9s !important}
  /* the darkness is gameplay (Blackout): it stays for its whole time, without the fade */
  .tr-root .tr-sfx-dark.run, .tr-root .tr-sfx-dark i{animation:none !important; opacity:1}
}
`;

export function injectStyles() {
  if (typeof document === 'undefined') return;
  if (document.getElementById(STYLE_ID)) return;
  const s = document.createElement('style');
  s.id = STYLE_ID;
  s.textContent = CSS;
  document.head.appendChild(s);
}
