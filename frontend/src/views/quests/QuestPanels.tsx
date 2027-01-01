import { useEffect, useRef, useState } from "react";
import { Button, DiscoveryCoachmark, Modal, Popout, Text, Tooltip } from "@/components/common";
import type { Activity } from "@/discord/types";
import { t, tx } from "@/i18n";
import { CircleInformationIcon, LinkExternalSmallIcon, MoreHorizontalIcon, OrbsIcon, XSmallIcon } from "@/icons";
import { proxied } from "@/platform/native";
import { navigate } from "@/router";
import { DiscoveryContent, dismissDiscoveryContent, useDiscoveryContentDismissed } from "@/stores/discovery";
import { getActivities, usePresenceStore } from "@/stores/presence";
import { dismissQuest, fetchEarnedQuests, useQuestStore } from "@/stores/quests";
import { useCurrentUser } from "@/stores/user";
import { settingError } from "@/views/settings/prefs";
import { questDefaultTask, questLink, questProgress, questRewardName, questTaskRunning, questThemedAsset, type Quest } from "./data";
import { openQuestModal, useQuest } from "./dialogs";
import { QuestInstruction, percent, plainInstruction, progressCheer, questTitle, shortDate, useQuestGame } from "./instructions";
import { acceptQuest, isAbort, useQuestActivity } from "./launch";
import { questForActivities, questForApplication } from "./match";
import { OrbMultiplier, ProgressRing, QuestRewardTile, useQuestTheme } from "./QuestParts";
import { QuestCTA, actionLabel } from "./QuestCTA";
import { QuestMenu } from "./QuestMenu";
import { openReward } from "./rewards";
import { openSponsor, sponsorLabel } from "./SplitModal";
import { useQuestWarning } from "./QuestTile";
import { QuestContent, Reward, hasNitro, hasReward, isActivityQuest, isDismissedFrom, orbMultiplier, orbReward, questPlatform, type QuestSurface } from "./state";
import "./questSurfaces.css";

const showQuest = (quest: Quest) => navigate(`/quest-home#${quest.id}`);

function useEarnedQuest(activities: readonly Activity[], surface: QuestSurface): Quest | null {
  const state = useQuestStore(), quest = questForActivities(state.quests.values(), activities), id = quest?.id;
  const eligible = id != null && state.eligible.has(id), answer = id ? state.earned.get(`${surface}:${id}`) : undefined;
  useEffect(() => { if (id && eligible && document.hasFocus()) void fetchEarnedQuests([id], surface).catch(() => undefined); }, [id, eligible, surface]);
  return quest && eligible && answer?.deliver && state.enrollmentBlockedUntil == null && !isDismissedFrom(quest, surface) ? quest : null;
}

export const useActivityPanelQuest = (activities: readonly Activity[]) => useEarnedQuest(activities, QuestContent.ActivityPanel);
export const ActivityPanelQuest = ({ quest }: { quest: Quest }) => <PanelCard quest={quest} />;
function PanelCard({ quest }: { quest: Quest }) {
  const surface = QuestContent.ActivityPanel, theme = useQuestTheme(), user = useCurrentUser(), nitro = hasNitro(user), openGame = useQuestGame(quest);
  const busy = useQuestStore((state) => state.busy.has(quest.id)), done = !!quest.user_status?.completed_at, tile = questThemedAsset(quest.id, quest.config.assets, "game_tile", theme);
  const reward = hasReward(quest, Reward.Orbs) ? <><OrbsIcon className="quest-orb" size="custom" width={14} height={14} aria-hidden /> {t("nLXlh+", { orbAmount: orbReward(quest, nitro) })}</> : questRewardName(quest, nitro, true);
  async function accept() {
    if (!await acceptQuest(quest, surface)) return;
    showQuest(quest);
    await dismissQuest(quest.id, surface).catch((error: unknown) => { if (!isAbort(error)) console.error("[quests] dismiss failed", error); });
  }
  return <section className="quest-panel-card" aria-label={questTitle(quest)}>
    <header>{tile && (openGame ? <button className="wc-focus-ring" aria-label={t("8QLQB+", { gameName: quest.config.messages.game_title })} onClick={openGame}><img src={tile} alt="" /></button> : <img src={tile} alt="" />)}
      <div><Text variant="heading-xs/semibold" color="text-strong">{tx("0IUT4Y", { rewardWithArticleHook: (_, key) => <span key={key}>{reward}</span> })}</Text>
        <Text variant="body-xs/medium" color="text-muted"><QuestInstruction quest={quest} /></Text></div>
      <QuestMenu quest={quest} surface={surface} disclosure={!quest.user_status?.enrolled_at}><Button variant="icon-only" size="small" icon={MoreHorizontalIcon} aria-label={t("DEoVWZ")} /></QuestMenu>
    </header>
    <div className="quest-panel-actions">
      {questLink(quest.config.cta_config?.link) && <Button variant="secondary" size="small" icon={LinkExternalSmallIcon} aria-label={sponsorLabel(quest)} onClick={() => openSponsor(quest)} />}
      {done ? <QuestCTA quest={quest} place="panel" /> : <Button fullWidth size="small" submitting={busy} onClick={() => void accept()}>{isActivityQuest(quest) ? actionLabel(quest, 0, false, false) : t("l7E81v")}</Button>}
    </div>
  </section>;
}

