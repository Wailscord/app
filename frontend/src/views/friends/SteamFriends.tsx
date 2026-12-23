import { useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { Browser } from "@wailsio/runtime";
import { Button, Checkbox, Modal, Spinner, Text, cx } from "@/components/common";
import { ChevronSmallRightIcon, ClydeIcon, SteamNeutralIcon } from "@/icons";
import { t } from "@/i18n";
import { isMock } from "@/platform/native";
import { steamAccounts, steamAvailable, steamFriendExperiment, steamSession, type SteamAccount } from "@/stores/actions/steamFriends";
import { onDispatch } from "@/stores/dispatcher";
import { useExperimentBucket } from "@/stores/experiments";
import { useLurkingStore } from "@/stores/lurking";
import { useCurrentUser } from "@/stores/user";
import { assetURL } from "@/utils/cdn";
import { ProviderMark } from "@/views/connections/ProviderMark";
import { getEffectiveTheme, subscribeAppearance } from "@/views/settings/prefs";
import { hidePersonalInformation, useStreamerMode } from "@/views/settings/streamerMode";
import { SteamResults } from "./SteamResults";
import { openSteamSearch, useSteamSearch, type SteamSearch } from "./useSteamSearch";
import "./steamFriends.css";

const messages = {
  intro: ["58irhM", "uAokJy"], link_failed: ["58irhM", "uAokJy"], linking: ["QzSq6z", "rj5OyB"], loading: ["KRiQCD", "4rR1sH"],
  saved: ["qnDz2l", "VVdl9I"], saved_failed: ["7w5Kmm", "A/MeT6"], synced: ["qnDz2l", "G+il9Q"], zero: ["aR4B1d", "5e9MdS"],
  private: ["ApvBgn", "qQpO9G"], error: ["7w5Kmm", "tYsYUY"], rate_limited: ["TdobFh", "DFGY2A"],
  exhausted: ["CUrTVb", "pJQaOg"], settings_failed: ["7w5Kmm", "Hpy1gj"],
} as const;

function SteamIntro() {
  const [failed, setFailed] = useState(isMock);
  return <div className="fp-steamIntro" aria-hidden>
    {failed ? <span className="fp-steamDiscord"><ClydeIcon size="custom" width="64%" height="64%" color="white" /></span> :
      <img className="fp-steamDiscord" alt="" src={assetURL("895f83ca258d6dcd.svg")} onError={() => setFailed(true)} />}
    <span className="fp-steamMask"><SteamNeutralIcon size="custom" width="100%" height="100%" /></span>
  </div>;
}

function SteamDialog({ panel, close, stacked }: { panel: SteamSearch; close(): void; stacked: boolean }) {
  const search = useSteamSearch(panel, close);
  const { status, rows, account, single, consent, setConsent } = search;
  const busy = status === "loading" || status === "linking" || status === "saved";
  const intro = status === "intro" || status === "link_failed";
  const retry = status === "private" || status === "error" || status === "settings_failed";
  const configure = single && account.verified && (status === "synced" || retry);
  const [title, body] = status === "results" ? [t("2r/xkl", { count: rows.length }), t("ymZ7E3")] : messages[status].map((key) => t(key));
  const footer = <>
    <Button variant={status === "zero" || (status === "synced" && !configure) ? "brand" : "secondary"} onClick={close}>
      {t(intro || busy ? "3WXr4z" : "lSdbWe")}
    </Button>
    {(intro || status === "synced" && single && !account.verified) && <Button onClick={search.link}>{t("mJZBMU")}</Button>}
    {status === "saved_failed" && <Button onClick={search.retryRead}>{t("lzulc3")}</Button>}
    {configure && <Button disabled={!account.friend_sync && !consent.sync} onClick={search.search}>{t(retry ? "lzulc3" : "K5e6bn")}</Button>}
    {status === "results" && single && account.verified && <Button variant="secondary" onClick={search.review}>{t("K5e6bn")}</Button>}
  </>;
  return <Modal className="fp-steamModal" title={title} subtitle={body} onClosing={panel.abort} onClose={close} footer={footer}>
    <div role="status" aria-live="polite" className="fp-steamState">
      <span className="hiddenVisually">{title}. {body}</span>
      {status === "intro" && <SteamIntro />}
      {status === "link_failed" && <><SteamNeutralIcon size="custom" width={96} height={96} aria-hidden />
        <Text variant="body-sm/normal" color="text-feedback-critical">{t("I8GvNC")}</Text></>}
      {(status === "loading" || status === "saved") && <Spinner aria-hidden />}
      {status === "private" && <div className="fp-steamDetails">
        <Text variant="body-sm/normal" color="text-subtle">{t("npvTTS")}</Text>
        <Button variant="secondary" disabled={isMock} onClick={() => Browser.OpenURL("https://steamcommunity.com/my/edit/settings")}>{t("dagd6w")}</Button>
      </div>}
    </div>
    {configure && (!account.friend_sync || account.visibility !== 1) && <div className="fp-steamConsent">
      <Text variant="body-md/semibold" color="text-strong">{account.name}</Text>
      {!account.friend_sync && <Checkbox checked={consent.sync} onChange={(sync) => setConsent({ ...consent, sync })}>{t("+KCMSi")}</Checkbox>}
      {account.visibility !== 1 && <Checkbox checked={consent.display} onChange={(display) => setConsent({ ...consent, display })}>{t("f7yOAX")}</Checkbox>}
    </div>}
    {status === "results" && <SteamResults panel={panel} rows={rows} account={single ? account : undefined} stacked={stacked} retain={search.retain} />}
  </Modal>;
}

function SteamTile({ label, open }: { label: string; open(): void }) {
  const light = useSyncExternalStore(subscribeAppearance, getEffectiveTheme, () => "dark") === "light";
  return <button className="fp-discover" onClick={open}>
    <span className="fp-discoverIcon fp-steamIcon"><ProviderMark provider="steam" size={24} light={light} /></span>
    <Text variant="body-md/medium" color="text-strong">{label}</Text>
    <ChevronSmallRightIcon size="refresh_sm" color="currentColor" />
  </button>;
}

function OtherPlaces({ children, bucket }: { children: ReactNode; bucket: number }) {
  const heading = useId();
  const [accounts, setAccounts] = useState<SteamAccount[]>();
  const [panel, setPanel] = useState<SteamSearch>();
  const original = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => () => panel?.abort(), [panel]);
  useEffect(() => {
    if (!bucket) return;
    let pending: AbortController | undefined;
    function refresh() {
      if (panel) return;
      pending?.abort();
      const controller = new AbortController();
      pending = controller;
      void steamAccounts(steamSession(controller.signal)).then((list) => {
        if (!controller.signal.aborted) setAccounts(list);
      }, () => { if (!controller.signal.aborted) setAccounts(undefined); });
    }
    refresh();
    const off = onDispatch(({ t }) => {
      if (t === "AUTH_SESSION_CHANGE") { panel?.abort(); setPanel(undefined); setAccounts(undefined); refresh(); }
      if (t === "USER_CONNECTIONS_UPDATE") refresh();
    });
    window.addEventListener("focus", refresh);
    return () => { pending?.abort(); off(); window.removeEventListener("focus", refresh); };
  }, [bucket, panel]);
  const open = () => {
    if (!accounts || panel) return;
    original.current = document.activeElement as HTMLElement | null;
    setPanel(openSteamSearch(accounts));
  };
  const close = () => {
    panel?.abort();
    setPanel(undefined);
    const target = original.current;
    if (target?.isConnected) target.focus();
    else document.querySelector<HTMLInputElement>(".fp-addForm input")?.focus();
  };
  const tile = accounts && (bucket === 1 || bucket === 2);
  const label = t(accounts?.length ? "zz9c/f" : "mJZBMU");
  return <>
    {bucket === 3 && accounts?.length === 0 && <section className="fp-steamInline" aria-labelledby={heading}>
      <div><SteamNeutralIcon size="lg" aria-hidden /><Text id={heading} variant="heading-md/semibold" color="text-strong">{t("mGvVi5")}</Text>
        <Button onClick={open}>{label}</Button></div>
    </section>}
    <header className="fp-otherPlaces"><Text variant="heading-lg/semibold" color="text-strong">{t("IuMx1Y")}</Text>
      <Text variant="heading-sm/medium">{t("DwevPs")}</Text></header>
    <div className={cx("fp-discoverContainer", tile && "fp-steamGrid")}>{tile && <SteamTile label={label} open={open} />}{children}</div>
    {panel && <SteamDialog panel={panel} close={close} stacked={bucket === 2} />}
  </>;
}

export function SteamFriends({ children }: { children: ReactNode }) {
  const bucket = useExperimentBucket(steamFriendExperiment);
  const generation = useLurkingStore((s) => s.connected ? s.generation : null);
  const hidden = useStreamerMode(hidePersonalInformation);
  const user = useCurrentUser();
  const mode = generation != null && user && !hidden && steamAvailable(bucket, user.age_verification_status) ? bucket : 0;
  return <OtherPlaces key={`${generation}:${mode}`} bucket={mode}>{children}</OtherPlaces>;
}
