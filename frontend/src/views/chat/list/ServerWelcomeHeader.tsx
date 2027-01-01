import { useEffect, useRef, useState } from "react";
import { Anchor, Button, Clickable, Heading, Text } from "@/components/common";
import { IllustratedModal } from "@/components/common/IllustratedModal";
import { ChannelType, type Channel, type Guild } from "@/discord/types";
import { t, tx } from "@/i18n";
import { CheckmarkLargeIcon, ChevronSmallRightIcon } from "@/icons";
import { proxied } from "@/platform/native";
import { openAppDirectory } from "@/router";
import { useCan, useCurrentUser } from "@/stores";
import { canManageIntegrations, fetchGuildIntegrations } from "@/stores/actions/guildIntegrations";
import { canInviteTo } from "@/stores/actions/invites";
import { getChannelTree, getGuildChannels, useChannelStore } from "@/stores/channel";
import { refreshed } from "@/stores/copyRefresh";
import { getMessages, useMessageStore } from "@/stores/message";
import { useMemberStore } from "@/stores/member";
import { assetURL } from "@/utils/cdn";
import { Permissions } from "@/utils/permissions";
import { timestampFromId } from "@/utils/snowflake";
import { focusComposer } from "@/views/composer/store";
import { openBoostPerks } from "@/views/guildSpace/boosts/BoostPerks";
import { openGuildSettings } from "@/views/guilds/settings";
import { openModal } from "@/views/menus/shared";
import { openInviteModal } from "@/views/menus/InviteFriends";
import { isHistoryMessage, MessageType } from "../constants";
import "./serverWelcome.css";

const month = 30 * 24 * 60 * 60 * 1000;
const guideURL = "https://support.discord.com/hc/articles/360045138571?utm_source=discord&utm_medium=blog&utm_campaign=2020-06_help-new-user&utm_content=--t%3Apm";
const cdn = "https://cdn.discordapp.com/assets/content/";
const writtenTypes: ReadonlySet<number> = new Set([MessageType.DEFAULT, MessageType.REPLY]);
const appPerks = [
  ["6f2327d812c75a6d27a59dd476f7e35db632b0e8ca8d3ced52d6ff0c867f6e5f", "0vKo5F"],
  ["96552954edc2aaf6953969b70c978f2601341c8c90edbc90e605e0392cada677", "CprEDO"],
  ["3b8d3a95cbf44767e9a35569bdbebbb5515039e038bfb53924f500e33dc225c4", "wQJMPC"],
] as const;

export function useIsDefaultChannel(channel: Channel) {
  return useChannelStore(() => {
    if (!channel.guild_id) return false;
    for (const group of getChannelTree(channel.guild_id)) {
      const first = group.channels.find(({ type }) => type === ChannelType.GUILD_TEXT || type === ChannelType.GUILD_ANNOUNCEMENT);
      if (first) return first.id === channel.id;
    }
    return false;
  });
}

function AppDirectoryIntro({ guildId, onClose }: { guildId: string; onClose: () => void }) {
  return <IllustratedModal title={t("2tv5YG")} subtitle={t("pgwlD7")} graphic={proxied(`${cdn}2c7d0b82f2c7be0c182a49fcfab5e6a0b4931dccef76e6a851e54260aebca02a.svg`)}
    onClose={onClose} footer={<Button fullWidth onClick={() => { onClose(); openAppDirectory(guildId); }}>{t("5e8Mrp")}</Button>}>
    <ul className="serverWelcomePerks">{appPerks.map(([icon, key]) => <li key={key}>
      <img alt="" width={24} height={24} src={proxied(`${cdn}${icon}.svg`)} />
      <Text variant="body-sm/medium">{t(key)}</Text>
    </li>)}</ul>
  </IllustratedModal>;
}

function useHasApps(guildId: string, enabled: boolean) {
  const [loaded, setLoaded] = useState({ guildId: "", apps: false });
  useEffect(() => {
    if (!enabled || !canManageIntegrations(guildId)) return;
    let mounted = true;
    fetchGuildIntegrations(guildId, () => mounted).then(({ apps }) => {
      if (mounted) setLoaded({ guildId, apps: apps.size > 0 });
    }, () => undefined);
    return () => { mounted = false; };
  }, [guildId, enabled]);
  return loaded.guildId === guildId && loaded.apps;
}

interface Step { key: string; icon: string; title: string; done: boolean; open: () => void }