export function CallQuest({ userIds }: { userIds: readonly string[] }) {
  usePresenceStore((state) => state.v);
  const activities = userIds.flatMap((id) => getActivities(id)), quest = useEarnedQuest(activities, QuestContent.LiveStream);
  const bar = useQuestStore((state) => state.bar?.questId), user = useCurrentUser();
  if (!quest || !user || !userIds.includes(user.id) || bar === quest.id && !isDismissedFrom(quest, QuestContent.Bar)) return null;
  return <CallQuestCard quest={quest} playing={!!questForActivities([quest], getActivities(user.id))} />;
}
function CallQuestCard({ quest, playing }: { quest: Quest; playing: boolean }) {
  const surface = QuestContent.LiveStream, theme = useQuestTheme(), [active, setActive] = useState(false), status = quest.user_status;
  const enrolled = !!status?.enrolled_at, done = !!status?.completed_at, busy = useQuestStore((state) => state.busy.has(quest.id)), launch = useQuestActivity(quest);
  const task = questDefaultTask(quest), ratio = task ? questProgress(quest, task) : 0, chosen = useQuestStore((state) => state.platforms.get(quest.id));
  const warning = useQuestWarning(quest, questPlatform(quest, chosen))?.text, tile = questThemedAsset(quest.id, quest.config.assets, "game_tile", theme);
  const reward = <QuestRewardTile quest={quest} size={enrolled ? 40 : 64} playing={active} />;
  return <section className="quest-call-card" aria-label={questTitle(quest)} onMouseEnter={() => setActive(true)} onMouseLeave={() => setActive(false)}>
    {!enrolled && <div className="quest-call-reward"><Text variant="footnote/medium">{t("o6FLcF")}</Text>{reward}</div>}
    <div className="quest-call-body">
      <header>{enrolled && playing ? reward : tile && <img src={tile} alt={quest.config.messages.game_title} />}
        <div><Text variant="heading-sm/semibold" color="text-strong">{playing ? progressCheer(quest) : t("EQa7os", { questName: quest.config.messages.quest_name })}</Text>
          <Text variant="body-xs/medium">{t(done ? "APddvF" : "pX+fmn", { expirationDate: shortDate(done ? quest.config.rewards_config?.rewards_expire_at ?? quest.config.expires_at : quest.config.expires_at) })}</Text></div>
        <QuestMenu quest={quest} surface={surface} disclosure={!enrolled}><Button variant="icon-only" size="small" icon={MoreHorizontalIcon} aria-label={t("DEoVWZ")} /></QuestMenu>
      </header>
      {enrolled && !done && !playing && <div className="quest-call-task">{reward}<Text variant="body-sm/normal"><QuestInstruction quest={quest} /></Text>{orbMultiplier(quest) != null && <OrbMultiplier quest={quest} />}</div>}
      {done ? <QuestCTA quest={quest} place="header" /> : enrolled ? playing ? warning
        ? <div className="quest-call-warning"><CircleInformationIcon size="xs" aria-hidden /><Text variant="body-xs/normal">{warning}</Text></div>
        : <div className="quest-call-progress"><Text variant="body-xs/semibold">{percent(ratio)}</Text><progress max={1} value={ratio} aria-label={t("Gj8Jqn", { percent: Math.round(ratio * 100) })} /></div>
        : <Button size="small" fullWidth onClick={() => showQuest(quest)}>{t("VN1Ajl")}</Button>
        : <div className="quest-call-actions"><Button size="small" variant="secondary" fullWidth onClick={() => showQuest(quest)}>{t("LLLLPD")}</Button>
          <Button size="small" fullWidth submitting={busy} onClick={() => void acceptQuest(quest, surface, isActivityQuest(quest) ? launch : undefined)}>{isActivityQuest(quest) ? actionLabel(quest, 0, false, false) : t("l7E81v")}</Button></div>}
    </div>
  </section>;
}

