import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Anchor, Button, Heading, Modal, Spinner, Text } from "@/components/common";
import { t, tx } from "@/i18n";
import { CircleErrorIcon } from "@/icons";
import { channelInviteRules, inviteRoleAllowed, type ChannelInviteOptions } from "@/stores/actions/channelInvitePolicy";
import { canWriteIncident, useIncident } from "@/stores/actions/guildIncidents";
import { canManageChannelInvites, channelInviteSession, type GuildInvite } from "@/stores/actions/invites";
import { DiscordAPIError } from "@/stores/actions/messages";
import { getRoleAccess } from "@/stores/actions/roles";
import { useChannel } from "@/stores/channel";
import { useAccess } from "@/stores/channelAccess";
import { onDispatch } from "@/stores/dispatcher";
import { getEveryoneRole, useSortedRoles } from "@/stores/guild";
import { useLurkingStore } from "@/stores/lurking";
import { useMember } from "@/stores/member";
import { can, computePermissions } from "@/stores/permission";
import { useUserStore } from "@/stores/user";
import { Permissions } from "@/utils/permissions";
import { ChannelInviteModal } from "@/views/menus/InviteModal";
import { ChannelInviteRows } from "./ChannelInviteRows";
import type { ChannelSettingsPanelProps } from "./ChannelSettingsPanel";
import { openSecurityActions } from "./SecurityActions";
import { openGuildSettings } from "./settings";
import { canOpenGuildTab } from "./settings/access";
import "./channelInvites.css";

export function ChannelInvites(props: ChannelSettingsPanelProps) {
  const channel = useChannel(props.channel.id);
  const [login] = useState(useUserStore.getState().authSession);
  const [generation] = useState(useLurkingStore.getState().generation);
  const [sessionId] = useState(useLurkingStore.getState().sessionId);
  const connected = useLurkingStore((s) => s.connected && s.generation === generation && s.sessionId === sessionId);
  const allowed = useAccess(() => useUserStore.getState().authSession === login && canManageChannelInvites(props.guild.id, props.channel.id));
  if (!connected || !allowed || !channel) return <Text role="alert" color="text-feedback-critical">{t("RW4lJz")}</Text>;
  return <InvitePanel key={`${props.guild.id}:${channel.id}`} {...props} channel={channel} />;
}

function useInvites({ guild, channel, onState }: ChannelSettingsPanelProps) {
  const live = useRef(false);
  const [session] = useState(() => channelInviteSession(guild.id, channel.id, () => live.current));
  const [rows, setRows] = useState<GuildInvite[]>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [refresh, setRefresh] = useState(true);
  const queued = useRef(false);
  useLayoutEffect(() => {
    live.current = true;
    return () => { live.current = false; onState({ dirty: false, busy: false }); };
  }, [onState]);
  useLayoutEffect(() => { onState({ dirty: false, busy }); }, [onState, busy]);
  useEffect(() => onDispatch(({ t: type, d }) => {
    if (type !== "INVITE_CREATE" && type !== "INVITE_DELETE") return;
    if (!d || typeof d !== "object" || !("channel_id" in d) || d.channel_id !== channel.id ||
      ("guild_id" in d && d.guild_id !== guild.id)) return;
    queued.current = true;
    setRefresh(true);
  }), [guild.id, channel.id]);
  useEffect(() => {
    if (!refresh || busy) return;
    let active = true;
    setError("");
    async function load() {
      do {
        queued.current = false;
        try {
          const items = await session.list();
          if (active && !queued.current) setRows(items);
        } catch {
          if (active && !queued.current) setError(t("4sILBU"));
        }
      } while (active && queued.current);
      if (active) setRefresh(false);
    }
    void load();
    return () => { active = false; };
  }, [session, refresh, busy]);

  async function create(options: ChannelInviteOptions, initial = false) {
    setBusy(true);
    setError("");
    try {
      const invite = await session.create(options, initial);
      if (live.current) setRows((current) => [...(current?.filter((item) => item.code !== invite.code) ?? []), invite]);
      return invite;
    } finally { if (live.current) setBusy(false); }
  }
  async function revoke(invite: GuildInvite) {
    setBusy(true);
    setError("");
    try {
      await session.revoke(invite);
      if (live.current) setRows((current) => current?.filter((item) => item !== invite));
    } catch {
      if (live.current) setError(t("iLdiqY"));
    } finally { if (live.current) setBusy(false); }
  }
  return { rows: session.denied ? undefined : rows, busy, setBusy, error: session.denied ? t("RW4lJz") : error,
    loading: refresh && !busy, reload: () => setRefresh(true), create, revoke };
}

