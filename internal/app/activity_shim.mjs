export function createActivityShim(frame, origin, reportAudible) {
  let pending, active, earlyNonce;
  let authorized = false, muted = true, audible = false;

  function report(value) {
    if (value === audible) return;
    audible = value;
    reportAudible(value);
  }

  function retire(port) {
    port.onmessage = port.onmessageerror = null;
    port.close();
    if (port === pending) pending = undefined;
    if (port === active) {
      active = undefined;
      report(false);
    }
  }

  function publish() {
    active?.postMessage({ type: 0, state: { muted } });
  }

  function receive(port, data) {
    if (!frame.isConnected || !frame.contentWindow) return retire(port);
    if (data?.type === 1) return retire(port);
    if (pending === port && data?.type === 2) {
      if (active) retire(active);
      active = port;
      pending = undefined;
      publish();
      port.postMessage({ type: 1, keybinds: [] });
    } else if (active === port && data?.type === 0 && typeof data.state?.audible === "boolean") {
      report(data.state.audible);
    }
  }

  function offer(nonce) {
    const guest = frame.contentWindow;
    if (!frame.isConnected || !guest) return;
    if (pending) retire(pending);
    const { port1, port2 } = new MessageChannel();
    pending = port1;
    port1.onmessage = event => receive(port1, event.data);
    port1.onmessageerror = () => retire(port1);
    try {
      guest.postMessage({ discordEmbeddedAppShim: "connection_open", nonce }, origin, [port2]);
    } catch {
      port2.close();
      retire(port1);
    }
  }

  return {
    hello(event) {
      if (!frame.isConnected || !event.source || event.source !== frame.contentWindow || event.origin !== origin || event.ports?.length) return;
      const data = event.data;
      if (data?.discordEmbeddedAppShim !== "hello" || typeof data.nonce !== "string" || !data.nonce || data.nonce.length > 256) return;
      if (authorized) offer(data.nonce);
      else earlyNonce = data.nonce;
    },
    activate() {
      authorized = true;
      if (earlyNonce) offer(earlyNonce);
      earlyNonce = undefined;
    },
    setMuted(value) {
      if (muted === value) return;
      muted = value;
      publish();
    },
    reset() {
      authorized = false;
      earlyNonce = undefined;
      if (pending) retire(pending);
      if (active) retire(active);
    },
  };
}
