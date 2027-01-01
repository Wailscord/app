import { useLayoutEffect, useRef, useState, useSyncExternalStore, type RefObject } from "react";
import { Button, ConfirmModal, DiscoveryCoachmark, Scroller, TabBar, Text } from "@/components/common";
import { useEscapeLayer, useRestoreFocus } from "@/components/common/layer/Layer";
import type { Channel } from "@/discord/types";
import { t } from "@/i18n";
import { EnvelopeIcon, XSmallIcon } from "@/icons";
import { channelPath, getRoute, navigate } from "@/router";
import { getChannel, isSpamRequest, useChannel } from "@/stores";
import { resolveMessageRequest } from "@/stores/actions/requests";
import { applySpamChoice, type SpamChoice } from "@/stores/actions/spamRequest";
import { DiscoveryContent, dismissDiscoveryContent, useDiscoveryContent } from "@/stores/discovery";
import { useLurkingStore } from "@/stores/lurking";
import { confirmRequestAcceptance, restrictedRequest } from "@/stores/requests";
import { usePrivateSidebar } from "@/stores/sidebar";
import { useUserStore } from "@/stores/user";
import { assetURL } from "@/utils/cdn";
import { MessageList } from "@/views/chat/MessageList";
import { useDiscoveryVisibility } from "@/views/discovery";
import { getEffectiveTheme, settingError, subscribeAppearance } from "@/views/settings/prefs";
import { openSettings } from "@/views/settings/store";
import { RequestRow, useRequester } from "./RequestRow";
import { NotSpam, ReportSpam } from "./SpamRequest";
import { useRequestPane } from "./useRequestPane";
import "./messageRequests.css";

type Decision = "accept" | "decline";
interface Action { channel: Channel; decision: Decision; choice?: SpamChoice }

function useDecision(onSuccess: (action: Action) => void) {
  const login = useUserStore((s) => s.authSession);
  const generation = useLurkingStore((s) => s.generation);
  const [prompt, setPrompt] = useState<Action>();
  const [busy, setBusy] = useState<Action>();
  const [failed, setFailed] = useState<Channel>();
  const active = useChannel(prompt?.channel.id);
  const current = useRef(0);
  const cancel = () => { current.current++; setPrompt(undefined); setFailed(undefined); };
  useLayoutEffect(() => {
    cancel();
    return () => { current.current++; };
  }, [generation, login]);
  async function resolve(action: Action) {
    const { channel, decision } = action;
    if (busy || getChannel(channel.id) !== channel || useUserStore.getState().authSession !== login ||
      useLurkingStore.getState().generation !== generation) return;
    if (action !== prompt && (decision === "decline" || confirmRequestAcceptance())) {
      setPrompt(action);
      return;
    }
    const route = getRoute();
    const intent = ++current.current;
    setBusy(action);
    setFailed(undefined);
    try {
      if (action.choice) {
        const active = () => current.current === intent && getRoute() === route && getChannel(channel.id) === channel &&
          useUserStore.getState().authSession === login && useLurkingStore.getState().generation === generation;
        await applySpamChoice(channel.id, action.choice, active);
        if (!active()) return;
      }
      if (await resolveMessageRequest(channel.id, decision, prompt === action) && getRoute() === route &&
        current.current === intent && useLurkingStore.getState().generation === generation) onSuccess(action);
    } catch {
      if (current.current === intent) setFailed(channel);
    } finally {
      setBusy(undefined);
    }
  }
  const overlay = prompt && prompt.channel === active ? <DecisionPrompt action={prompt}
    close={() => setPrompt(undefined)} confirm={() => resolve(prompt)} /> : null;
  return { busy, failed, resolve, overlay, cancel };
}