const declined = new Set<string>();
function UnenrolledDialog({ quest: initial, onClose }: { quest: Quest; onClose: () => void }) {
  const quest = useQuest(initial), busy = useQuestStore((state) => state.busy.has(quest.id)), user = useCurrentUser();
  return <Modal size="small" title={t("IrNgN4")} onClose={onClose} subtitle={`${t("V3NSJx", { questName: quest.config.messages.quest_name })} ${plainInstruction(quest, hasNitro(user))}`}
    footer={<Button submitting={busy} onClick={() => void acceptQuest(quest, QuestContent.UnenrolledActivity, onClose)}>{t("l7E81v")}</Button>}>
    <div className="quest-reward-preview"><QuestRewardTile quest={quest} size={148} /></div>
  </Modal>;
}

export function ActivityQuestHeader({ applicationId, minimize }: { applicationId: string; minimize?: () => void }) {
  const state = useQuestStore(), quest = questForApplication(state.quests.values(), applicationId), id = quest?.id, offered = id != null && state.eligible.has(id);
  const enrolled = !!quest?.user_status?.enrolled_at, introduced = useDiscoveryContentDismissed(DiscoveryContent.QUEST_ACTIVITY_HEADER_INTRO), icon = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!id || !offered || enrolled || declined.has(id)) return;
    const target = useQuestStore.getState().quests.get(id);
    declined.add(id);
    if (target) openQuestModal((close) => <UnenrolledDialog quest={target} onClose={close} />);
  }, [id, offered, enrolled]);
  if (!quest || !offered) return null;
  const task = questDefaultTask(quest), ratio = task ? questProgress(quest, task) : 0, done = !!quest.user_status?.completed_at;
  const learned = () => void dismissDiscoveryContent(DiscoveryContent.QUEST_ACTIVITY_HEADER_INTRO).catch(settingError);
  return <div className="quest-activity-header">
    <div ref={icon}><QuestRewardTile quest={quest} size={32} playing={false} /></div>
    <Popout position="bottom" renderPopout={({ closePopout }) => <div className="quest-activity-popout" role="dialog" aria-label={questTitle(quest)}>
      <header><Text variant="body-md/semibold" color="text-strong">{questTitle(quest)}</Text><Button variant="icon-only" size="small" icon={XSmallIcon} aria-label={t("cpT0Cq")} onClick={closePopout} /></header>
      <div><ProgressRing ratio={ratio} size={48}><QuestRewardTile quest={quest} size={36} playing={false} /></ProgressRing><Text variant="body-sm/normal" color="text-muted"><QuestInstruction quest={quest} /></Text></div>
      <Button fullWidth variant="secondary" autoFocus onClick={() => { closePopout(); minimize?.(); showQuest(quest); }}>{t("th2+0j")}</Button>
    </div>}><Button variant="secondary" size="small">{questTitle(quest)}</Button></Popout>
    <div className="quest-call-progress"><Text variant="body-sm/semibold" color="text-strong">{percent(ratio)}</Text><progress max={1} value={ratio} aria-label={t("Gj8Jqn", { percent: Math.round(ratio * 100) })} /></div>
    {enrolled ? <Tooltip text={t("hsbwjv")} shouldShow={!done}><span><Button variant="secondary" size="small" disabled={!done} onClick={() => openReward(quest, QuestContent.ActivityHeader)}>{t(quest.user_status?.claimed_at ? "vTgCWx" : "cfY4PE")}</Button></span></Tooltip>
      : <Button size="small" onClick={() => void acceptQuest(quest, QuestContent.ActivityHeader)}>{t("l7E81v")}</Button>}
    <DiscoveryCoachmark shown={enrolled && !introduced} target={icon} position="bottom" graphicSize="lg" title={t("y0cRrO")} body={t("tP7w6c")}
      graphic={<img src={proxied("https://cdn.discordapp.com/assets/content/03bf41f59ada6198fc679ac9b630cf4491ee96e1a4db067d8e8459223f0fe1ca.svg")} alt="" />}
      actions={<Button onClick={learned}>{t("8+TMEJ")}</Button>} onClose={learned} />
  </div>;
}
export const isProgressing = (quest: Quest) => { const task = questDefaultTask(quest); return !!task && questTaskRunning(quest, task); };
