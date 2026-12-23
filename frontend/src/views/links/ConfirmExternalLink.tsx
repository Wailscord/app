import { useEffect, useRef, useState } from "react";
import { Button, Checkbox, Modal, Text } from "@/components/common";
import { applyHooks } from "@/extensions/hooks";
import { t, tx } from "@/i18n";
import { setTrusted, setTrustedProtocol } from "@/markdown/links";
import { getCurrentUserId, useUserStore } from "@/stores/user";
import { isTrustedExternalLink } from "@/utils/externalLinkTrust";
import { isSafeExternalURL, safeURL } from "@/utils/externalURL";
import { checkExternalLinkSecurity } from "@/utils/linkSecurity";
import { openModal } from "@/views/menus/shared";

export function confirmExternalLink(destination: URL, account: string, signal?: AbortSignal): Promise<boolean> {
  return reviewLink(destination, account, signal, true);
}

export async function confirmActivityLink(raw: string, account: string, signal: AbortSignal): Promise<string | null> {
  const destination = safeURL(raw);
  if (!destination || !["http:", "https:"].includes(destination.protocol) || raw.includes("\\") || document.hidden) return null;
  const visibility = new AbortController();
  const active = AbortSignal.any([signal, visibility.signal]);
  const hide = () => { if (document.hidden) visibility.abort(); };
  document.addEventListener("visibilitychange", hide);
  try {
    return await reviewLink(destination, account, active, false) && !active.aborted && !document.hidden ? destination.href : null;
  } finally { document.removeEventListener("visibilitychange", hide); }
}

async function reviewLink(destination: URL, account: string, signal: AbortSignal | undefined, allowTrust: boolean): Promise<boolean> {
  if (!account || getCurrentUserId() !== account || signal?.aborted || destination.username || destination.password || !isSafeExternalURL(destination)) return false;
  const security = await checkExternalLinkSecurity(destination, signal);
  if (getCurrentUserId() !== account || signal?.aborted || security === "cancel") return false;
  if (allowTrust && (security === "confirmed" || isTrustedExternalLink(destination, account) ||
    !applyHooks("link.confirm", true, { url: destination.href }))) return true;
  return new Promise<boolean>((resolve) => {
    let close: (() => void) | undefined, unsubscribe: (() => void) | undefined, settled = false;
    function finish(confirmed: boolean, remember = false) {
      if (settled) return;
      settled = true;
      signal?.removeEventListener("abort", cancel);
      unsubscribe?.();
      close?.();
      const accepted = confirmed && !signal?.aborted && getCurrentUserId() === account;
      if (accepted && allowTrust && remember) {
        if (destination.protocol === "http:" || destination.protocol === "https:") setTrusted(account, destination.origin, true);
        else setTrustedProtocol(account, destination.protocol, true);
      }
      resolve(accepted);
    }
    function cancel() { finish(false); }
    unsubscribe = useUserStore.subscribe(() => { if (getCurrentUserId() !== account) cancel(); });
    close = openModal(() => <ExternalLinkConfirmation destination={destination} allowTrust={allowTrust} confirm={(remember) => finish(true, remember)} cancel={cancel} />);
    signal?.addEventListener("abort", cancel, { once: true });
    if (signal?.aborted || getCurrentUserId() !== account) cancel();
  });
}

function ExternalLinkConfirmation({ destination, allowTrust, confirm, cancel }: {
  destination: URL; allowTrust: boolean; confirm(remember: boolean): void; cancel(): void;
}) {
  const [remember, setRemember] = useState(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      queueMicrotask(() => { if (!mounted.current) cancel(); });
    };
  }, [cancel]);
  const isProtocol = destination.protocol !== "http:" && destination.protocol !== "https:";
  const authorityPrefix = destination.href.slice(destination.protocol.length, destination.protocol.length + 2) === "//" ? "//" : "";
  const rest = destination.href.replace(`${destination.protocol}${authorityPrefix}${destination.hostname}`, "");
  return <Modal title={t("3w1QGl")} size="medium" paddingSize="lg" onClose={cancel} onClosing={cancel} footer={<>
    <Button variant="secondary" onClick={cancel}>{t("/g10LC")}</Button>
    <Button onClick={() => { if (mounted.current) confirm(remember); }}>{t(isProtocol ? "COq6kk" : "NcJfJG")}</Button>
  </>}>
    <Text variant="body-md/normal">{isProtocol ? tx("aCYv1z") : t("soRxRe")}</Text>
    <div className="contentLinkPrompt">
      <div className="contentLinkTarget" dir="ltr">
        <Text tag="span" variant={isProtocol ? "body-md/semibold" : "body-md/normal"} color={isProtocol ? "text-default" : "text-muted"}>{destination.protocol}{authorityPrefix}</Text>
        <Text tag="span" variant={isProtocol ? "body-md/normal" : "body-md/semibold"} color={isProtocol ? "text-muted" : "text-default"}>{destination.hostname}</Text>
        <Text tag="span" variant="body-md/normal" color="text-muted">{rest}</Text>
      </div>
      {allowTrust && <Checkbox checked={remember} onChange={setRemember}>{isProtocol ? tx("haA+Xw", { protocol: destination.protocol.replace(":", "") }) : tx("ZgXDsI", { domain: destination.hostname })}</Checkbox>}
    </div>
  </Modal>;
}
