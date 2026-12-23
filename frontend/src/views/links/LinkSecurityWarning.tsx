import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Button, Text } from "@/components/common";
import { IllustratedModal } from "@/components/common/IllustratedModal";
import { t, tx, useLocale } from "@/i18n";
import { openModal } from "@/views/menus/shared";
import "./linkSecurityWarning.css";

function LinkSecurityWarning({ url, cancel, approve }: { url?: URL; cancel(): void; approve(): void }) {
  useLocale();
  const mounted = useRef(true), actions = useRef<HTMLDivElement>(null);
  const [stackActions, setStackActions] = useState(false);
  useLayoutEffect(() => {
    const group = actions.current;
    if (!group) return;
    const measure = () => {
      if (Array.from(group.querySelectorAll<HTMLElement>("[data-mana-component=\"button\"] [data-text-variant]"))
        .some((label) => label.scrollWidth > label.clientWidth)) setStackActions(true);
    };
    const observer = new MutationObserver(measure);
    measure();
    observer.observe(group, { childList: true, subtree: true, characterData: true });
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      queueMicrotask(() => { if (!mounted.current) cancel(); });
    };
  }, [cancel]);
  const blocked = url != null;
  const title = t(blocked ? "2B3wj8" : "XtDo9Z");
  return <IllustratedModal title={title} subtitle={blocked ? tx("jnHyYU") : t("L9yFko")}
    graphic={blocked ? "https://cdn.discordapp.com/assets/content/971d3a140aa11a3830346a83266ea28b2f4e586e9b4f02eed4315538f6a9ebbe.svg"
      : "https://cdn.discordapp.com/assets/content/40db7db5eefbabf36afe02e04e420d2306c57a91a34bebb7da82ca6bee9a8b2a.svg"}
    className={`linkSecurityWarning ${blocked ? "linkSecurityWarningBlocked" : "linkSecurityWarningDownload"}`}
    onClose={cancel} onClosing={cancel} footer={<div ref={actions} className={`linkSecurityWarningActions${stackActions ? " linkSecurityWarningActionsStacked" : ""}`}>
      <Button fullWidth autoFocus={!blocked} onClick={cancel}>{t(blocked ? "/g10LC" : "j7Vi2i")}</Button>
      {!blocked && <Button fullWidth variant="secondary" onClick={() => { if (mounted.current) approve(); }}>{t("/bHu89")}</Button>}
    </div>}>
    {url && <div className="linkSecurityWarningBody"><div className="linkSecurityWarningURL scroller-base" dir="ltr">
      <Text tag="span" variant="body-md/normal" color="text-muted">{`${url.protocol}//`}</Text>
      <Text tag="span" variant="body-md/semibold" color="text-default">{url.hostname}</Text>
      <Text tag="span" variant="body-md/normal" color="text-muted">{url.href.replace(`${url.protocol}//${url.hostname}`, "")}</Text>
    </div></div>}
  </IllustratedModal>;
}

function openSecurityWarning(url?: URL, signal?: AbortSignal): Promise<boolean> {
  if (signal?.aborted) return Promise.resolve(false);
  return new Promise((resolve) => {
    let close: (() => void) | undefined, settled = false;
    function finish(approved: boolean) {
      if (settled) return;
      settled = true;
      signal?.removeEventListener("abort", cancel);
      close?.();
      resolve(approved);
    }
    const cancel = () => finish(false);
    close = openModal(() => <LinkSecurityWarning url={url} cancel={cancel} approve={() => finish(true)} />);
    signal?.addEventListener("abort", cancel, { once: true });
    if (signal?.aborted) cancel();
  });
}

export async function showBlockedLinkWarning(url: URL, signal?: AbortSignal): Promise<void> {
  await openSecurityWarning(url, signal);
}

export function confirmDangerousDownload(signal?: AbortSignal): Promise<boolean> {
  return openSecurityWarning(undefined, signal);
}