export function InviteLimit({ guildId, onClose }: { guildId: string; onClose(): void }) {
  const manager = useAccess(() => canOpenGuildTab(guildId, "invites"));
  if (!manager) return t("/FxH6G");
  function showInvites() {
    if (!canOpenGuildTab(guildId, "invites")) return;
    onClose();
    openGuildSettings(guildId, "invites");
  }
  return tx("H/RUY1", {
    inviteListHook: (children, key) => <button key={key} type="button" className="guilds-inlineLink wc-focus-ring" onClick={showInvites}>{children}</button>,
    inviteHelpHook: (children, key) => <Anchor key={key} href="https://support.discord.com/hc/en-us/articles/208866998-Invites-101">{children}</Anchor>,
  });
}

function InvitePanel(props: ChannelSettingsPanelProps) {
  const { guild, channel } = props;
  const { rows, busy, setBusy, error, loading, reload, create, revoke } = useInvites(props);
  const { permanent, invites } = useIncident(guild);
  const paused = permanent || invites > 0;
  const manager = useAccess(() => canWriteIncident(guild.id));
  const canCreate = useAccess(() => can(Permissions.CREATE_INSTANT_INVITE, channel));
  const permissions = useAccess(() => computePermissions(guild));
  const roles = useSortedRoles(guild.id);
  useMember(guild.id, useUserStore((s) => s.currentUserId));
  const rules = channelInviteRules(guild, channel, getEveryoneRole(guild.id), permissions);
  const [opening, setOpening] = useState(false);
  const [initial, setInitial] = useState<GuildInvite | null | "limit">();
  useEffect(() => { if (!canCreate || !rows) setInitial(undefined); }, [canCreate, rows]);
  async function open() {
    if (!canCreate || !rows || busy || opening || loading) return;
    setOpening(true);
    try { setInitial(await create({ max_age: rules.initialAge, max_uses: 0, temporary: false }, true)); }
    catch (error) { setInitial(error instanceof DiscordAPIError && error.code === 30016 ? "limit" : null); }
    finally { setOpening(false); }
  }
  const access = initial !== undefined ? getRoleAccess(guild.id) : null;
  const close = () => setInitial(undefined);
  return <section className="channelInvites">
    <Heading variant="heading-lg/semibold">{t("9F90ic")}</Heading>
    <Text variant="body-sm/normal" color="text-subtle">{canCreate ? tx("97VdNm", {
      onCreateInvite: "create", $link: (children, key) => <button type="button" className="guilds-inlineLink wc-focus-ring" key={key}
        disabled={busy || loading || !rows} aria-haspopup="dialog" onClick={open}>{children}</button>,
    }) : t("WDw38H")}</Text>
    <div className="channelInviteBar">
      <Button variant={paused ? "brand" : "danger"} size="small" disabled={!manager || busy} aria-haspopup="dialog"
        onClick={() => openSecurityActions(guild.id)}>{t(paused ? "/dbw3H" : "Uwsjn6")}</Button>
      {paused && <div className="channelInvitePause" role="status">
        <CircleErrorIcon size="custom" width={20} height={20} color="var(--icon-feedback-warning)" />
        <Text variant="body-sm/normal">{t(permanent ? "9GPbsV" : "2LLbj9")}</Text>
      </div>}
    </div>
    {error && <div className="guildSettingsFilter"><Text variant="body-sm/normal" className="guildSettingsName" role="alert" color="text-feedback-critical">{error}</Text>
      <Button variant="secondary" size="small" disabled={busy || loading} onClick={reload}>{t("w3ND8L")}</Button></div>}
    {(loading || rows) && <ChannelInviteRows linked={[channel]} guildId={guild.id} invites={rows} loading={loading} paused={paused}
      busy={busy} onBusy={setBusy} revoke={revoke} />}
    {opening && <Modal title={t("1UgGdm", { groupname: guild.name })} size="small" dismissable={false} onClose={() => setOpening(false)}>
      <Spinner type="spinningCircle" aria-label={t("pfChQr")} />
    </Modal>}
    {canCreate && rows && !opening && initial !== undefined && <ChannelInviteModal channel={channel} guild={guild} onClose={close}
      settings={{ initial, rows, rules, roles: access ? roles.filter((role) => inviteRoleAllowed(access, role)) : [], create,
        limitMessage: <InviteLimit guildId={guild.id} onClose={close} /> }} />}
  </section>;
}
