import { useCallback, useState, type ReactNode } from "react";
import { Button, Select, Text, TextBadge, Tooltip, cx } from "@/components/common";
import { t, tx } from "@/i18n";
import { refreshed } from "@/stores/copyRefresh";
import { CheckmarkSmallBoldIcon, CircleErrorIcon, CircleInformationIcon, CloudIcon, GameControllerIcon, LinkExternalMediumIcon, MoreHorizontalIcon, OrbsIcon, PlayIcon, ScreenIcon } from "@/icons";
import { navigate } from "@/router";
import { useQuestGames } from "@/stores/questHeartbeat";
import { selectQuestPlatform, setQuestHints, useQuestStore } from "@/stores/quests";
import { useCurrentUser } from "@/stores/user";
import { openSettings } from "@/views/settings/store";
import { QuestCTA, actionLabel, ctaSurface, type CTAPlace } from "./QuestCTA";

import { questDefaultTask, questProgress, questRewardName, questTaskRunning, type Quest } from "./data";
import { openBlockedDialog, openConnectionHelper } from "./dialogs";
import { QuestInstruction, monthDay, percent, questTitle } from "./instructions";
import { useQuestActivity } from "./launch";
import { OrbMultiplier, ProgressRing, QuestBadge, QuestBranding, QuestHeroArt, QuestRewardTile, orbCount, useNow, useQuestTheme } from "./QuestParts";
import { QuestMenu } from "./QuestMenu";
import { openSponsor, sponsorLabel } from "./SplitModal";
import { openVideoQuest } from "./VideoDialog";
import { Reward, countdown, hasFeature, Feature, hasNitro, hasReward, hasTask, isActivityQuest, isConsoleQuest, isExpiredState, isInGameQuest, isNewQuest, isVideoQuest,
  orbMultiplier, orbReward, questPlatform, questPlatforms, questState, useLayoutTweak, useTileLayout, type QuestPlatform, type TileLayout } from "./state";
import "./questTile.css";

export function useQuestWarning(quest: Quest, platform: QuestPlatform | "SELECT") {
  const missing = useQuestGames((games) => games.checked && !games.registered.has(quest.id));
  const state = questState(quest), task = questDefaultTask(quest);
  if (state !== "enrolled" && state !== "incomplete" || platform !== "DESKTOP" || !task || questTaskRunning(quest, task)) return;
  if (task.type === "STREAM_ON_DESKTOP") return { text: t("MFGxFM") };
  if (missing && hasTask(quest, "PLAY_ON_DESKTOP")) return { text: "Add this game to Registered Games so your play time counts.", register: true };
}

function Hint({ quest }: { quest: Quest }) {
  const errors = useQuestStore((state) => state.hints.get(quest.id)), chosen = useQuestStore((state) => state.platforms.get(quest.id));
  const done = !!quest.user_status?.completed_at, error = done ? undefined : errors?.at(0)?.message;
  const warning = useQuestWarning(quest, questPlatform(quest, chosen));
  const text = error ?? (done ? undefined : warning?.text);
  if (!text) return null;
  const Icon = error ? CircleErrorIcon : CircleInformationIcon;
  return <div className="quest-tile-hint" role="status">
    <div><Icon size="xs" color={error ? "var(--icon-feedback-critical)" : "currentColor"} aria-hidden /><Text variant="body-xs/medium" color="text-muted">{text}</Text></div>
    {error && <Button variant="link" size="small" onClick={() => openConnectionHelper(quest)}>{t("yKJi+/")}</Button>}
    {!error && warning?.register && <Button variant="link" size="small" onClick={() => openSettings("registered-games")}>{t("AVDyEj")}</Button>}
  </div>;
}

