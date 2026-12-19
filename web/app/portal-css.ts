// Portal styles: the home page's ivory, gold and night colours, Cormorant Garamond and Manrope, and its pill buttons.
export const PORTAL_CSS = String.raw`
body.po{overflow:hidden}
body.po>*:not(#portal):not(script):not(style){display:none!important}
#portal{position:fixed;inset:0;z-index:80;overflow:auto;overscroll-behavior:contain;background:#f6f0e6;color:#241b14;font:16px/1.6 Manrope,system-ui,sans-serif;
  --night:#0b0c12;--ivory:#f6f0e6;--card:#fffaf2;--ink:#241b14;--mute:#6f6255;--gold:#a97c2f;--gold2:#e7c57f;--line:rgba(36,27,20,.14);--blue:#1d63c7;--red:#b3402a;--green:#2f7a45}
#portal[hidden]{display:none}
#portal *{box-sizing:border-box;min-width:0}
#portal h1,#portal h2,#portal h3{font-family:"Cormorant Garamond",Georgia,serif;font-weight:600;line-height:1.05;margin:0 0 .35em;color:var(--ink)}
#portal h1{font-size:clamp(38px,5vw,56px)}#portal h2{font-size:clamp(28px,3.2vw,38px)}#portal h3{font-size:24px}
#portal p{margin:0 0 .6em}#portal a{color:inherit}
#portal button,#portal select,#portal input,#portal textarea{font:inherit;color:inherit}
#portal .btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;min-height:44px;padding:0 22px;border-radius:999px;border:0;background:linear-gradient(#e9cd8c,#c99a45);color:#2a1d0f;font-weight:700;text-decoration:none;cursor:pointer;white-space:nowrap;box-shadow:0 6px 24px rgba(201,154,69,.35)}
#portal .btn.ghost{background:transparent;color:inherit;box-shadow:inset 0 0 0 1px currentColor}
#portal .btn.dark{background:var(--night);color:#f6efe2;box-shadow:none}
#portal .btn.blue{background:var(--blue);color:#fff;box-shadow:none}
#portal .btn.red{background:transparent;color:var(--red);box-shadow:inset 0 0 0 1px var(--red)}
#portal .btn.sm{min-height:36px;padding:0 14px;font-size:14px}
#portal .btn[disabled]{opacity:.55;cursor:default}
#portal .btn.busy::after{content:"";width:14px;height:14px;border-radius:50%;border:2px solid currentColor;border-right-color:transparent;animation:pspin .8s linear infinite}
@keyframes pspin{to{transform:rotate(1turn)}}
#portal :focus-visible{outline:2px solid #6aa8ff;outline-offset:3px}
#portal .pnav{position:sticky;inset:auto;top:12px;z-index:30;margin:12px;display:flex;align-items:center;justify-content:space-between;gap:12px;padding:8px 8px 8px 20px;border-radius:999px;background:rgba(14,12,18,.94);backdrop-filter:blur(14px);-webkit-backdrop-filter:blur(14px);color:#f6efe2;box-shadow:inset 0 0 0 1px rgba(255,255,255,.08)}
#portal .pnav .logo{font:600 20px/1 "Cormorant Garamond",serif;text-decoration:none;display:flex;align-items:center;gap:10px;flex:none;color:#f6efe2}
#portal .pnav .mark{display:flex}
#portal .pnav .links{display:flex;align-items:center;gap:2px;overflow-x:auto;scrollbar-width:none}
#portal .pnav .links a{flex:none;padding:8px 12px;border-radius:999px;text-decoration:none;font-size:14px;font-weight:600;color:#d8ccb9;white-space:nowrap}
#portal .pnav .links a.on,#portal .pnav .links a:hover{background:rgba(255,255,255,.1);color:#fff}
#portal .pnav .nr{display:flex;align-items:center;gap:8px;flex:none}
#portal .pnav .bell{position:relative;display:grid;place-items:center;width:40px;height:40px;border-radius:50%;background:rgba(255,255,255,.08);color:#f6efe2}
#portal .pnav .bell b{position:absolute;top:-3px;right:-3px;min-width:18px;height:18px;border-radius:9px;background:#e7c57f;color:#2a1d0f;font-size:11px;display:grid;place-items:center;padding:0 4px}
#portal .pnav .btn{min-height:40px;padding:0 16px;font-size:14px;color:#f6efe2}
#portal .pnav .btn:not(.ghost){color:#2a1d0f}
@media(max-width:900px){#portal .pnav{flex-wrap:wrap;border-radius:26px}#portal .pnav .links{order:3;width:100%;padding-bottom:4px}}
#portal main{max-width:1180px;margin:0 auto;padding:28px clamp(16px,4vw,40px) 80px}
#portal .head{display:flex;align-items:flex-end;justify-content:space-between;gap:16px;flex-wrap:wrap;margin-bottom:22px}
#portal .head p{color:var(--mute);max-width:640px}
#portal .eyebrow{font-size:14px;color:var(--gold);font-weight:700;margin-bottom:6px}
#portal .card{display:block;background:var(--card);border-radius:20px;box-shadow:inset 0 0 0 1px var(--line),0 10px 30px rgba(60,40,10,.05);padding:22px;text-decoration:none}
#portal .grid{display:grid;gap:18px}
#portal .g2{grid-template-columns:repeat(auto-fit,minmax(min(100%,360px),1fr))}
#portal .g3{grid-template-columns:repeat(auto-fill,minmax(min(100%,280px),1fr))}
#portal .g4{grid-template-columns:repeat(auto-fill,minmax(min(100%,150px),1fr))}
#portal .mini{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px}#portal .mini b{font-size:clamp(22px,3vw,30px)}
#portal .stat b{display:block;font:600 38px/1 "Cormorant Garamond",serif;color:var(--gold)}
#portal .stat span{font-size:14px;color:var(--mute)}
#portal .row{display:flex;gap:10px;align-items:center;flex-wrap:wrap}#portal .row.end{justify-content:flex-end}#portal .row.between{justify-content:space-between}
#portal .mute{color:var(--mute)}#portal .small{font-size:14px}
#portal .field{display:flex;flex-direction:column;gap:6px;font-size:14px;font-weight:600}
#portal .field small{font-weight:400;color:var(--mute)}
#portal input,#portal select,#portal textarea{width:100%;min-height:44px;padding:10px 14px;border-radius:12px;border:1px solid rgba(36,27,20,.22);background:#fff;font-size:16px;font-weight:400}
#portal textarea{min-height:90px;resize:vertical}
#portal input[type=checkbox]{width:20px;height:20px;min-height:0;accent-color:#a97c2f;padding:0}
#portal input[type=file]{padding:9px}
#portal .check{display:flex;align-items:center;gap:8px;font-size:15px;font-weight:500}
#portal form>.grid{margin-bottom:16px}
#portal .chip{display:inline-flex;align-items:center;padding:3px 11px;border-radius:999px;font-size:13px;font-weight:700;white-space:nowrap;background:#eee3d0;color:#5a4a36}
#portal .s-pending{background:#fff1cc;color:#7a5600}#portal .s-approved{background:#dcebff;color:#174f9e}#portal .s-confirmed{background:#d9f1df;color:#1f6435}
#portal .s-rejected,#portal .s-cancelled{background:#f6dcd6;color:#8a2f1d}#portal .s-completed{background:#e6e0f5;color:#4b3c8a}
#portal table{width:100%;border-collapse:collapse;font-size:15px}
#portal th{text-align:left;font-size:13px;color:var(--mute);font-weight:700;padding:10px;border-bottom:1px solid var(--line);white-space:nowrap}
#portal td{padding:10px;border-bottom:1px solid var(--line);vertical-align:middle}
#portal tr.click{cursor:pointer}#portal tr.click:hover td{background:rgba(201,154,69,.08)}
#portal .scroll{overflow-x:auto;-webkit-overflow-scrolling:touch}
#portal .hallcard{padding:0;overflow:hidden;display:flex;flex-direction:column}
#portal .ph{aspect-ratio:16/9;background:radial-gradient(120% 90% at 50% 30%,#3a2a22,#0b0c12);display:grid;place-items:center;color:#e7c57f;font:600 46px "Cormorant Garamond",serif;overflow:hidden;border-radius:inherit}
#portal .card>.ph{border-radius:14px}
#portal .ph img{width:100%;height:100%;object-fit:cover}
#portal .hallcard .in{padding:18px 20px 20px;display:flex;flex-direction:column;gap:8px;flex:1}
#portal .tags{display:flex;flex-wrap:wrap;gap:6px}#portal .tags span{font-size:13px;padding:3px 10px;border-radius:999px;background:#efe5d3}
#portal .loading{display:flex;align-items:center;gap:12px;color:var(--mute);padding:40px 0;justify-content:center}
#portal .loading i{width:18px;height:18px;border-radius:50%;border:2px solid var(--gold);border-right-color:transparent;animation:pspin .8s linear infinite}
#portal .empty{text-align:center;padding:44px 20px;color:var(--mute)}#portal .empty .btn{margin-top:12px}
#portal #toast{position:fixed;left:50%;bottom:24px;transform:translate(-50%,30px);opacity:0;z-index:99;max-width:min(560px,calc(100% - 32px));padding:12px 20px;border-radius:14px;background:var(--night);color:#f6efe2;box-shadow:0 10px 30px rgba(0,0,0,.25);transition:.3s;pointer-events:none;font-size:15px}
#portal #toast.show{opacity:1;transform:translate(-50%,0)}#portal #toast.err{background:#7a2414}
#portal .modal-back{position:fixed;inset:0;z-index:90;background:rgba(11,12,18,.55);display:grid;place-items:center;padding:16px}
#portal .modal{background:var(--ivory);border-radius:22px;padding:24px;width:min(600px,100%);max-height:calc(100vh - 32px);overflow:auto;display:flex;flex-direction:column;gap:14px}
#portal .join{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.1fr);max-width:980px;margin:3vh auto 0;border-radius:24px;overflow:hidden;box-shadow:0 24px 60px rgba(40,25,5,.18)}
#portal .joinside{background:radial-gradient(120% 90% at 30% 20%,#2a1f22,#0b0c12);color:#f6efe2;padding:clamp(24px,4vw,44px);display:flex;flex-direction:column;justify-content:flex-end;min-height:420px}
#portal .joinside h2{color:#f8f1e4;font-size:clamp(34px,4vw,48px)}#portal .joinside .eyebrow{color:#e7c57f}
#portal .joinside ul{list-style:none;padding:0;margin:12px 0 0;display:grid;gap:10px;color:#e3d8c6}
#portal .joinside li{padding-left:22px;position:relative}#portal .joinside li::before{content:"";position:absolute;left:2px;top:.6em;width:8px;height:8px;transform:rotate(45deg);border:1.5px solid #e7c57f}
#portal .joinform{background:var(--card);padding:clamp(22px,4vw,44px);display:flex;flex-direction:column;gap:12px}
#portal .joinform form{display:flex;flex-direction:column;gap:14px}
#portal .acct{display:flex;align-items:center;gap:12px;padding:10px 14px;border-radius:14px;background:#f3ead9}
#portal .acct .dot{width:38px;height:38px;border-radius:50%;display:grid;place-items:center;background:linear-gradient(#e9cd8c,#c99a45);color:#2a1d0f;font-weight:700;flex:none}
#portal .steps{margin:0 0 6px;padding-left:20px;display:grid;gap:6px}
@media(max-width:760px){#portal .join{grid-template-columns:minmax(0,1fr)}#portal .joinside{min-height:0;order:2}}
#portal .social{display:flex;flex-direction:column;gap:10px}
#portal .sbtn{width:100%;justify-content:flex-start;gap:12px;background:#fff;box-shadow:inset 0 0 0 1px rgba(36,27,20,.22);color:var(--ink)}
#portal .sicon{width:26px;height:26px;border-radius:50%;display:grid;place-items:center;background:var(--night);color:#e7c57f;font-weight:700;font-size:13px;flex:none}
#portal .or{display:flex;align-items:center;gap:12px;color:var(--mute);font-size:13px;margin:6px 0 2px}#portal .or::before,#portal .or::after{content:"";flex:1;height:1px;background:var(--line)}
#portal .datebar{display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;margin:-6px 0 18px;padding:14px 18px;border-radius:16px;background:var(--night);color:#f6efe2}
#portal .datebar b{display:block;font:600 22px/1.2 "Cormorant Garamond",serif;color:#e7c57f}#portal .datebar .mute{color:#cbbfa9}
#portal .datebar .btn.ghost{color:#f6efe2}
#portal .cal button.day{padding:8px 0;border-radius:8px;border:0;background:#fff;box-shadow:inset 0 0 0 1px var(--line);cursor:pointer;font:inherit;font-size:13px}
#portal .cal button.day:hover{box-shadow:inset 0 0 0 2px var(--gold)}#portal .cal button.day.half{background:linear-gradient(135deg,#fff 50%,#f1c9bd 50%)}
#portal .auth{max-width:440px;margin:4vh auto 0}
#portal .auth .card{padding:30px}
#portal .auth form{display:flex;flex-direction:column;gap:14px}
#portal .err{color:var(--red);font-size:14px;font-weight:600}
#portal .err:empty{display:none}
#portal .tabs{display:flex;gap:6px;flex-wrap:wrap;margin-bottom:16px}
#portal .tabs button{border:0;background:#efe5d3;border-radius:999px;min-height:38px;padding:0 14px;font-weight:600;font-size:14px;cursor:pointer}
#portal .tabs button.on{background:var(--night);color:#f6efe2}
#portal .timeline{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:12px}
#portal .timeline li{display:flex;gap:12px}#portal .timeline li i{flex:none;width:10px;height:10px;border-radius:50%;background:var(--gold);margin-top:8px}
#portal .timeline small{display:block;color:var(--mute)}
#portal .cal{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:4px;font-size:13px;text-align:center}
#portal .cal b{color:var(--mute);font-weight:600;padding:4px 0}
#portal .cal span{padding:8px 0;border-radius:8px;background:#fff;box-shadow:inset 0 0 0 1px var(--line)}
#portal .cal span.half,#portal .key .kh{background:linear-gradient(135deg,#fff 50%,#f1c9bd 50%)}#portal .cal span.full,#portal .key .kb{background:#f1c9bd;color:#7a2414}#portal .cal span.blk,#portal .key .kc{background:#ddd;color:#888}#portal .cal span.past{opacity:.4}
#portal .key{display:inline-flex;align-items:center;gap:6px;font-size:13px;color:var(--mute);margin-right:12px}#portal .key i{width:12px;height:12px;border-radius:3px;display:inline-block;box-shadow:inset 0 0 0 1px #ccc}#portal .key .kf{background:#fff}
#portal .notice{padding:12px 16px;border-radius:14px;background:#fff1cc;color:#5a4200;font-size:15px;margin:0}
#portal .notice.blue{background:#dcebff;color:#173f7a}
#portal .notice.green{background:#d9f1df;color:#1f4f2d}
#portal .photos{display:flex;gap:8px;flex-wrap:wrap}#portal .photos figure{margin:0;position:relative;width:120px;aspect-ratio:4/3;border-radius:10px;overflow:hidden;background:#ddd}#portal .photos img{width:100%;height:100%;object-fit:cover}
#portal .photos button{position:absolute;top:4px;right:4px;border:0;border-radius:50%;width:28px;height:28px;background:rgba(0,0,0,.65);color:#fff;cursor:pointer}
#portal .invoice{max-width:820px;margin:0 auto;background:#fff;padding:clamp(20px,5vw,44px);border-radius:12px;box-shadow:0 10px 40px rgba(0,0,0,.08)}
#portal .invoice hr{border:0;border-top:1px solid #ddd;margin:24px 0}
#portal .note{padding:12px 0;border-bottom:1px solid var(--line)}#portal .note.read{opacity:.7}
#portal .flow{display:flex;flex-wrap:wrap;gap:6px;align-items:center;font-size:13px;font-weight:700}
#portal .flow span{padding:6px 11px;border-radius:999px;background:#efe5d3;color:#8a7a66}
#portal .flow span.on{background:#ffe1c2;color:#8a4b00}#portal .flow span.ok{background:#d9f1df;color:#1f6435}#portal .flow span.bad{background:#f6dcd6;color:#8a2f1d}
#portal .hallmap{width:100%;height:auto;display:block;background:#17110f;border-radius:16px}
#portal .hallmap g.t{cursor:pointer}
#portal .hallmap g.t:focus{outline:none}#portal .hallmap g.t:focus circle.b{stroke:#6aa8ff;stroke-width:3}
#portal .bars{display:flex;flex-direction:column;gap:8px}
#portal .bars .r{display:grid;grid-template-columns:minmax(0,150px) minmax(0,1fr) 54px;gap:10px;align-items:center;font-size:14px}
#portal .bars .r i{display:block;height:12px;border-radius:6px;background:linear-gradient(90deg,#c99a45,#e7c57f)}
#portal .bars .r em{font-style:normal;text-align:right;color:var(--mute)}
#portal .chartbox{position:relative;height:240px}
#portal .pill-on{background:#d9f1df!important;color:#1f6435}
@media(max-width:600px){#portal .pnav .logo span:last-child{display:none}#portal .stat b{font-size:30px}#portal .card{padding:16px}#portal td,#portal th{padding:9px 6px}#portal table{font-size:14px}}
@media (prefers-reduced-motion:reduce){#portal *,#portal *::before,#portal *::after{animation:none!important;transition:none!important}}
@media print{#portal .pnav,#portal .noprint,#portal #toast{display:none!important}#portal{position:static;overflow:visible}#portal .invoice{box-shadow:none}}
`;
