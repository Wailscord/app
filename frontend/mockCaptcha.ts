import type { Plugin } from "vite";
import { captchaLease } from "./src/platform/mock/captchaLease";

const page = `<!doctype html><meta charset="utf-8"><title>Test captcha</title><style>
body{margin:0;display:grid;justify-items:center;font:14px Helvetica,Arial,sans-serif;color:#dbdbdb}
#box{display:flex;align-items:center;gap:14px;box-sizing:border-box;width:302px;height:76px;padding:0 14px;border:1px solid #3f3f3f;border-radius:4px;background:#333}
#box button{width:28px;height:28px;border:2px solid #919191;border-radius:4px;background:#fafafa;cursor:pointer}
#box small{margin-inline-start:auto;text-align:center;color:#a8a8a8;font-size:10px;line-height:14px}
#task{display:none;box-sizing:border-box;width:min(400px,100vw);padding:10px;border-radius:4px;background:#fff;color:#333}
#task header{padding:18px;border-radius:2px;background:#00838f;color:#fff;font-size:20px;line-height:26px}
#tiles{display:grid;grid-template-columns:repeat(3,1fr);gap:6px;margin:8px 0}
#tiles button{aspect-ratio:1;border:0;padding:0;cursor:pointer;overflow:hidden}
#tiles button[aria-pressed=true]{box-shadow:0 0 0 4px #00838f inset;transform:scale(.9)}
#tiles svg{display:block;width:100%;height:100%;pointer-events:none}
footer{display:flex;justify-content:space-between;align-items:center;color:#767676;font-size:12px}
footer button{border:0;border-radius:4px;padding:12px 24px;background:#555;color:#fff;font-weight:700;cursor:pointer}
</style><div id="box"><button aria-label="I am human"></button><span>I am human</span><small>Test captcha<br>Offline</small></div>
<div id="task"><header>Select every picture with a <b>mountain</b></header><div id="tiles"></div><footer><span>Test captcha, offline</span><button>Verify</button></footer></div><script>
const namespace="wailscord-captcha-v1",lease=location.pathname.split("/")[1];let port;
const send=(kind,key)=>port.postMessage({namespace,lease,kind,key});
addEventListener("message",(event)=>{if(port||event.data?.namespace!==namespace||event.data.lease!==lease)return;port=event.ports[0];send("ready")});
const hill='<path d="M0 90 35 35 55 65 70 45 100 90V100H0Z" fill="#4f5b66"/>',sun='<circle cx="68" cy="34" r="14" fill="#ffd966"/>',sea='<path d="M0 62h100v38H0Z" fill="#2b7a9b"/>';
const sky=["#9ecbe8","#f3c6a5","#b6d7a8","#cfc4e8","#8fb7d8"];
tiles.innerHTML=Array.from({length:9},(_,i)=>'<button aria-pressed="false" aria-label="Picture '+(i+1)+'"><svg viewBox="0 0 100 100" preserveAspectRatio="none"><path d="M0 0h100v100H0Z" fill="'+sky[i%5]+'"/>'+(i%2?sea:hill)+(i%3?sun:"")+'</svg></button>').join("");
tiles.onclick=({target})=>{if(target.ariaPressed)target.ariaPressed=String(target.ariaPressed!=="true")};
box.querySelector("button").onclick=()=>{box.style.display="none";task.style.display="block";send("expanded")};
task.querySelector("footer button").onclick=()=>send("solved","offline-captcha");
</script>`;

export function mockCaptcha(): Plugin {
  return {
    name: "mock-captcha",
    apply: "serve",
    configureServer({ middlewares }) {
      middlewares.use(`/${captchaLease}/index.html`, (_, res) => { res.writeHead(200, { "content-type": "text/html" }).end(page); });
    },
  };
}
