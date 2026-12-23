const { id, sdk, parentOrigin } = JSON.parse(document.getElementById("payment-sdk-bootstrap").textContent);
const namespace = "wailscord-captcha-v1";
let port;
let closed = false;

function close() {
  closed = true;
  window.removeEventListener("message", connect);
  delete window.onChallengeReady;
  port?.close();
}
function send(kind, key) {
  if (!closed) port.postMessage({ namespace, lease: id, kind, key });
}
function fail() {
  send("error");
  close();
}
function solved(key) {
  if (typeof key !== "string" || !key) return fail();
  send("solved", key);
  close();
}
function expand() { send("expanded"); }

function render({ sitekey, invisible, rqdata, action }) {
  if (closed) return;
  if (sdk === "recaptcha_enterprise") {
    const api = window.grecaptcha.enterprise;
    api.ready(() => {
      if (closed) return;
      try { api.execute(sitekey, action ? { action } : undefined).then(solved, fail); }
      catch { fail(); }
    });
    return;
  }
  const widget = document.createElement("div");
  document.body.style.margin = "0";
  document.body.style.display = "grid";
  document.body.style.justifyItems = "center";
  document.body.append(widget);
  const options = { sitekey, theme: "dark", callback: solved, "error-callback": fail, "expired-callback": fail };
  switch (sdk) {
    case "hcaptcha": {
      const api = window.hcaptcha;
      const handle = api.render(widget, { ...options, size: invisible ? "invisible" : "normal",
        "open-callback": expand, "close-callback": () => invisible ? fail() : send("ready"), "chalexpired-callback": fail });
      if (rqdata) api.setData(handle, { rqdata });
      if (invisible) {
        Promise.resolve(api.execute(handle)).catch(fail);
        return;
      }
      break;
    }
    case "turnstile":
      window.turnstile.render(widget, { ...options, size: "normal", retry: "never", "unsupported-callback": fail, "timeout-callback": fail });
      break;
    case "recaptcha":
      window.addEventListener("blur", expand, { once: true });
      window.grecaptcha.render(widget, options);
      break;
    default: return fail();
  }
  send("ready");
}

function connect(event) {
  const message = event.data;
  if (closed || port || event.source !== parent || event.origin !== parentOrigin || event.ports.length !== 1 ||
    message?.namespace !== namespace || message.lease !== id || message.kind !== "connect") return;
  window.removeEventListener("message", connect);
  [port] = event.ports;
  const { sitekey } = message;
  if (typeof sitekey !== "string" || !sitekey.trim()) return fail();
  const script = document.createElement("script");
  const ready = () => {
    delete window.onChallengeReady;
    try { render(message); } catch { fail(); }
  };
  switch (sdk) {
    case "hcaptcha": script.src = "https://js.hcaptcha.com/1/api.js?render=explicit&recaptchacompat=off&onload=onChallengeReady"; break;
    case "turnstile": script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?onload=onChallengeReady&render=explicit"; break;
    case "recaptcha": script.src = "https://recaptcha.net/recaptcha/api.js?render=explicit&onload=onChallengeReady"; break;
    case "recaptcha_enterprise": script.src = `https://www.google.com/recaptcha/enterprise.js?render=${encodeURIComponent(sitekey)}`; break;
    default: return fail();
  }
  if (sdk === "recaptcha_enterprise") script.onload = ready;
  else window.onChallengeReady = ready;
  script.onerror = fail;
  document.head.append(script);
}
window.addEventListener("message", connect);
window.addEventListener("pagehide", close, { once: true });
