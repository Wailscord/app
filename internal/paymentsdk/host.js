const bootstrap = JSON.parse(document.getElementById("payment-sdk-bootstrap").textContent);
const namespace = "wailscord-payment-sdk-v1";
const { id: lease, sdk, parentOrigin } = bootstrap;
const root = document.createElement("div");
root.id = "payment-provider";
document.body.append(root);
document.documentElement.style.cssText = "margin:0;background:#fff;color:#111;font:16px system-ui";
document.body.style.margin = "8px";
let sequence = 0;
let parentSequence = 0;
let disposed = false;
let channel;
let stripe;
let elements;
let element;
let client;
let provider;
let component;
let method;
let secret;
let bank = "";
let complete = false;
let selectedType;
let authorizing = false;
let cashAttempt;
const pending = new Map();
const resources = new Set();
const initializing = new Set();
const send = (data) => {
  if (!disposed && channel) channel.postMessage({ namespace, lease, ...data });
};
function failure(error) {
  return { message: typeof error?.message === "string" ? error.message : "Payment provider failed", name: typeof error?.name === "string" ? error.name : "Error", code: typeof error?.code === "string" ? error.code : undefined };
}
function alive() {
  if (disposed) throw new DOMException("Payment canceled", "AbortError");
}
function release(resource) {
  try {
    const cleanup = resource?.teardown ?? resource?.unmount ?? resource?.destroy;
    const result = cleanup?.call(resource);
    if (result?.catch) result.catch(console.error);
  } catch (error) { return error; }
}
function main(request) {
  alive();
  const id = ++sequence;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { pending.delete(id); reject(new Error("Payment request timed out")); }, 20_000);
    pending.set(id, { resolve, reject, timer });
    send({ kind: "request", id, request });
  });
}
function load(url) {
  alive();
  return new Promise((resolve, reject) => {
    const script = document.createElement("script");
    const finish = (error) => {
      clearTimeout(timer);
      initializing.delete(cancel);
      script.onload = null; script.onerror = null;
      if (error) { script.remove(); reject(error); } else resolve();
    };
    const cancel = () => finish(new DOMException("Payment canceled", "AbortError"));
    const timer = setTimeout(() => finish(new Error("Payment SDK initialization timed out")), 15_000);
    initializing.add(cancel);
    script.src = url;
    script.onload = () => finish();
    script.onerror = () => finish(new Error("Payment SDK unavailable"));
    document.head.append(script);
  });
}
async function boundedProvider(promise) {
  let timer;
  let cancel;
  let expired = false;
  const created = promise.then((resource) => {
    if (expired || disposed) {
      const error = release(resource);
      if (error) console.error(error);
      throw new DOMException("Payment canceled", "AbortError");
    }
    resources.add(resource);
    return resource;
  });
  try {
    return await Promise.race([created, new Promise((_, reject) => {
      cancel = () => { expired = true; reject(new DOMException("Payment canceled", "AbortError")); };
      initializing.add(cancel);
      timer = setTimeout(() => { expired = true; reject(new Error("Payment SDK initialization timed out")); }, 20_000);
    })]);
  } finally { clearTimeout(timer); initializing.delete(cancel); }
}
function dispose() {
  if (disposed) return;
  disposed = true;
  const cleanupErrors = [];
  for (const cancel of initializing) cancel();
  initializing.clear();
  try {
    const cancellation = provider?.cancelTokenization?.();
    if (cancellation?.catch) cancellation.catch(console.error);
    window.popupBridge?.onComplete?.(new DOMException("Payment canceled", "AbortError"));
  } catch (error) { cleanupErrors.push(error); }
  if (window.popupBridge) delete window.popupBridge;
  for (const resource of resources) {
    const error = release(resource);
    if (error) cleanupErrors.push(error);
  }
  resources.clear();
  for (const entry of pending.values()) { clearTimeout(entry.timer); entry.reject(new DOMException("Payment canceled", "AbortError")); }
  pending.clear();
  cashAttempt?.reject(new DOMException("Payment canceled", "AbortError"));
  root.replaceChildren();
  channel?.removeEventListener("message", receive);
  channel?.close();
  window.removeEventListener("message", connect);
  if (cleanupErrors.length) console.error(new AggregateError(cleanupErrors, "Payment SDK cleanup failed"));
}
window.addEventListener("pagehide", dispose, { once: true });
const stripeConfirmations = new Set(["confirmCardSetup", "confirmCardPayment", "confirmGiropayPayment", "confirmSofortPayment", "confirmP24Payment", "confirmBancontactPayment", "confirmEpsPayment", "confirmIdealPayment", "confirmSepaDebitPayment", "confirmPixPayment"]);
const allowed = new Set(["stripe.init", "stripe.card.mount", "stripe.card.token", "stripe.method.create", ...[...stripeConfirmations].map((name) => `stripe.${name}`), "enrollment.mount", "enrollment.authorize", "paypal.callback"]);
function mountCard(payload) {
  if (element) throw new Error("Card element already mounted");
  const { labels, placeholders, errors } = payload;
  elements = stripe.elements();
  const grid = document.createElement("div");
  grid.style.cssText = "display:grid;grid-template-columns:1fr 1fr;gap:16px";
  const fields = [["number", "cardNumber"], ["expiry", "cardExpiry"], ["cvc", "cardCvc"]].map(([name, type]) => {
    const row = document.createElement("div"), label = document.createElement("div"), input = document.createElement("div"), error = document.createElement("div");
    if (name === "number") row.style.gridColumn = "1 / -1";
    label.textContent = labels[name];
    label.style.cssText = "margin-bottom:8px;font-weight:500";
    input.style.cssText = "padding:12px;border:1px solid #c4c6cc;border-radius:8px";
    error.style.cssText = "margin-top:4px;color:#c0232c;font-size:12px";
    error.setAttribute("role", "alert");
    row.append(label, input, error);
    grid.append(row);
    const field = { complete: false, touched: false };
    const stripeField = elements.create(type, { placeholder: placeholders[name], disableLink: name === "number" ? false : undefined });
    stripeField.on("change", (event) => {
      field.complete = event.complete === true;
      field.touched ||= !event.empty;
      error.textContent = event.empty ? field.touched ? errors[name === "number" ? "empty" : name] : "" : event.error ? errors[name] : "";
      send({ kind: "card", complete: fields.every((row) => row.complete) });
    });
    resources.add(stripeField);
    stripeField.mount(input);
    if (name === "number") element = stripeField;
    return field;
  });
  root.append(grid);
}
async function mountEnrollment(payload) {
  if (method !== undefined) throw new Error("Payment provider already initialized");
  method = payload.method;
  if (sdk === "stripe") {
    if (![5, 15, 16, 20, 99].includes(method) || !stripe) throw new Error("Invalid Stripe enrollment");
    secret = payload.clientSecret;
    elements = stripe.elements(secret ? { clientSecret: secret, paymentMethodCreation: "manual", locale: payload.locale } : undefined);
    const type = method === 5 ? "p24Bank" : method === 15 ? "epsBank" : method === 16 ? "idealBank" : "payment";
    element = elements.create(type, type === "payment" ? { paymentMethodOrder: method === 20 ? ["pix"] : ["card"], fields: { billingDetails: { address: "never", name: "never", email: "never" } } } : undefined);
    resources.add(element);
    element.on("change", (event) => {
      complete = event.complete === true;
      if (typeof event.value === "string") bank = event.value;
      else selectedType = event.value?.type;
    });
    element.mount(root);
  } else if (sdk === "braintree") {
    if (method !== 2 && method !== 11) throw new Error("Invalid Braintree enrollment");
    await Promise.all([load("https://js.braintreegateway.com/web/3.112.1/js/client.min.js"), load(`https://js.braintreegateway.com/web/3.112.1/js/${method === 2 ? "paypal" : "venmo"}.min.js`)]);
    alive();
    client = await boundedProvider(window.braintree.client.create({ authorization: "production_ktzp8hfp_49pp2rp4phym7387" }));
    alive();
    if (method === 11) provider = await boundedProvider(window.braintree.venmo.create({ client, allowDesktop: true, ...(payload.venmoWebLogin === true ? { allowDesktopWebLogin: true } : {}), paymentMethodUsage: "multi_use" }));
  } else if (sdk === "adyen") {
    if (method !== 17) throw new Error("Invalid Adyen enrollment");
    await load("https://checkoutshopper-live.adyen.com/checkoutshopper/sdk/5.51.0/adyen.js");
    alive();
    const style = document.createElement("link");
    style.rel = "stylesheet";
    style.href = "https://checkoutshopper-live.adyen.com/checkoutshopper/sdk/5.51.0/adyen.css";
    document.head.append(style);
    client = await boundedProvider(window.AdyenCheckout({ environment: "live", clientKey: "live_E3OQ33V6GVGTXOVQZEAFQJ6DJIDVG6SY", locale: payload.locale, analytics: { enabled: false }, risk: { enabled: false }, paymentMethodsResponse: payload.paymentMethods }));
    alive();
    component = client.create("cashapp", {
      showPayButton: false, enableStoreDetails: false, storePaymentMethod: true, setStatusAutomatically: false,
      onSubmit(state) {
        if (!cashAttempt || disposed) return;
        if (!state.isValid || state.data.paymentMethod?.type !== "cashapp") { cashAttempt.reject(new Error("Invalid Cash App payment method")); return; }
        cashAttempt.resolve({ token: JSON.stringify(state.data.paymentMethod), account: state.data.paymentMethod.cashtag });
      },
      onError(error) { cashAttempt?.reject(error.name === "CANCEL" ? new DOMException("Payment canceled", "AbortError") : error); },
    });
    if (disposed) { component.unmount(); alive(); }
    resources.add(component);
    component.mount(root);
  } else throw new Error("Unknown payment SDK");
}
async function authorize(payload) {
  if (authorizing) throw new Error("Payment authorization is already active");
  authorizing = true;
  try {
    if (sdk === "stripe") {
      if ([5, 15, 16].includes(method)) {
        if (!bank) throw new Error("Choose a bank");
        return { bank };
      }
      if (!complete || method === 20 && selectedType !== "pix" || method === 99 && !["card", "link", "apple_pay", "google_pay"].includes(selectedType)) throw new Error("Complete the payment details");
      const validation = await elements.submit(); alive();
      if (validation.error) return { error: validation.error };
      if (method === 99) {
        const result = await stripe.confirmSetup({ elements, clientSecret: payload.clientSecret ?? secret, redirect: "if_required", confirmParams: { payment_method_data: { billing_details: payload.billingDetails } } });
        alive();
        return result;
      }
      return await stripe.createPaymentMethod({ elements, params: { billing_details: payload.billingDetails } });
    }
    if (sdk === "adyen") {
      return await new Promise((resolve, reject) => { cashAttempt = { resolve, reject }; component.submit(); });
    }
    if (method === 2) {
      if (typeof payload.returnURL !== "string") throw new Error("Missing PayPal callback");
      const popup = {
        getReturnUrlPrefix: () => `${payload.returnURL}/`,
        open(url) { void main({ operation: "paypal.open", url }).catch((error) => popup.onComplete?.(error)); },
      };
      window.popupBridge = popup;
      try {
        provider = await boundedProvider(window.braintree.paypal.create({ client }));
        alive();
        if (typeof provider._navigateFrameToAuth !== "function") throw new Error("Unsupported PayPal SDK");
        provider._navigateFrameToAuth = async (options) => {
          const urls = provider._formatPaymentResourceData(options);
          try {
            const token = await main({ operation: "paypal.agreement", returnURL: urls.returnUrl, cancelURL: urls.cancelUrl });
            alive();
            provider._frameService.redirect(`https://www.paypal.com/agreements/approve?nolegacy=1&ba_token=${encodeURIComponent(token)}`);
          } catch (error) { provider._frameService.close(); provider._authorizationInProgress = false; throw error; }
        };
        const result = await provider.tokenize({ flow: "vault" });
        alive();
        if (!result.nonce) throw new Error("Missing PayPal authorization");
        const { email, firstName, lastName, shippingAddress, billingAddress = shippingAddress } = result.details ?? {};
        return { token: result.nonce, account: email, address: billingAddress && {
          name: [firstName, lastName].filter(Boolean).join(" "), line_1: billingAddress.line1, line_2: billingAddress.line2, city: billingAddress.city,
          state: billingAddress.state, postal_code: billingAddress.postalCode, country: billingAddress.countryCode } };
      } finally { if (window.popupBridge === popup) delete window.popupBridge; }
    }
    const result = await provider.tokenize(); alive();
    if (!result.nonce) throw new Error("Missing Venmo authorization");
    return { token: result.nonce, account: result.details?.username };
  } finally { authorizing = false; cashAttempt = undefined; }
}
async function execute(operation, payload) {
  alive();
  if (operation === "stripe.init") {
    if (sdk !== "stripe" || stripe || typeof payload.key !== "string") throw new Error("Invalid Stripe initialization");
    await load("https://js.stripe.com/v3/?advancedFraudSignals=false"); alive();
    stripe = window.Stripe(payload.key, { locale: payload.locale });
    return;
  }
  if (operation === "enrollment.mount") return mountEnrollment(payload);
  if (operation === "enrollment.authorize") return authorize(payload);
  if (operation === "paypal.callback") {
    if (sdk !== "braintree" || method !== 2 || !authorizing || !window.popupBridge || typeof payload.path !== "string" || !payload.query || typeof payload.query !== "object") throw new Error("Invalid PayPal callback");
    window.popupBridge.onComplete?.(null, { path: payload.path, queryItems: payload.query });
    return;
  }
  if (sdk !== "stripe" || !stripe) throw new Error("Stripe is not initialized");
  if (operation === "stripe.card.mount") return mountCard(payload);
  if (operation === "stripe.card.token") return stripe.createToken(element, { name: payload.name });
  if (operation === "stripe.method.create") return stripe.createPaymentMethod(payload);
  const confirmation = operation.slice("stripe.".length);
  if (!stripeConfirmations.has(confirmation) || !Array.isArray(payload) || typeof payload[0] !== "string") throw new Error("Invalid payment confirmation");
  return stripe[confirmation](...payload);
}
function receive(event) {
  const data = event.data;
  if (disposed || !data || typeof data !== "object" || data.namespace !== namespace || data.lease !== lease) return;
  if (data.kind === "response" && Number.isSafeInteger(data.id)) {
    const entry = pending.get(data.id);
    if (!entry || typeof data.ok !== "boolean") return;
    pending.delete(data.id); clearTimeout(entry.timer);
    if (data.ok) entry.resolve(data.value);
    else entry.reject(new Error(typeof data.error?.message === "string" ? data.error.message : "Payment request failed"));
    return;
  }
  if (data.kind !== "command" || !Number.isSafeInteger(data.id) || data.id !== parentSequence + 1 || !allowed.has(data.operation)) return;
  parentSequence = data.id;
  void execute(data.operation, data.payload).then((value) => send({ kind: "result", id: data.id, ok: true, value })).catch((error) => send({ kind: "result", id: data.id, ok: false, error: failure(error) }));
}
function connect(event) {
  const data = event.data;
  if (disposed || channel || event.source !== parent || event.origin !== parentOrigin || event.ports?.length !== 1 ||
    !data || typeof data !== "object" || data.namespace !== namespace || data.lease !== lease || data.kind !== "connect") return;
  channel = event.ports[0];
  window.removeEventListener("message", connect);
  channel.addEventListener("message", receive);
  channel.start();
  send({ kind: "ready", id: 0 });
}
window.addEventListener("message", connect);
