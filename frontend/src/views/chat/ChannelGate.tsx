import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { Anchor, Button, Clickable, Heading, Modal, Scroller, Text } from "@/components/common";
import { ChannelType, type Channel, type Guild } from "@/discord/types";
import { LockIcon } from "@/icons";
import { t, tx, type TagHandler } from "@/i18n";
import { canGoBack, goInHistory, navigate } from "@/router";
import { agreeToRestrictedContent, useAccess, setSpoilerAgreement, spoilerSource, type ChannelBarrier } from "@/stores/channelAccess";
import { Markdown, parseTopic } from "@/markdown";
import { openContentLink } from "@/markdown/links";
import { isThread } from "@/stores/channel";
import { useExperimentBucket } from "@/stores/experiments";
import { can } from "@/stores/permission";
import { ChannelIcon } from "@/views/guilds/ChannelIcon";
import { getGuild } from "@/stores/guild";
import { getMember } from "@/stores/member";
import { isSubscriptionChannel } from "@/stores/mediaPosts";
import { stopRolePreview } from "@/stores/actions/rolePreview";
import { getCurrentUserId } from "@/stores/user";
import { assetURL } from "@/utils/cdn";
import { hasPermission, parsePermissions, Permissions } from "@/utils/permissions";
import { openGuildSettings } from "@/views/guilds/settings";
import { RoleStorefront } from "@/views/roleSubscriptions";
import { AgeGateModal } from "@/views/authentication/AgeGate";
import { spaceGateCopy, spacesGated, useSpaceGatePolicy } from "@/views/authentication/spaceGate";
import { AgeVerification } from "@/views/familyCenter/AgeVerification";
import "./channelGate.css";

const AGE_RESTRICTED = 3;
const appealURL = "https://support.discord.com/hc/requests/new?ticket_form_id=1500000547262";
const gatedTypes: ReadonlySet<number> = new Set([ChannelType.GUILD_TEXT, ChannelType.GUILD_ANNOUNCEMENT, ChannelType.GUILD_APP]);
const helpURL = "https://support.discord.com/hc/articles/115000084051#h_5206f3f2-0ee4-4380-b50a-25319e45bc7c";
const helpLink: TagHandler = (children, key) => <Anchor key={key} href={helpURL}>{children}</Anchor>;

function back() {
  if (canGoBack()) goInHistory(-1);
  else navigate("/channels/@me", { replace: true });
}

interface GateProps {
  barrier: ChannelBarrier;
  channel?: Channel;
  guildId: string | null;
  dismiss?: () => void;
}

function SpoilerGate({ source, dismiss }: { source: Channel; dismiss: () => void }) {
  const nodes = useMemo(() => parseTopic(source.topic ?? ""), [source.topic]);
  const topic = useRef<HTMLDivElement>(null);
  const [truncated, setTruncated] = useState(false);
  const [expanded, setExpanded] = useState(false);
  useLayoutEffect(() => {
    const node = topic.current;
    setTruncated(node != null && node.scrollHeight - node.clientHeight > 1);
  }, [source.topic]);
  const markup = <Markdown nodes={nodes} channelId={source.id} guildId={source.guild_id} />;
  return <section className="channelGate spoilerGate" aria-label={t("TvUHTb")}>
    <div role="alert">
      <Heading variant="heading-xl/semibold" color="text-strong" className="spoilerGateTitle">
        <ChannelIcon channel={source} /><span>{source.name}</span>
      </Heading>
      {!!source.topic?.trim() && <>
        <div ref={topic} className="spoilerGateTopic">{markup}</div>
        {truncated && <Clickable className="spoilerGateExpand" onClick={() => setExpanded(true)}><Text variant="body-md/medium" color="text-brand">{t("/QvRak")}</Text></Clickable>}
        <div className="spoilerGateDivider" />
      </>}
      <Text variant="body-md/medium" color="text-subtle">{t("08bm2Z")}</Text>
      <div className="channelGateActions">
        <Button onClick={() => setSpoilerAgreement(source.id, true)}>{t("KmRwcW")}</Button>
        <Button variant="secondary" onClick={dismiss}>{t("/g10LC")}</Button>
      </div>
    </div>
    {expanded && <Modal title={t("X8jMDh")} size="medium" onClose={() => setExpanded(false)}>{markup}</Modal>}
  </section>;
}

function AdminGate({ teen }: { teen: boolean }) {
  const [verifying, setVerifying] = useState(false);
  return <section className="channelGate" aria-label={t("Zu/c2d")}>
    <div role="alert">
      <Heading variant="heading-xl/semibold" color="text-strong">{t("Zu/c2d")}</Heading>
      <Text variant="body-md/medium" color="text-subtle">{t(teen ? "JtvMPB" : "F1bZkG")}</Text>
      <div className="channelGateActions">
        <Button onClick={() => setVerifying(true)}>{t("FDSSia")}</Button>
        <Button variant="secondary" onClick={() => openContentLink(appealURL)}>{t("UThTzx")}</Button>
      </div>
    </div>
    {verifying && <AgeVerification onClose={() => setVerifying(false)} />}
  </section>;
}

function useAdminGate(guildId: string | null, channel?: Channel) {
  const policy = useSpaceGatePolicy();
  const levels = useExperimentBucket("2025-09-server-nsfw-level") === 1;
  const manages = useAccess(() => {
    const guild = getGuild(guildId);
    return guild?.nsfw_level === AGE_RESTRICTED && guild.owner_configured_content_level !== AGE_RESTRICTED && can(Permissions.MANAGE_GUILD, guild);
  });
  const text = channel && (isThread(channel) || gatedTypes.has(channel.type));
  const { status } = policy;
  if (!policy.rollout || !levels || !manages || !text || status === 3 || status === 4) return;
  return { teen: status === 2 || status === 5 };
}