function DecisionPrompt({ action, close, confirm }: { action: Action; close(): void; confirm(): Promise<void> }) {
  const { user, name } = useRequester(action.channel);
  const spam = isSpamRequest(action.channel), restricted = useUserStore(() => restrictedRequest(action.channel));
  if (action.decision === "accept") return <ConfirmModal title={t("66tnno")} cancelText={t("ETE/oC")} onClose={close} onConfirm={confirm}>
    {t("c/k4SW")}
  </ConfirmModal>;
  return <ConfirmModal title={t("WrQD/Y", { username: name })} variant="danger" confirmText={t(restricted || spam ? "BVN4pL" : "B2nygW")} onClose={close} onConfirm={confirm}>
    {t(spam ? "rIMT+v" : "e7GWjQ")} (@{user?.username ?? name})
  </ConfirmModal>;
}

type Actions = ReturnType<typeof useDecision>;
interface Controls { channel: Channel; actions: Actions }

function RequestActions({ channel, actions, row = false, inert = false }: Controls & { row?: boolean; inert?: boolean }) {
  const restricted = useUserStore(() => restrictedRequest(channel));
  const spam = isSpamRequest(channel);
  const { busy, failed, resolve } = actions;
  const pending = busy?.channel.id === channel.id ? busy.decision : undefined;
  return <>
    <div className="request-actions" data-spaced={row && !spam || undefined} inert={inert}>
      {(!spam || !row) && <Button variant="secondary" size="small" disabled={!!busy} submitting={pending === "decline"}
        onClick={() => void resolve({ channel, decision: "decline" })}>{t(restricted || spam ? "BVN4pL" : "B2nygW")}</Button>}
      <Button size="small" variant={spam && row ? "secondary" : "brand"} disabled={!!busy} submitting={pending === "accept"}
        onClick={() => void resolve({ channel, decision: "accept" })}>{t(spam ? "vicfl6" : row || restricted ? "Kz8Pwr" : "MMlhsr")}</Button>
      {spam && row && <ReportSpam channel={channel} disabled={!!busy} />}
    </div>
    {failed?.id === channel.id && <Text color="text-feedback-critical" role="alert">{t(spam ? row ? "pIQ3h4" : "a2j0hv" : "EDYbS+")}</Text>}
  </>;
}

function RequestFooter({ channel, actions }: Controls) {
  const restricted = useUserStore(() => restrictedRequest(channel));
  return <section className="request-preview">
    <p>{t(restricted ? "YQ0uUE" : isSpamRequest(channel) ? "gp+Ytz" : "IfDixo")}</p>
    <RequestActions channel={channel} actions={actions} />
  </section>;
}

export function RequestControls({ channel }: { channel: Channel }) {
  const actions = useDecision(({ decision }) => {
    if (decision === "decline") navigate("/message-requests", { replace: true });
  });
  return <><RequestFooter channel={channel} actions={actions} />{actions.overlay}</>;
}

function RequestPane({ channel, actions, close }: Controls & { close(): void }) {
  const { name } = useRequester(channel);
  const root = useRef<HTMLElement>(null);
  useRestoreFocus(root);
  useEscapeLayer(close);
  useLayoutEffect(() => root.current?.focus({ preventScroll: true }), []);
  return <aside className="request-pane" tabIndex={-1} aria-label={name} ref={root}>
    <header className="request-header" aria-label={t("BIYAqa")}>
      <h2>{name}</h2>
      <button type="button" className="wc-focus-ring" onClick={close} aria-label={t("cpT0Cq")} title={t("cpT0Cq")}><XSmallIcon /></button>
    </header>
    {isSpamRequest(channel) && <NotSpam channel={channel} disabled={!!actions.busy}
      onAccept={(choice) => void actions.resolve({ channel, decision: "accept", choice })} />}
    <MessageList channelId={channel.id} guildId={null} />
    <RequestFooter channel={channel} actions={actions} />
  </aside>;
}

function RequestsCoachmark({ target }: { target: RefObject<HTMLElement | null> }) {
  const id = DiscoveryContent.MESSAGE_REQUEST_SETTINGS_COACH_MARK;
  const quiet = useDiscoveryVisibility(true);
  const shown = useDiscoveryContent(id, quiet);
  const restricted = useUserStore(confirmRequestAcceptance);
  const dismiss = () => { void dismissDiscoveryContent(id).catch(settingError); };
  return <DiscoveryCoachmark shown={shown} target={target} position="bottom" title={t("hRT8tc")} body={t(restricted ? "apPgJG" : "8JWods")} onClose={dismiss}
    actions={restricted ? <Button onClick={dismiss}>{t("LNoAQW")}</Button> : <>
      <Button onClick={() => { openSettings("messaging-permissions"); dismiss(); }}>{t("JN6EOJ")}</Button>
      <Button variant="secondary" onClick={dismiss}>{t("LNoAQW")}</Button>
    </>} />;
}

