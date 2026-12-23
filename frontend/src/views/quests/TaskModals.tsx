import { useEffect, useState } from "react";
import { Browser } from "@wailsio/runtime";
import { Avatar, Button, Select, Text } from "@/components/common";
import { t, tx } from "@/i18n";
import { BrowserLinkIcon, CircleInformationIcon, ExperimentalGameControllerLinkIcon, RefreshIcon } from "@/icons";
import { InvitePreview } from "@/markdown/InvitePreview";
import { api, DiscordAPIError } from "@/stores/actions/messages";
import { useApplicationAuthorization } from "@/stores/applicationAuthorization";
import { useExperimentBucket } from "@/stores/experiments";
import { usePublicActivity } from "@/views/discoverApps/actions";
import { useLurkingStore } from "@/stores/lurking";
import { assertQuestSession, checkQuestPlatform, questSession, useQuestStore } from "@/stores/quests";
import { getCurrentUserId, useCurrentUser } from "@/stores/user";
import { guildDiscoverySplashURL, guildIconURL, userAvatarURL } from "@/utils/cdn";
import { snowflake } from "@/utils/snowflake";
import { confirmExternalLink } from "@/views/links/ConfirmExternalLink";
import { questInviteCode, questLink, questRewardName, type Quest } from "./data";
import { openQuestModal, QuestSteps, useQuest } from "./dialogs";
import { gameLink, helpArticle, useQuestGame } from "./instructions";
import { openReward } from "./rewards";
import { SplitModal } from "./SplitModal";
import { hasNitro, questGameId } from "./state";

interface GuildProfile { id: string; name: string; description?: string; icon_hash?: string | null; custom_banner_hash?: string | null; online_count?: number; member_count?: number }
const count = (children: React.ReactNode, key: string) => <Text key={key} tag="span" variant="body-xs/medium">{children}</Text>;

function useGuildProfile(id: string | undefined) {
  const ready = useLurkingStore((state) => state.connected && !!state.sessionId);
  const [profile, setProfile] = useState<GuildProfile>();
  useEffect(() => {
    setProfile(undefined);
    if (!ready || !snowflake(id)) return;
    const session = questSession(), controller = new AbortController();
    void api<GuildProfile>("GET", `/guilds/${id}/profile`, undefined, undefined, undefined, controller.signal).then((result) => {
      assertQuestSession(session);
      if (!controller.signal.aborted && result.id === id) setProfile(result);
    }).catch(() => undefined);
    return () => controller.abort();
  }, [id, ready]);
  return profile;
}

function ServerCard({ guild, joined }: { guild: GuildProfile; joined: boolean }) {
  const user = useCurrentUser(), banner = useExperimentBucket("2026-12-quest-join-server-banner") === 1;
  const icon = guild.icon_hash ? guildIconURL({ id: guild.id, icon: guild.icon_hash }, 64) : undefined;
  const art = banner ? guildDiscoverySplashURL({ id: guild.id, discovery_splash: guild.custom_banner_hash }, 300) : undefined;
  return <div className="quest-server">
    {art ? <img className="quest-server-banner" src={art} alt="" /> : icon && <img className="quest-server-glow" src={icon} alt="" aria-hidden />}
    {icon && <img className="quest-server-icon" src={icon} alt="" />}
    <Text variant="heading-sm/medium" lineClamp={1}>{guild.name}</Text>
    {guild.description?.trim() && <Text variant="body-xs/normal" color="text-subtle" lineClamp={3}>{guild.description}</Text>}
    <div className="quest-server-counts" aria-live="polite">
      {joined ? <><Avatar src={user && userAvatarURL(user, false, 20)} size={20} aria-label="" /><Text variant="body-xs/semibold" color="text-feedback-positive">{t("IlqtL9")}</Text></> : <>
        <span className="quest-online"><Text variant="body-xs/normal" color="text-muted">{tx("4q108g", { count: guild.online_count ?? 0, countHook: count })}</Text></span>
        <span><Text variant="body-xs/normal" color="text-muted">{tx("1DuiGd", { count: guild.member_count ?? 0, countHook: count })}</Text></span>
      </>}
    </div>
  </div>;
}

function JoinServer({ quest: initial, onClose }: { quest: Quest; onClose: () => void }) {
  const quest = useQuest(initial), task = quest.config.task_config_v2?.tasks.ACHIEVEMENT_IN_PLATFORM;
  const [notice, setNotice] = useState<string | null>(null), [checking, setChecking] = useState(false);
  const guild = useGuildProfile(task?.entity_ids?.[0]), code = questInviteCode(task?.deep_link);
  const joined = !!quest.user_status?.completed_at, claimed = !!quest.user_status?.claimed_at;
  async function check() {
    setNotice(null); setChecking(true);
    try {
      await checkQuestPlatform(quest.id);
      if (!useQuestStore.getState().quests.get(quest.id)?.user_status?.completed_at) setNotice(t("5L6gL3"));
    } catch (error) { setNotice(t(error instanceof DiscordAPIError && error.status === 429 ? "pIsD81" : "PNVeh1")); }
    finally { setChecking(false); }
  }
  function join() {
    if (!code) return;
    const account = getCurrentUserId();
    if (!account) return;
    onClose();
    openQuestModal((close) => <InvitePreview code={code} account={account} close={close} />);
  }
  return <SplitModal quest={quest} label={t("bnuYkB")} tall onClose={onClose}>
    <Text tag="h2" variant="heading-xl/semibold" color="text-strong">{t("bnuYkB")}</Text>
    <Text variant="body-md/normal" color="text-subtle">{t("VzNFbl", { serverName: quest.config.messages.game_title })}</Text>
    {guild && <ServerCard guild={guild} joined={joined} />}
    <div className="quest-task-buttons">
      {notice && !joined && <Text role="status" variant="body-sm/normal" color="text-muted">{notice}</Text>}
      {joined ? <Button fullWidth onClick={() => { onClose(); openReward(quest); }}>{t(claimed ? "vTgCWx" : "cfY4PE")}</Button> : <>
        <Button fullWidth disabled={!code} onClick={join}>{t("bnuYkB")}</Button>
        <Button fullWidth variant="secondary" icon={RefreshIcon} submitting={checking} onClick={() => void check()}>{t("NO0i5i")}</Button>
      </>}
    </div>
  </SplitModal>;
}
export const openJoinServer = (quest: Quest) => openQuestModal((close) => <JoinServer quest={quest} onClose={close} />);