function RestrictedGate({ space, guildId, channel, dismiss, prompt }: {
  space: "server" | "channel"; guildId: string | null; channel?: Channel; dismiss: () => void; prompt: boolean;
}) {
  const admin = useAdminGate(guildId, channel);
  return admin ? <AdminGate teen={admin.teen} /> : <SpaceGate space={space} guildId={guildId} dismiss={dismiss} prompt={prompt} />;
}

function SpaceGate({ space, guildId, dismiss, prompt }: { space: "server" | "channel"; guildId: string | null; dismiss: () => void; prompt: boolean }) {
  const policy = useSpaceGatePolicy();
  const unknown = policy.nsfwAllowed == null;
  const [asking, setAsking] = useState(() => prompt && (unknown || space === "server" && (policy.nsfwAllowed !== true || spacesGated(policy))));
  const [verifying, setVerifying] = useState(false);
  const copy = spaceGateCopy(policy, space);
  const guildName = getGuild(guildId)?.name ?? "";
  function agree() {
    if (copy.verify) setVerifying(true);
    else if (unknown) setAsking(true);
    else if (guildId) agreeToRestrictedContent(guildId);
  }
  const back = <Button key="back" variant={copy.emphasizeBack ? "brand" : "secondary"} onClick={dismiss}>{t(copy.disagreement)}</Button>;
  const confirm = copy.agreement && guildId && <Button key="confirm" variant={copy.emphasizeBack ? "secondary" : "brand"} onClick={agree}>{t(copy.agreement)}</Button>;
  return <section className="channelGate" aria-label={t(copy.title)}>
    <div role="alert">
      <Heading variant="heading-xl/semibold" color="text-strong">{t(copy.title)}</Heading>
      <Text variant="body-md/medium" color="text-subtle">{tx(copy.description, { helpURL, guildName, $link: helpLink })}</Text>
      <div className="channelGateActions">{copy.emphasizeBack ? <>{back}{confirm}</> : <>{confirm}{back}</>}</div>
    </div>
    {asking && <AgeGateModal source={space} onClose={() => setAsking(false)} onDismiss={dismiss} />}
    {verifying && <AgeVerification onClose={() => setVerifying(false)} />}
  </section>;
}

function SubscriptionGate({ guild, channel }: { guild: Guild; channel: Channel }) {
  const account = getCurrentUserId();
  const roles = new Set(channel.permission_overwrites?.filter((entry) => hasPermission(parsePermissions(entry.allow), Permissions.VIEW_CHANNEL)).map(({ id }) => id));
  return <Scroller className="channelGate-shop">
    <Heading variant="heading-xl/semibold">{tx("xHMpym", { serverName: guild.name, channelName: channel.name ?? "" })}</Heading>
    {account && <RoleStorefront guild={guild} account={account} embedded roles={roles} />}
  </Scroller>;
}

function TierPreview({ guildId }: { guildId: string }) {
  return <section className="channelGate" aria-label={t("8gJGPs")}>
    <div>
      <img src={assetURL("ca761ca633a6781b.svg")} alt="" />
      <Heading variant="heading-xl/semibold">{t("8gJGPs")}</Heading>
      <Text variant="body-sm/normal">{t("GpOWIi")}</Text>
      <div className="channelGateActions"><Button onClick={() => { stopRolePreview(guildId); openGuildSettings(guildId, "subscriptions-tiers"); }}>{t("I/XhUn")}</Button></div>
    </div>
  </section>;
}

export function ServerOutage() {
  return <section className="channelGate" aria-label={t("8LKchl")}>
    <div role="alert">
      <Heading variant="heading-lg/medium" color="text-strong">{t("m9gRVN")}</Heading>
      <Text>{t("wC3j56")}</Text>
    </div>
  </section>;
}

export function ChannelGate({ barrier, channel, guildId, dismiss }: GateProps) {
  const leave = dismiss ?? back;
  const source = barrier === "spoiler" && channel ? spoilerSource(channel) : undefined;
  if (source) return <SpoilerGate key={source.id} source={source} dismiss={leave} />;
  if (barrier === "preview" && guildId) return <TierPreview guildId={guildId} />;
  if (barrier === "guild" || barrier === "channel") {
    const guild = barrier === "guild";
    return <RestrictedGate key={guild ? guildId : channel?.id} space={guild ? "server" : "channel"} guildId={guildId} channel={channel} dismiss={leave} prompt={!dismiss} />;
  }
  const shop = channel?.guild_id === guildId && getGuild(guildId);
  if (barrier === "denied" && channel && shop && isSubscriptionChannel(shop, channel, getMember(shop.id, getCurrentUserId())?.roles ?? [])) {
    return <SubscriptionGate guild={shop} channel={channel} />;
  }
  return <section className="channelGate" aria-label={t("/YzI63")}>
    <div role="alert">
      <LockIcon size="custom" width={64} height={64} className="channelGateIcon" />
      <Heading variant="heading-xl/semibold" color="text-strong">{t("/YzI63")}</Heading>
      <Text color="text-subtle">{t("r0DLNm")}</Text>
      <div className="channelGateActions"><Button variant="secondary" onClick={leave}>{t("/g10LC")}</Button></div>
    </div>
  </section>;
}
