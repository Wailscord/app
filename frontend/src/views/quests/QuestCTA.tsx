import { useEffect, useState, type ReactElement } from "react";
import { Button, ContextMenu, Popout, type ButtonProps, type MenuEntry } from "@/components/common";
import { t } from "@/i18n";
import { BrowserLinkIcon, CheckmarkSmallBoldIcon, ChevronSmallDownIcon, ChevronSmallUpIcon, CloudIcon, ConnectionFineIcon, ConnectionUnknownIcon,
  ExperimentalGameControllerLinkIcon, GameControllerIcon, LinkExternalSmallIcon, MobilePhoneIcon, PlaystationNeutralIcon, RefreshIcon, ServerIcon, XboxNeutralIcon } from "@/icons";
import { navigate } from "@/router";
import { selectQuestPlatform, useQuestStore } from "@/stores/quests";
import { useExperimentBucket } from "@/stores/experiments";
import { chooseConsole } from "./ConsoleChoice";
import { connectConsole, hintProvider, useConsoleQuest, type ConsoleProvider } from "./console";
import type { Quest } from "./data";
import { openConnectionHelper, openSuspendedDialog } from "./dialogs";
import { EligibleGames } from "./EligibleGames";
import { monthDay } from "./instructions";
import { acceptQuest, questStep, useQuestActivity } from "./launch";
import { useNow } from "./QuestParts";
import { openReward } from "./rewards";
import { openSponsor, sponsorLabel } from "./SplitModal";
import { openConnectAccount, useQuestLink } from "./TaskModals";
import { Feature, QuestContent, Reward, hasFeature, hasReward, hasTask, isActivityQuest, isConsoleQuest, isInGameQuest, isMobileVideoQuest, isMultiGameQuest, isPlayQuest, isServerQuest,
  isVideoQuest, questPlatform, questState, shelfAgainLabel, shelfStartLabel, useTileLayout, watchLabel, type QuestSurface } from "./state";

export type CTAPlace = "tile" | "shelf" | "bar" | "embed" | "panel" | "header";
const surfaces: Record<CTAPlace, QuestSurface> = {
  tile: QuestContent.Home, shelf: QuestContent.Home, bar: QuestContent.Bar, embed: QuestContent.Embed, panel: QuestContent.ActivityPanel, header: QuestContent.LiveStream,
};
export const ctaSurface = (place: CTAPlace) => surfaces[place];

export function actionLabel(quest: Quest, bucket: number, hideDuration: boolean, enrolled: boolean): string {
  if (isServerQuest(quest)) return t("bnuYkB");
  if (enrolled && isMobileVideoQuest(quest)) return t("/cXIc6");
  if (isVideoQuest(quest)) return watchLabel(quest, bucket, hideDuration && !isMobileVideoQuest(quest));
  if (hasTask(quest, "ACHIEVEMENT_IN_ACTIVITY")) return t("CkUzLd");
  if (hasTask(quest, "PLAY_ACTIVITY")) return t(hasFeature(quest, Feature.CloudGaming) ? "+qoymD" : "E4kW5O");
  return t(enrolled ? "9KoPyB" : "kUQLMJ");
}
function useActionLabel(quest: Quest, enrolled: boolean) {
  const bucket = useExperimentBucket("2026-08-vq-remaining-time-truncation"), { duration } = useTileLayout();
  return actionLabel(quest, bucket, duration, enrolled);
}
function actionIcon(quest: Quest, shelf: boolean): ButtonProps["icon"] {
  if (isServerQuest(quest)) return ServerIcon;
  if (shelf) return isMobileVideoQuest(quest) ? MobilePhoneIcon : undefined;
  return isActivityQuest(quest) ? hasFeature(quest, Feature.CloudGaming) ? CloudIcon : GameControllerIcon : undefined;
}

type Common = Pick<ButtonProps, "size" | "fullWidth">;
interface Props { quest: Quest; place: CTAPlace; size?: ButtonProps["size"] }

