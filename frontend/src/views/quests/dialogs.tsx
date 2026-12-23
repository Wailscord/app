import { useEffect, useRef, useState, type ReactNode } from "react";
import { Button, Clickable, Modal, Spinner, Text, Tooltip } from "@/components/common";
import { t, tx } from "@/i18n";
import { CheckmarkLargeBoldIcon, CircleInformationIcon, ConnectionFineIcon, ConnectionUnknownIcon, GameControllerIcon, GlobeEarthIcon, RefreshIcon, ScreenIcon, ServerIcon, UserIcon, WarningIcon } from "@/icons";
import { QRCode } from "@/screens/Login/QRCode";
import { maskContact, resendVerificationEmail } from "@/stores/actions/account";
import { useLurkingStore } from "@/stores/lurking";
import { useQuestStore } from "@/stores/quests";
import { getCurrentUserId, useCurrentUser } from "@/stores/user";
import { assetURL } from "@/utils/cdn";
import { openModal } from "@/views/menus/shared";
import { useProto } from "@/views/settings/prefs";
import { openSettings } from "@/views/settings/store";
import { hidePersonalInformation, useStreamerMode } from "@/views/settings/streamerMode";
import { questThemedAsset, type Quest } from "./data";
import { helpArticle } from "./instructions";
import { useQuestTheme, useNow } from "./QuestParts";
import { useConsoleQuest } from "./console";
import { QuestContent, clockTime, isVideoQuest, type QuestSurface } from "./state";
import "./questModals.css";

function SessionBound({ close, children }: { close: () => void; children: ReactNode }) {
  const account = useCurrentUser()?.id, generation = useLurkingStore((state) => state.generation);
  const started = useRef({ account, generation });
  const stale = started.current.account !== account || started.current.generation !== generation;
  useEffect(() => { if (stale) close(); }, [stale, close]);
  return stale ? null : children;
}
export function openQuestModal(render: (close: () => void) => ReactNode) {
  if (getCurrentUserId()) openModal((close) => <SessionBound close={close}>{render(close)}</SessionBound>);
}
export function useQuest(initial: Quest): Quest {
  return useQuestStore((state) => state.quests.get(initial.id)) ?? initial;
}

export function openSuspendedDialog() {
  openQuestModal((close) => <Modal size="small" title={t("WfwodX")} onClose={close}
    footer={<Button onClick={() => { close(); openSettings("account-standing"); }}>{t("hvVgAZ")}</Button>}>
    <Text variant="body-md/normal">{t("I27WXW")}</Text>
  </Modal>);
}

function BlockedDialog({ onClose }: { onClose: () => void }) {
  const until = useQuestStore((state) => state.enrollmentBlockedUntil);
  const left = Math.max(0, Math.floor((Date.parse(until ?? "") - useNow(1000)) / 1000)) || 0;
  useEffect(() => { if (until == null) onClose(); }, [until, onClose]);
  const countdownString = `${String(Math.floor(left / 3600)).padStart(2, "0")}:${clockTime(left % 3600)}`;
  return <Modal size="small" title={t("g+02d5")} onClose={onClose} footer={<Button variant="secondary" onClick={onClose}>{t("cpT0Cq")}</Button>}>
    <Text variant="body-md/normal">{t("XEHDT/")}</Text>
    <Text variant="body-md/normal">{t("+5XVH+", { countdownString })}</Text>
  </Modal>;
}
export const openBlockedDialog = () => openQuestModal((close) => <BlockedDialog onClose={close} />);

export function openPhoneDialog(quest: Quest) {
  openQuestModal((close) => <Modal title={t("g3jrBu")} subtitle={t("bBTjR9")} onClose={close}>
    <div className="quest-qr"><QRCode size={200} url={`https://discord.com/quests/${quest.id}?referrer_id=quest_home_qr_code`} /></div>
  </Modal>);
}

export function disclosureTargets(surface: QuestSurface): ("location" | "age" | "activity")[] {
  if (surface === QuestContent.Bar) return ["location", "age", "activity"];
  return surface === QuestContent.ActivityPanel || surface === QuestContent.Embed || surface === QuestContent.LiveStream ? ["activity"] : [];
}
export function disclosureText(quest: Quest, targeted: boolean, contextual: boolean): string {
  const { game_publisher: gamePublisher, game_title: gameTitle } = quest.config.messages, cosponsorName = quest.config.cosponsor_metadata?.name;
  if (!targeted) return t(isVideoQuest(quest) ? "zDHY3s" : "euizJY", { gamePublisher, gameTitle });
  if (contextual) return t("nPg6f1");
  return `${t(cosponsorName ? "DV47Gy" : "Piihy1", { gamePublisher, cosponsorName })} ${t("fEbrT8")}`;
}
const targetRows = { location: [GlobeEarthIcon, "xQSdPv"], age: [UserIcon, "mYt7hQ"], activity: [GameControllerIcon, "XAsWxQ"], servers: [ServerIcon, "2bL0wT"] } as const;
function Disclosure({ quest, surface, onClose }: { quest: Quest; surface: QuestSurface; onClose: () => void }) {
  const [contextual] = useProto(["privacy", "dropsOptedOut"], false), targets = disclosureTargets(surface);
  const rows = targets.length && contextual ? ["servers"] as const : targets;
  return <Modal size="small" title={t("GcsZKJ")} onClose={onClose} footer={<Button onClick={onClose}>{t("cpT0Cq")}</Button>}>
    <Text variant="body-sm/medium">{disclosureText(quest, targets.length > 0, contextual)}</Text>
    {rows.length > 0 && <ul className="quest-disclosure-list">{rows.map((row) => {
      const [Icon, label] = targetRows[row];
      return <li key={row}><Icon size="xs" aria-hidden /><Text variant="body-sm/medium" tag="span">{t(label)}</Text></li>;
    })}</ul>}
    <Text variant="body-xs/medium" color="text-muted">{tx("tzq9Wa", { privacySettingsUrl: helpArticle("22225542459415") })}</Text>
  </Modal>;
}
export const openDisclosure = (quest: Quest, surface: QuestSurface) =>
  openQuestModal((close) => <Disclosure quest={quest} surface={surface} onClose={close} />);