function useSetupSteps(guild: Guild, channel: Channel, old: boolean): Step[] {
  const me = useCurrentUser();
  const manage = useCan(Permissions.MANAGE_GUILD, guild), administrator = useCan(Permissions.ADMINISTRATOR, guild);
  const send = useCan(Permissions.SEND_MESSAGES, channel);
  const invite = useMemberStore(() => canInviteTo(guild.id, channel));
  const apps = useHasApps(guild.id, manage && !old);
  const populated = useMessageStore(() => (guild.member_count ?? 0) > 1 ||
    guild.system_channel_id != null && getMessages(guild.system_channel_id).some((message) => message.type === MessageType.USER_JOIN));
  const messaged = useMessageStore(() => getGuildChannels(guild.id).some(({ id }) =>
    getMessages(id).some((message) => message.author.id === me?.id && writtenTypes.has(message.type) && isHistoryMessage(message))));
  if (old) return [];
  const steps: Step[] = [];
  if (invite) steps.push({ key: "invite", icon: assetURL("ea08bfae3e0ab96d.svg"), title: t("q9n0Ta"), done: populated, open: () => openInviteModal(guild) });
  if (manage) steps.push({ key: "customize", icon: assetURL("428a003b3c729aa6.svg"), title: t("c5kxPh"), done: guild.icon != null, open: () => openGuildSettings(guild.id) });
  if (send) steps.push({ key: "message", icon: assetURL("2ed198e767bd5423.svg"), title: t("SoP7+l"), done: messaged, open: () => focusComposer(channel.id) });
  if (manage) steps.push({
    key: "app", icon: assetURL("261f952bf028fa34.svg"), title: t("IhHDEO"), done: apps,
    open: () => openModal((close) => <AppDirectoryIntro guildId={guild.id} onClose={close} />),
  });
  if (administrator) steps.push({
    key: "boost", icon: proxied(`${cdn}bc3217e772906510d881b75ebefea754b9c3ba903ddf6f994e46e5c5a85770a3.svg`) ?? "", title: t(refreshed("6Qbqxw", "ueg72Y")),
    done: (guild.premium_subscription_count ?? 0) > 0, open: () => openBoostPerks(guild.id),
  });
  return steps;
}

function SetupCard({ icon, title, done, open, order }: Omit<Step, "key"> & { order: number }) {
  const before = useRef(done);
  const [finished, setFinished] = useState(false);
  useEffect(() => {
    if (before.current === done) return;
    before.current = done;
    setFinished(true);
    const timer = setTimeout(() => setFinished(false), 1_000);
    return () => clearTimeout(timer);
  }, [done]);
  return <Clickable className={done ? "serverWelcomeStep done" : "serverWelcomeStep"} style={{ animationDelay: `${300 + order * 100}ms` }} onClick={open}>
    <img alt="" src={icon} width={24} height={24} />
    <Text variant="body-sm/normal" color="text-strong">{title}</Text>
    {done ? <CheckmarkLargeIcon size="md" className={finished ? "finished" : undefined} /> : <ChevronSmallRightIcon size="md" />}
  </Clickable>;
}

export function ServerWelcomeHeader({ guild, channel }: { guild: Guild; channel: Channel }) {
  const me = useCurrentUser();
  const old = timestampFromId(guild.id) < Date.now() - month;
  const steps = useSetupSteps(guild, channel, old);
  const [entrance] = useState(() => !me?.desktop && !me?.mobile && (guild.member_count ?? 0) <= 1 && !guild.icon && !guild.premium_subscription_count && !steps.some(({ key, done }) => done && key !== "app"));
  return <div className="serverWelcome" data-entrance={entrance} id={`chat-messages-${channel.id}-${channel.id}`}>
    <div className="serverWelcomeInner">
      <div className="serverWelcomeIntro"><Heading level={3} className="serverWelcomeTitle" variant="heading-xxl/medium">{tx("rkHVKf", { guildName: guild.name })}</Heading>
      <Text className="serverWelcomeText" variant="body-sm/normal">
        {t(old ? "gwyU/J" : guild.owner_id === me?.id ? "1ach9C" : "ezm+/j")}
        {steps.length > 0 && <> {tx("UOtD32", { guideURL, $link: (children, key) => <Anchor key={key} href={guideURL}>{children}</Anchor> })}</>}
      </Text></div>
      {steps.map(({ key, ...step }, order) => <SetupCard key={key} {...step} order={order} />)}
    </div>
  </div>;
}
