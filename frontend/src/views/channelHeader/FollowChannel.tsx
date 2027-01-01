import { useContext, useMemo, useState } from "react";
import { Button, Heading, Modal, Select, Text, Tooltip } from "@/components/common";
import { ChannelType, type Channel, type Guild } from "@/discord/types";
import { t } from "@/i18n";
import { getTheme, isAgeRestrictedChannel, isUnavailable, useCan, useChannel, useChannelStore, useGuild, useGuildStore, useMemberStore, useUserSetting, useUserStore } from "@/stores";
import { followChannel, getFollowDestinations, lastFollowDestination } from "@/stores/actions/followChannel";
import { DiscordAPIError } from "@/stores/actions/messages";
import { assetURL, guildIconURL, Permissions } from "@/utils";
import { ChannelIcon, channelTypeIcon } from "@/views/guilds/ChannelIcon";
import { guildAcronym } from "@/views/guilds/ordering";
import { HeaderIcon, HeaderMenuContext } from "./HeaderIcon";
import "./followChannel.css";

const praise = {
  lines: ["w2o/60", "FiAvKg", "vKUFek", "veQl5T", "Pxb7BR", "W03w++", "95HTb5", "+XFelz", "hedHel", "jgC65t"],
  art: {
    dark: ["36668e0a5832822f.svg", "3a31d989497ba4f1.svg", "f959ee6e6a8d2d0b.svg"],
    light: ["6dadee9234160dc1.svg", "62d886a31822c89a.svg", "377cb29b8f197452.svg"],
  },
} as const;

function GuildImage({ guild }: { guild: Guild }) {
  const src = guildIconURL(guild, 64);
  return src ? <img className="followChannelGuild" alt="" src={src} /> :
    <span className="followChannelGuild" aria-hidden>{guildAcronym(guild.name).slice(0, 3)}</span>;
}

function ChannelName({ channel }: { channel: Channel }) {
  return <span className="followChannelOption"><ChannelIcon channel={channel} /><span className="followChannelName">{channel.name}</span></span>;
}

function FollowBand({ channel, guild }: { channel: Channel; guild: Guild }) {
  const art = useUserSetting(getTheme) === "light" ? "9b2c01218d4ab2ff.svg" : "ef95e909088f721c.svg";
  return <div className="followBand" style={{ backgroundImage: `url("${assetURL(art)}")` }}>
    <GuildImage guild={guild} />
    <div className="followBandChannel"><div><ChannelIcon channel={channel} /><Text variant="body-md/medium" lineClamp={1}>{channel.name}</Text></div></div>
  </div>;
}

function FollowedResult({ onClose }: { onClose: () => void }) {
  const [luck] = useState(Math.random);
  const theme = useUserSetting(getTheme) === "light" ? "light" : "dark";
  const pick = <T,>(list: readonly T[]) => list[Math.floor(luck * list.length)];
  return <div className="followChannelResult" role="status">
    <img src={assetURL(pick(praise.art[theme]))} alt="" />
    <Heading variant="heading-xl/semibold">{t(pick(praise.lines))}</Heading>
    <Text variant="body-md/medium" color="text-muted">{t("2QbSea")}</Text>
    <Button onClick={onClose}>{t("+IrDzN")}</Button>
  </div>;
}