function RequestHeader({ tab, spamCount, switchTab }: { tab: string; spamCount: number; switchTab(value: string): void }) {
  const title = useRef<HTMLHeadingElement>(null);
  return <header className="request-header">
    <EnvelopeIcon size="refresh_sm" aria-hidden />
    <h1 ref={title}>{t("e7GWjQ")}</h1>
    <RequestsCoachmark target={title} />
    <TabBar type="top-pill" look="themed" selected={tab} onSelect={switchTab} aria-label={t("e7GWjQ")} items={[
      { id: "requests", label: t("7RFcXZ") },
      { id: "spam", label: spamCount ? t("5jtrlZ", { count: spamCount }) : t("ulKXHp") },
    ]} />
  </header>;
}

function NoRequests({ spam }: { spam: boolean }) {
  const light = useSyncExternalStore(subscribeAppearance, getEffectiveTheme, () => "dark") === "light";
  return <div className="request-empty"><img width={415} height={200} alt="" src={assetURL(light ? "a09cfd7678b20f8c.svg" : "4e11cf8e80a816c6.svg")} />
    <Text color="text-subtle">{t(spam ? "hasFPQ" : "SXrqTf")}</Text></div>;
}

function Inbox() {
  const { requests } = usePrivateSidebar();
  const [tab, setTab] = useState("requests");
  const [selected, setSelected] = useState<string>();
  const spam = tab === "spam";
  const visible = requests.filter((c) => isSpamRequest(c) === spam);
  const spamCount = spam ? visible.length : requests.length - visible.length;
  const selectedChannel = selected && requests.find((c) => c.id === selected);
  const pane = useRequestPane(!!selectedChannel);
  const [initial] = useState(() => ({ spam: spamCount, requests: requests.length - spamCount }));
  const actions = useDecision(({ channel, decision }) => {
    setSelected(undefined);
    const single = isSpamRequest(channel) ? initial.spam <= 1 && spamCount === 1
      : initial.requests <= 1 && requests.length - spamCount === 1;
    if (decision === "accept" && single) navigate(channelPath(null, channel.id));
  });
  const select = (id?: string) => {
    actions.cancel();
    setSelected(id);
  };
  useLayoutEffect(() => { if (selected && !selectedChannel) setSelected(undefined); }, [selected, selectedChannel]);
  return <div className="request-page" ref={pane.ref}>
    <div className="shell-requests">
      <RequestHeader tab={tab} spamCount={spamCount} switchTab={(value) => { actions.cancel(); setTab(value); }} />
      <Scroller className="request-list" key={tab}>
        {visible.length ? <h2>{t(spam ? "C79Edh" : "rA4iWY", { count: visible.length })}</h2>
          : <NoRequests spam={spam} />}
        {visible.map((channel) => <RequestRow key={channel.id} channel={channel} selected={selected === channel.id} onOpen={() => select(channel.id)}>
          <RequestActions channel={channel} actions={actions} row inert={pane.floating} />
        </RequestRow>)}
      </Scroller>
    </div>
    {selectedChannel && <div className="request-dock" data-floating={pane.floating} style={{ width: pane.width }}>
      {pane.separator && <div role="separator" tabIndex={0} className="request-handle wc-focus-ring" aria-label={t("e7GWjQ")} aria-orientation="vertical" {...pane.separator} />}
      <RequestPane key={selectedChannel.id} channel={selectedChannel} actions={actions} close={() => select()} />
    </div>}
    {actions.overlay}
  </div>;
}

export function MessageRequests() {
  const generation = useLurkingStore((s) => s.generation);
  return <Inbox key={generation} />;
}