function Header({ quest, layout, place, featured, hovered }: { quest: Quest; layout: TileLayout; place: CTAPlace; featured: boolean; hovered: boolean }) {
  const theme = useQuestTheme(), state = questState(quest), status = quest.user_status, expired = isExpiredState(state);
  const left = countdown(quest, state, useNow(1000, layout.countdown)), leading = layout.countdown && left != null ? left
    : layout.fresh && state === "unenrolled" && isNewQuest(quest) ? t("X6ziWN") : null;
  const overlay = theme === "dark" || layout.shorter ? "text-muted" : "text-overlay-light", surface = ctaSurface(place);
  const watch = status?.completed_at ? t("YsCuyF") : t(status?.enrolled_at ? "74KqrR" : expired ? "I6JG46" : "umdNin");
  return <div className="quest-tile-header">
    <div className="quest-tile-art"><QuestHeroArt quest={quest} playing={hovered} /></div><div className="quest-tile-shade" />
    <div className="quest-tile-front"><div className="quest-tile-front-content">
      <div className="quest-tile-top">
        <div className="quest-tile-pills">
          {featured && !expired && <TextBadge expressive>{t("Jt6u7B")}</TextBadge>}
          {quest.preview && <TextBadge>{t("SKNnqq")}</TextBadge>}
          {place === "shelf" ? <QuestBadge quest={quest} /> : (leading != null || layout.duration) && <QuestBadge quest={quest} content={{ leading, task: layout.duration }} />}
        </div>
        {isVideoQuest(quest) && <Tooltip text={watch}><button className="quest-round-button wc-focus-ring" aria-label={t("RscU7I")} onClick={() => openVideoQuest(quest, surface)}><PlayIcon aria-hidden /></button></Tooltip>}
        <QuestMenu quest={quest} surface={surface} more={false}><button className="quest-round-button wc-focus-ring" aria-label={t("DEoVWZ")}><MoreHorizontalIcon aria-hidden /></button></QuestMenu>
      </div>
      {layout.logo ? <QuestBranding quest={quest} theme={layout.shorter ? theme : "dark"} /> : <div className="quest-branding" />}
      <div className="quest-tile-credit">
        <div><Text tag="span" variant="body-sm/medium" color={overlay}>{t("VAbKhK")}</Text>
          <span className="quest-verified" role="img" aria-label={t("OfMjx9")}><CheckmarkSmallBoldIcon size="custom" width={13} height={13} /></span>
          <Text tag="span" variant="body-sm/medium" color={layout.shorter ? "text-strong" : "text-overlay-light"}>{quest.config.cosponsor_metadata?.name ?? quest.config.messages.game_publisher}</Text></div>
        {!expired && !status?.claimed_at && leading !== left && <Text variant="body-sm/medium" color={overlay}>{t("7D8r4F", { expiryDate: monthDay(quest.config.expires_at) })}</Text>}
      </div>
    </div><Hint quest={quest} /></div>
  </div>;
}

function RewardLine({ quest, layout }: { quest: Quest; layout: TileLayout }) {
  const nitro = hasNitro(useCurrentUser()), claimed = !!quest.user_status?.claimed_at;
  const count = claimed ? quest.user_status?.orb_quantity_claimed ?? orbReward(quest, false) : orbReward(quest, nitro);
  const orbs = hasReward(quest, Reward.Orbs), plain = claimed || layout.compact;
  const name: ReactNode = orbs ? <><OrbsIcon className="quest-orb" size="custom" height={14} width={14} aria-hidden />{layout.compact ? orbCount(count) : t("nLXlh+", { orbAmount: count })}</> : questRewardName(quest, nitro, !plain);
  const multiplied = orbMultiplier(quest) != null && !claimed;
  return <>
    <div className="quest-tile-reward-line">
      <Text variant={layout.title ? "body-md/semibold" : "heading-md/semibold"} color="text-strong">{plain ? name : tx("0IUT4Y", { rewardWithArticleHook: (_, key) => <span key={key}>{name}</span> })}</Text>
      {multiplied && !layout.underlined && <OrbMultiplier quest={quest} />}
    </div>
    <Text variant="body-sm/medium" color="text-muted"><QuestInstruction quest={quest} claimDate /></Text>
    {multiplied && layout.underlined && <OrbMultiplier quest={quest} underlined />}
  </>;
}