export function FollowModal({ channel, guild, userId, onClose }: { channel: Channel; guild: Guild; userId: string; onClose: () => void }) {
  const guildVersion = useGuildStore((s) => s.v);
  const channelVersion = useChannelStore((s) => s.v);
  const memberVersion = useMemberStore((s) => s.v);
  const userVersion = useUserStore((s) => s.v);
  const destinations = useMemo(getFollowDestinations, [guildVersion, channelVersion, memberVersion, userVersion]);
  const [selection, setSelection] = useState(() => {
    const last = lastFollowDestination(userId);
    return last && destinations.get(last.guildId)?.channels.some((c) => c.id === last.channelId) ? last : null;
  });
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const server = selection && destinations.get(selection.guildId);
  const target = server?.channels.find((c) => c.id === selection?.channelId);
  const unavailable = !destinations.size ? t("6b6QoF") : selection && !target ? t("RW4lJz") : null;

  function selectGuild(guildId: string) {
    const channels = destinations.get(guildId)?.channels;
    if (!channels || (guildId === selection?.guildId && target)) return;
    const channel = channels.find((c) => c.name === "general") ?? channels[0];
    setSelection({ guildId, channelId: channel.id });
    setError(null);
  }

  async function submit() {
    if (!selection || !target || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      await followChannel(userId, channel.id, selection);
      setDone(true);
    } catch (err) {
      if (err instanceof DiscordAPIError && err.code === 30007) setError(t("1eZ4aB"));
      else if (err instanceof DiscordAPIError && err.status === 403) setError(t("RW4lJz"));
      else setError(t("LgwhuN"));
    } finally {
      setSubmitting(false);
    }
  }

  if (done) return <Modal aria-label={t("3aOv+h")} onClose={onClose} size="small" className="followedModal"><FollowedResult onClose={onClose} /></Modal>;

  return <Modal onClose={onClose} dismissable={!submitting} aria-label={t("mvPFbA")} className="followModal"
    footer={<>
      <Button variant="secondary" disabled={submitting} onClick={onClose}>{t("ETE/oC")}</Button>
      <Button disabled={!target || submitting} submitting={submitting} onClick={() => void submit()}>{t("3aOv+h")}</Button>
    </>}>
    <FollowBand channel={channel} guild={guild} />
    <div className="followChannelForm">
      <div className="followChannelIntro">
        <Heading variant="heading-lg/semibold">{t("mvPFbA")}</Heading>
        <Text variant="body-sm/normal" color="text-muted">{t("kbpkxJ")}</Text>
        {isAgeRestrictedChannel(channel) && <Text variant="body-sm/normal" color="text-feedback-critical">{t("DrNm/5")}</Text>}
      </div>
      <div className="followChannelField">
        <Text variant="body-md/medium" color="text-strong">{t("xFn72s")}</Text>
        <Select aria-label={t("xFn72s")} value={server?.guild.id} placeholder={t("oPPY7R")} disabled={!destinations.size || submitting}
          options={Array.from(destinations.values(), ({ guild }) => ({ value: guild.id, label: <span className="followChannelOption"><GuildImage guild={guild} /><span className="followChannelName">{guild.name}</span></span> }))}
          onChange={selectGuild} />
      </div>
      <div className="followChannelField">
        <Text variant="body-md/medium" color="text-strong">{t("PDn2fR")}</Text>
        <Select aria-label={t("PDn2fR")} value={target?.id} placeholder={t("tli+P1")} disabled={!server || submitting}
          options={server?.channels.map((c) => ({ value: c.id, label: <ChannelName channel={c} /> })) ?? []}
          onChange={(channelId) => {
            if (server) setSelection({ guildId: server.guild.id, channelId });
            setError(null);
          }} />
      </div>
      <Text variant="body-sm/normal" role={unavailable || error ? "alert" : undefined} color={unavailable || error ? "text-feedback-critical" : "text-muted"}>
        {unavailable ?? error ?? t("Z0quyN")}
      </Text>
    </div>
  </Modal>;
}

function FollowButton({ channel, guild, userId }: { channel: Channel; guild: Guild; userId: string }) {
  const [open, setOpen] = useState(false);
  const inMenu = useContext(HeaderMenuContext) != null;
  return <>
    {inMenu ? <HeaderIcon icon={channelTypeIcon(channel)} label={t("3aOv+h")} onClick={() => setOpen(true)} /> : <Tooltip text={t("Hl0Mqh")} position="bottom" labelChild={false} shouldShow={!open}>
      <Button className="followChannelButton" size="small" variant="secondary" aria-haspopup="dialog" onClick={() => setOpen(true)}>{t("3aOv+h")}</Button>
    </Tooltip>}
    {open && <FollowModal channel={channel} guild={guild} userId={userId} onClose={() => setOpen(false)} />}
  </>;
}

export function FollowChannel({ channel }: { channel: Channel }) {
  const userId = useUserStore((s) => s.currentUserId);
  const current = useChannel(channel.id);
  const guild = useGuild(current?.guild_id);
  const unavailable = useGuildStore(() => guild && isUnavailable(guild.id));
  const visible = useCan(Permissions.VIEW_CHANNEL, current);
  if (!userId || !guild || unavailable || !visible || current?.type !== ChannelType.GUILD_ANNOUNCEMENT) return null;
  return <FollowButton key={`${userId}:${current.id}`} channel={current} guild={guild} userId={userId} />;
}