function Unenrolled({ quest, place, common, onConsoleMenu }: Props & { common: Common; onConsoleMenu?: () => void }) {
  const launch = useQuestActivity(quest), label = useActionLabel(quest, false), busy = useQuestStore((state) => state.busy.has(quest.id));
  const shelf = place === "shelf", surface = surfaces[place];
  let next = questStep(quest, launch, surface);
  if (isInGameQuest(quest) && !shelf) next = undefined;
  else if (shelf && !next && isConsoleQuest(quest)) next = onConsoleMenu;
  else if (shelf && !next && isPlayQuest(quest)) next = () => openSponsor(quest);
  return <Button {...common} submitting={busy} icon={actionIcon(quest, shelf)} onClick={() => void acceptQuest(quest, surface, next)}>{shelf ? shelfStartLabel(quest) : label}</Button>;
}

function InGame({ quest, place, common }: Props & { common: Common }) {
  const { linked } = useQuestLink(quest), shelf = place === "shelf", open = () => openConnectAccount(quest);
  if (linked && place === "bar") return <Button {...common} variant="secondary" onClick={() => openSponsor(quest)}>{sponsorLabel(quest)}</Button>;
  if (linked || shelf) return <Button {...common} onClick={open}>{t("SHZo2x")}</Button>;
  return <Button {...common} icon={ExperimentalGameControllerLinkIcon} onClick={open}>{t("sbdnpw")}</Button>;
}

const consoleNames = { xbox: "CoT7ML", playstation: "fFl4jo" } as const;
const consoleIcons = { xbox: XboxNeutralIcon, playstation: PlaystationNeutralIcon };
function PlayMenu({ quest, common, autoOpen }: { quest: Quest; common: Common; autoOpen: boolean }) {
  const { supported, linked, hints } = useConsoleQuest(quest), platform = useQuestStore((state) => state.platforms.get(quest.id));
  const [open, setOpen] = useState(autoOpen), [chosen, choose] = useState<ConsoleProvider | null>(null);
  useEffect(() => { if (autoOpen) setOpen(true); }, [autoOpen]);
  const console = platform === "CONSOLE" && chosen && linked.has(chosen) ? chosen : null;
  const items: MenuEntry[] = supported.map((provider) => {
    const selected = console === provider, failed = selected && hints.some((hint) => hintProvider(hint) === provider);
    return { type: "item", id: provider, label: linked.has(provider) ? t("LEgD7t", { platform: t(consoleNames[provider]) }) : t("XWSHTb", { platform: t(provider === "xbox" ? "CoT7ML" : "ikuLkv") }),
      icon: selected ? failed ? ConnectionUnknownIcon : ConnectionFineIcon : consoleIcons[provider],
      action: () => { if (!linked.has(provider)) void connectConsole(provider); choose(provider); selectQuestPlatform(quest.id, "CONSOLE"); } };
  });
  items.push({ type: "item", id: "desktop", label: t("LEgD7t", { platform: t("g6Dr44") }), icon: platform === "DESKTOP" ? CheckmarkSmallBoldIcon : BrowserLinkIcon,
    action: () => { choose(null); selectQuestPlatform(quest.id, "DESKTOP"); openSponsor(quest); } });
  if (console) items.push({ type: "separator" }, { type: "item", id: "check-connection", label: t("cdd1iy"), icon: RefreshIcon, action: () => openConnectionHelper(quest, true) });
  return <Popout position="bottom" shouldShow={open} onRequestOpen={() => setOpen(true)} onRequestClose={() => setOpen(false)}
    renderPopout={({ closePopout }) => <ContextMenu inline aria-label={t("TWSB/5")} items={items} onClose={closePopout} />}>
    <Button {...common} icon={open ? ChevronSmallUpIcon : ChevronSmallDownIcon} iconPosition="end">{t("U7cCLU")}</Button>
  </Popout>;
}
function ConsoleTile({ quest, common }: { quest: Quest; common: Common }) {
  const { supported, accounts, linked, running, starting, start } = useConsoleQuest(quest), chosen = useQuestStore((state) => state.platforms.get(quest.id));
  if (running || questPlatform(quest, chosen) === "DESKTOP") return <Accepted common={common} />;
  if (accounts && !linked.size) return <Button {...common} variant="secondary" onClick={() => chooseConsole(supported)}>{t("Cfye4v")}</Button>;
  return <Button {...common} variant="secondary" disabled={!accounts} submitting={starting} onClick={() => void start()}>{t("nPThNb")}</Button>;
}
const Accepted = ({ common }: { common: Common }) => <Button {...common} variant="secondary" disabled>{t("9KoPyB")}</Button>;