type AuthMethod = "game" | "web";
export function useQuestLink(quest: Quest) {
  const id = quest.config.task_config_v2?.tasks.ACHIEVEMENT_IN_GAME ? questGameId(quest) ?? null : null;
  const app = usePublicActivity(id ?? undefined), { fetched, hasAlreadyLinked } = useApplicationAuthorization(id);
  return { linked: fetched ? hasAlreadyLinked : undefined, web: questLink(app?.connection_entrypoint_url ?? undefined) };
}

export function InGameSteps({ quest, linked, method }: { quest: Quest; linked: boolean | undefined; method?: AuthMethod | null }) {
  const user = useCurrentUser(), openGame = useQuestGame(quest), done = !!quest.user_status?.completed_at;
  const { game_title: gameTitle } = quest.config.messages, onClickGameTitle = openGame && gameLink(openGame);
  const objective = quest.config.task_config_v2?.tasks.ACHIEVEMENT_IN_GAME?.messages?.task_description ?? "", rewardName = questRewardName(quest, hasNitro(user));
  const web = method === "web";
  return <QuestSteps heading={t("dc9w4N")} steps={[
    { done: !!linked || done, content: linked ? t("C45G4B", { gameTitle }) : onClickGameTitle ? tx(web ? "4+3zP/" : "vDLUD3", { gameTitle, onClickGameTitle }) : t(web ? "j3155Y" : "tNmoIp", { gameTitle }) },
    { done, content: linked && !done && onClickGameTitle ? tx("GLZnbq", { objective, gameTitle, rewardName, onClickGameTitle }) : t("nP1hFd", { objective, gameTitle, rewardName }) },
  ]}>
    {!done && <div className="quest-steps-notice"><CircleInformationIcon size="sm" aria-hidden /><div>
      <Text variant="body-xs/normal" color="text-muted">{t("VaiGaz", { gameTitle })}</Text>
      {linked && <Text variant="body-xs/normal" color="text-muted">{tx("GBjQwf", { onLearnMore: helpArticle("22225719947543") })}</Text>}
    </div></div>}
  </QuestSteps>;
}

function ConnectAccount({ quest: initial, onClose }: { quest: Quest; onClose: () => void }) {
  const quest = useQuest(initial), { linked, web } = useQuestLink(quest), openGame = useQuestGame(quest);
  const [chosen, choose] = useState<AuthMethod | null>(null), { game_title: gameTitle } = quest.config.messages;
  const method = linked === false && web ? chosen : "game", known = linked !== undefined;
  const instructions = questLink(quest.config.task_config_v2?.tasks.ACHIEVEMENT_IN_GAME?.account_link_instructions);
  async function readInstructions() {
    const account = getCurrentUserId();
    if (instructions && account && await confirmExternalLink(new URL(instructions), account)) void Browser.OpenURL(instructions);
  }
  return <SplitModal quest={quest} label={t("dp0CUb")} tall onClose={onClose}>
    <Text tag="h2" variant="heading-xl/semibold" color="text-strong">{t(linked ? "2+opCy" : "dp0CUb")}</Text>
    <Text variant="body-md/normal" color="text-subtle">{!linked ? t("Z1T4zl") : openGame ? tx("X8hBDz", { gameTitle, onClickGameTitle: gameLink(openGame) }) : t("u3mdpP", { gameTitle })}</Text>
    {linked === false && web && <label><Text variant="body-sm/medium">{t("okJIPY")}</Text><Select<AuthMethod> aria-label={t("okJIPY")} placeholder={t("okJIPY")} value={chosen} onChange={choose}
      options={[{ value: "game", label: <span className="quest-platform-label"><ExperimentalGameControllerLinkIcon size="sm" aria-hidden />{t("4PWzD7")}</span> }, { value: "web", label: <span className="quest-platform-label"><BrowserLinkIcon size="sm" aria-hidden />{t("CM8LUl")}</span> }]} /></label>}
    {known && (method || linked) && <InGameSteps quest={quest} linked={linked} method={method} />}
    <div className="quest-task-buttons">{linked === false && (method === "web" ? <Button fullWidth onClick={() => { if (web) void Browser.OpenURL(web); }}>{t("T0zC77")}</Button>
      : method === "game" && <Button fullWidth disabled={!instructions} onClick={() => void readInstructions()}>{t("KgYvrZ")}</Button>)}</div>
  </SplitModal>;
}
export const openConnectAccount = (quest: Quest) => openQuestModal((close) => <ConnectAccount quest={quest} onClose={close} />);