function Info({ quest, layout, hovered, headingId }: { quest: Quest; layout: TileLayout; hovered: boolean; headingId: string }) {
  const tweak = useLayoutTweak(), size = layout.shorter ? 58 : 80, task = questDefaultTask(quest), [height, setHeight] = useState(0);
  const measure = useCallback((element: HTMLDivElement | null) => {
    if (!element) return;
    const observer = new ResizeObserver(() => setHeight(element.offsetHeight));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const ratio = task ? questProgress(quest, task) : 0;
  const tile = <QuestRewardTile quest={quest} size={size} playing={hovered} gameIcon={layout.gameIcon && hasReward(quest, Reward.Orbs)} />;
  const title = tweak === 4 ? quest.config.messages.game_publisher : tweak === 3 ? quest.config.messages.quest_name : questTitle(quest);
  return <div className="quest-tile-info" data-clipped={height > size + 24} style={{ "--quest-info-height": `${height}px` } as React.CSSProperties}>
    <div className="quest-tile-reward">{quest.user_status?.enrolled_at ? <ProgressRing ratio={ratio} size={size} text={isExpiredState(questState(quest)) ? undefined : percent(ratio)}>{tile}</ProgressRing> : tile}</div>
    <div className="quest-tile-text" ref={measure}>
      {layout.title && <Text tag="h3" id={headingId} variant="body-sm/medium" color="text-brand" className="quest-tile-title">{title}</Text>}
      <RewardLine quest={quest} layout={layout} />
    </div>
  </div>;
}

function PlatformSelect({ quest }: { quest: Quest }) {
  const chosen = useQuestStore((state) => state.platforms.get(quest.id)), platform = questPlatform(quest, chosen), selecting = platform === "SELECT";
  const options = questPlatforms(quest).map((value) => {
    const Icon = value === "CONSOLE" ? GameControllerIcon : ScreenIcon;
    const long = value === "CONSOLE" ? refreshed("8lAfuB", "juIFtM") : refreshed("QXc01+", "gqnb+V");
    return { value, label: <span className="quest-platform-label"><Icon size="xs" aria-hidden />{t(platform === value ? value === "CONSOLE" ? "iyNbj5" : "g6Dr44" : long)}</span> };
  });
  return <Select<QuestPlatform> aria-label={t("drVw4T")} placeholder={t("drVw4T")} value={selecting ? null : platform} options={options}
    onChange={(value) => { selectQuestPlatform(quest.id, value); if (value === "DESKTOP") setQuestHints(quest.id, []); }} />;
}

function showsSponsor(quest: Quest): boolean {
  switch (questState(quest)) {
    case "completed": case "claimed": return isVideoQuest(quest) || isActivityQuest(quest);
    case "enrolled": case "incomplete": return isVideoQuest(quest) || isActivityQuest(quest) || isInGameQuest(quest);
    default: return true;
  }
}
function Footer({ quest, layout, place }: { quest: Quest; layout: TileLayout; place: CTAPlace }) {
  const blocked = useQuestStore((state) => state.enrollmentBlockedUntil != null), state = questState(quest), launch = useQuestActivity(quest);
  const cta = <QuestCTA quest={quest} place={place} size="medium" />, name = sponsorLabel(quest), active = state === "enrolled" || state === "incomplete";
  if (place === "shelf") return cta;
  if (place === "embed") return blocked ? <><Button variant="secondary" disabled fullWidth>{t("V293qn")}</Button><Button fullWidth onClick={openBlockedDialog}>{t("vY9GgG")}</Button></>
    : <><Button variant="secondary" fullWidth onClick={() => state.startsWith("expired") && state !== "expiredClaimable" ? openSponsor(quest) : navigate(`/quest-home#${quest.id}`)}>{state.startsWith("expired") && state !== "expiredClaimable" ? name : t("LLLLPD")}</Button>{cta}</>;
  if (state === "unenrolled" && blocked) return <><Button variant="secondary" disabled fullWidth>{t("8LKchl")}</Button><Button fullWidth onClick={openBlockedDialog}>{t("vY9GgG")}</Button></>;
  if (state === "enrolled" && isConsoleQuest(quest) && questPlatforms(quest).length > 1) return <ConsoleChoice quest={quest} cta={cta} />;
  if (active && hasTask(quest, "PLAY_ON_DESKTOP") && hasFeature(quest, Feature.NonGaming)) return <Button variant="secondary" fullWidth onClick={() => openSponsor(quest)}>{name}</Button>;
  if ((state === "completed" || state === "claimed") && isActivityQuest(quest)) return <>
    <Button variant="secondary" fullWidth disabled={!launch} icon={hasFeature(quest, Feature.CloudGaming) ? CloudIcon : GameControllerIcon} onClick={launch}>{actionLabel(quest, 0, false, true)}</Button>{cta}</>;
  return <>{showsSponsor(quest) && (layout.iconOnly
    ? <Tooltip text={name}><Button variant="secondary" className="quest-icon-only" icon={LinkExternalMediumIcon} aria-label={name} onClick={() => openSponsor(quest)} /></Tooltip>
    : <Button variant="secondary" fullWidth onClick={() => openSponsor(quest)}>{name}</Button>)}{cta}</>;
}
function ConsoleChoice({ quest, cta }: { quest: Quest; cta: ReactNode }) {
  const chosen = useQuestStore((state) => state.platforms.get(quest.id));
  return <>{questPlatform(quest, chosen) !== "SELECT" && cta}<PlatformSelect quest={quest} /></>;
}

export const tileId = (id: string) => `quest-tile-${id}`;
export function QuestTile({ quest, place = "tile", featured = false, highlighted = false, id }: { quest: Quest; place?: "tile" | "shelf" | "embed"; featured?: boolean; highlighted?: boolean; id?: string }) {
  const layout = useTileLayout(), [hovered, setHovered] = useState(false), headingId = `${id ?? tileId(quest.id)}-title`;
  return <article id={id ?? tileId(quest.id)} tabIndex={-1} className={cx("quest-tile", layout.shorter && "quest-tile-shorter", highlighted && "quest-tile-highlight")}
    aria-labelledby={layout.title ? headingId : undefined} aria-label={layout.title ? undefined : quest.config.messages.quest_name}
    onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)} onFocus={() => setHovered(true)}
    onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setHovered(false); }}>
    <Header quest={quest} layout={layout} place={place} featured={featured} hovered={hovered} />
    <div className="quest-tile-body">
      <Info quest={quest} layout={layout} hovered={hovered} headingId={headingId} />
      <div className="quest-tile-footer"><Footer quest={quest} layout={layout} place={place} /></div>
    </div>
  </article>;
}