function Enrolled({ quest, place, common, consoleMenu }: Props & { common: Common; consoleMenu: boolean }) {
  const launch = useQuestActivity(quest), label = useActionLabel(quest, true), started = questState(quest) === "incomplete";
  if (isInGameQuest(quest)) return <InGame quest={quest} place={place} common={common} />;
  if (place === "shelf" && isPlayQuest(quest)) return isConsoleQuest(quest) ? <PlayMenu quest={quest} common={common} autoOpen={consoleMenu} />
    : <Button {...common} icon={LinkExternalSmallIcon} iconPosition="end" onClick={() => openSponsor(quest)}>{t("U7cCLU")}</Button>;
  if (place === "tile" && isConsoleQuest(quest)) return <ConsoleTile quest={quest} common={common} />;
  if (place === "bar" && isMultiGameQuest(quest) && !started) return <EligibleGames quest={quest}><Button {...common} variant="secondary">{t("93PTEs")}</Button></EligibleGames>;
  const step = questStep(quest, launch, surfaces[place]);
  if (!step) return <Accepted common={common} />;
  return <Button {...common} icon={actionIcon(quest, place === "shelf")} onClick={step}>{place === "shelf" ? shelfStartLabel(quest) : label}</Button>;
}

function Claim({ quest, place, common }: Props & { common: Common }) {
  const busy = useQuestStore((state) => state.busy.has(quest.id));
  return <Button {...common} submitting={busy} onClick={() => {
    if (place !== "tile" && place !== "shelf") navigate("/quest-home");
    openReward(quest, surfaces[place]);
  }}>{t("cfY4PE")}</Button>;
}
function Claimed({ quest, place, common }: Props & { common: Common }) {
  const launch = useQuestActivity(quest), again = questStep(quest, launch, surfaces[place]);
  if (place === "shelf") return <Button {...common} disabled={!again} onClick={again}>{shelfAgainLabel(quest)}</Button>;
  return <Button {...common} onClick={() => openReward(quest, surfaces[place])}>{t(hasReward(quest, Reward.Code) ? "bAGFz3" : "vTgCWx")}</Button>;
}

export function QuestCTA(props: Props): ReactElement {
  const { quest, place, size = "small" } = props, common: Common = { size, fullWidth: true };
  const suspended = useQuestStore((state) => Date.parse(state.suspendedUntil ?? "")) > useNow(60_000), state = questState(quest);
  const [consoleMenu, setConsoleMenu] = useState(false);
  if (!Object.keys(quest.config.task_config_v2?.tasks ?? {}).length) return <Button {...common} size="small">{t("P84bAD")}</Button>;
  if (state === "expired" || state === "expiredClaimed" && place !== "tile") return <Button {...common} variant="secondary" disabled>{t("6p8BZx", { expiryDate: monthDay(quest.config.expires_at) })}</Button>;
  if (state === "claimed" || state === "expiredClaimed") return <Claimed {...props} common={common} />;
  const button = state === "unenrolled" ? <Unenrolled {...props} common={common} onConsoleMenu={() => setConsoleMenu(true)} />
    : state === "completed" || state === "expiredClaimable" ? <Claim {...props} common={common} /> : <Enrolled {...props} common={common} consoleMenu={consoleMenu} />;
  if (!suspended) return button;
  return <div className="quest-suspended" aria-disabled onClickCapture={(event) => { event.preventDefault(); event.stopPropagation(); openSuspendedDialog(); }}>{button}</div>;
}