function VerifyDialog({ onClose }: { onClose: () => void }) {
  const user = useCurrentUser(), hidden = useStreamerMode(hidePersonalInformation);
  const [state, setState] = useState<"busy" | "sent" | "failed">("busy");
  const account = user?.id, email = user?.email, asked = useRef(false);
  useEffect(() => {
    if (!account || !email || asked.current) return;
    asked.current = true;
    resendVerificationEmail(account).then(() => setState("sent"), () => setState("failed"));
  }, [account, email]);
  const close = <Button variant="secondary" onClick={onClose}>{t("cpT0Cq")}</Button>;
  if (!email) return <Modal size="small" title={t("c8eASM")} onClose={onClose}
    footer={<>{close}<Button onClick={() => { onClose(); openSettings("account"); }}>{t("ldCE/p")}</Button></>} />;
  if (state === "busy") return <Modal size="small" aria-label={t("c8eASM")} onClose={onClose}><Spinner /></Modal>;
  return <Modal size="small" title={t("c8eASM")} onClose={onClose} footer={close}
    subtitle={state === "failed" ? t("vjying") : tx("qP5xYc", { emailAddress: hidden ? t("0n2u0k") : maskContact("email", email), $link: (children, key) => <b key={key}>{children}</b> })}>
    <img className="quest-verify-art" src={assetURL("902087e396aa9987.svg")} alt="" />
    {state === "sent" && <div className="quest-verify-hint" role="status"><CircleInformationIcon size="xs" color="currentColor" /><Text variant="body-sm/normal">{t("yb7itQ")}</Text></div>}
  </Modal>;
}
export const openVerifyDialog = () => openQuestModal((close) => <VerifyDialog onClose={close} />);

export interface Step { content: ReactNode; done: boolean }
export function QuestSteps({ heading, steps, children }: { heading: string; steps: Step[]; children?: ReactNode }) {
  const current = steps.findIndex((step) => !step.done);
  return <section className="quest-steps">
    <Text tag="h3" variant="body-xs/semibold" color="text-strong">{heading}</Text>
    <ol>{steps.map(({ content, done }, index) => <li key={index} data-state={done ? "done" : index === current ? "current" : undefined} aria-current={index === current ? "step" : undefined}>
      <span className="quest-step-mark">{done && <CheckmarkLargeBoldIcon aria-hidden />}</span>
      <Text tag="div" variant="body-xs/medium" color={index === current ? "text-default" : "text-muted"}>{content}</Text>
    </li>)}</ol>
    {children}
  </section>;
}

function ConnectionHelper({ quest: initial, refreshOnOpen, onClose }: { quest: Quest; refreshOnOpen: boolean; onClose: () => void }) {
  const quest = useQuest(initial), theme = useQuestTheme(), { running, hints, starting, start, howTo } = useConsoleQuest(quest);
  const opened = useRef(false);
  useEffect(() => {
    if (!refreshOnOpen || opened.current) return;
    opened.current = true;
    void start();
  }, [refreshOnOpen, start]);
  const errors = running ? [] : hints.filter((hint) => hint.connected_account_type === "xbox" || hint.connected_account_type === "playstation");
  const { game_title: game } = quest.config.messages, tile = questThemedAsset(quest.id, quest.config.assets, "game_tile", theme);
  return <Modal title={t("W5lmKt")} subtitle={howTo} onClose={onClose} footer={<>
    <Button variant="secondary" onClick={() => { onClose(); openSettings("connections"); }}>{t("qiS+xj")}</Button>
    <Button onClick={onClose}>{t("cpT0Cq")}</Button>
  </>}>
    <div className="quest-helper-heading"><Text variant="body-sm/medium">{t("+/hZM/")}</Text>
      <Clickable disabled={starting} onClick={() => void start()}><RefreshIcon size="xs" className={starting ? "quest-spin" : undefined} aria-hidden /><Text tag="span" variant="body-sm/medium" color="none">{t("wzzjk9")}</Text></Clickable>
    </div>
    <div className="quest-helper-row"><header><ScreenIcon size="sm" /><Text variant="body-sm/medium">{t("br3uIi")}</Text><ConnectionFineIcon size="sm" color="var(--text-feedback-positive)" /></header></div>
    <div className="quest-helper-row"><header><GameControllerIcon size="sm" /><Text variant="body-sm/medium">{t("XF4wuA")}</Text>
      {running && tile && <Tooltip text={`${game}\n${t("STpNEC")}`}><img src={tile} alt={game} width={16} height={16} /></Tooltip>}
      {errors.length ? <ConnectionUnknownIcon size="sm" color="var(--text-feedback-critical)" /> : <ConnectionFineIcon size="sm" color="var(--text-feedback-positive)" />}</header>
      {errors.map((hint, index) => <div key={index} role="status"><WarningIcon size="sm" color="var(--text-feedback-critical)" /><Text variant="body-xs/medium" color="text-muted">{hint.message}</Text></div>)}
    </div>
  </Modal>;
}
export const openConnectionHelper = (quest: Quest, refreshOnOpen = false) =>
  openQuestModal((close) => <ConnectionHelper quest={quest} refreshOnOpen={refreshOnOpen} onClose={close} />);
