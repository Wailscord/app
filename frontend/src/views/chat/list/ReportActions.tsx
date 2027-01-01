import { useEffect, useState, type ComponentType } from "react";
import { useDeadline } from "@/components/common/useDeadline";
import { Button, Checkbox, ConfirmModal, Text, Tooltip } from "@/components/common";
import type { Channel, Message } from "@/discord/types";
import { CheckmarkLargeIcon, ClockIcon, HammerIcon, TrashIcon, UserMinusIcon, type IconProps } from "@/icons";
import { t } from "@/i18n";
import { getChannel, getGuild, isArchivedThread, useMember, useMessage, useUser } from "@/stores";
import { banSearch, searchGuildBans } from "@/stores/actions/moderation";
import { deleteMessage } from "@/stores/actions";
import { reopenThread } from "@/stores/actions/channels";
import { api } from "@/stores/actions/messages";
import { resolveFlag } from "@/stores/actions/modReports";
import { useAccess } from "@/stores/channelAccess";
import { refreshed } from "@/stores/copyRefresh";
import { readJSON, writeJSON } from "@/stores/core";
import { onDispatch } from "@/stores/dispatcher";
import { useUserStore } from "@/stores/user";
import { canModerateMember } from "@/views/composer/autocomplete/moderationCommands";
import { showActionError } from "@/views/menus/alert";
import { openModal } from "@/views/menus/shared";
import { openModerationModal } from "@/views/profile/moderation";
import { canDeleteMessage } from "../message/actions";
import { MessagePreview } from "../MessagePreview";

const SKIP_CONFIRM = "report_to_mod_dont_show_resolve_confirm";

function ToolButton({ icon, label, disabled, busy, onClick }: {
  icon: ComponentType<IconProps>; label: string; disabled?: boolean; busy?: boolean; onClick(): void;
}) {
  return <Tooltip text={label}><span>
    <Button size="small" variant="secondary" icon={icon} aria-label={label} disabled={disabled} submitting={busy} onClick={onClick} />
  </span></Tooltip>;
}

function useReportedMessage(ref: Message["message_reference"]) {
  const channelId = ref?.channel_id, messageId = ref?.message_id;
  const stored = useMessage(channelId ?? "", messageId ?? "");
  const [fetched, setFetched] = useState<Message | null>();
  const missing = !stored && !!channelId && !!messageId;
  useEffect(() => {
    if (!missing) return;
    let live = true;
    const owner = useUserStore.getState().authSession;
    api<Message[]>("GET", `/channels/${channelId}/messages`, undefined, { around: [messageId], limit: ["10"] }).then((rows) => {
      if (live && useUserStore.getState().authSession === owner) setFetched(rows.find((row) => row.id === messageId && row.channel_id === channelId) ?? null);
    }, () => { if (live) setFetched(null); });
    return () => { live = false; };
  }, [missing, channelId, messageId]);
  useEffect(() => onDispatch(({ t: type, d: data }) => {
    if (type === "MESSAGE_DELETE" && (data as { id?: string }).id === messageId) setFetched(null);
  }), [messageId]);
  return stored ?? fetched;
}

function DeleteFlagged({ message, channel, post, close }: { message: Message; channel: Channel; post: Channel; close(): void }) {
  const open = !isArchivedThread(post);
  const [resolve, setResolve] = useState(open);
  return <ConfirmModal title={t("MWMcg7")} subtitle={t("AMvpS4")} confirmText={t("oyYWHE")} variant="danger" onClose={close} onConfirm={async () => {
    try {
      await reopenThread(message.channel_id);
      await deleteMessage(message.channel_id, message.id);
      if (open && resolve) await resolveFlag(post.id);
    } catch (error) { showActionError(error); }
  }}>
    <div className="messageDialogPreview" inert><MessagePreview message={message} channel={channel} rich cozy /></div>
    {open && <div className="messageDialogExtra"><Checkbox checked={resolve} onChange={setResolve}>{t(refreshed("8yIKem", "1q35pq"))}</Checkbox></div>}
  </ConfirmModal>;
}

function DeleteTool({ message, post }: { message: Message; post: Channel }) {
  const target = useReportedMessage(message.message_reference);
  const channel = getChannel(target?.channel_id);
  const allowed = useAccess(() => !target || canDeleteMessage(target));
  if (!allowed) return null;
  return <ToolButton icon={TrashIcon} label={t(target ? "Uj6oD4" : "0IZbwC")} disabled={!target || !channel} onClick={() => {
    if (target && channel) openModal((close) => <DeleteFlagged message={target} channel={channel} post={post} close={close} />);
  }} />;
}

function useBanned(guildId: string, userId: string, enabled: boolean) {
  const [banned, setBanned] = useState<boolean>();
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    searchGuildBans(guildId, banSearch(userId))
      .then((rows) => { if (live) setBanned(rows.some(({ user }) => user.id === userId)); }, () => { if (live) setBanned(false); });
    const stop = onDispatch(({ t: type, d: data }) => {
      const event = data as { guild_id?: string; user?: { id: string } };
      if (event.guild_id !== guildId || event.user?.id !== userId) return;
      if (type === "GUILD_BAN_ADD") setBanned(true);
      if (type === "GUILD_BAN_REMOVE") setBanned(false);
    });
    return () => { live = false; stop(); };
  }, [guildId, userId, enabled]);
  return banned;
}

function MemberTools({ userId, post, guildId }: { userId: string; post: Channel; guildId: string }) {
  const user = useUser(userId);
  const member = useMember(guildId, userId);
  const allow = (kind: "ban" | "kick" | "timeout") => user != null && canModerateMember(guildId, kind, userId);
  const canBan = useAccess(() => allow("ban")), canKick = useAccess(() => allow("kick")), canTimeOut = useAccess(() => allow("timeout"));
  const banned = useBanned(guildId, userId, canBan);
  const until = Date.parse(member?.communication_disabled_until ?? "");
  const timedOut = until > Date.now();
  useDeadline(timedOut ? until : Infinity);
  if (!user) return null;
  const open = (kind: "ban" | "kick" | "timeout") => openModerationModal(kind, guildId, user, post.id);
  return <>
    {canBan && <ToolButton icon={HammerIcon} label={t(banned ? "dpfwQ1" : "ASv23S")} disabled={banned !== false} busy={banned == null} onClick={() => open("ban")} />}
    {canKick && <ToolButton icon={UserMinusIcon} label={t(member ? "snp/lJ" : "Ux67nW")} disabled={!member} onClick={() => open("kick")} />}
    {canTimeOut && member && <ToolButton icon={ClockIcon} label={t(timedOut ? "6uMZbv" : "Sgg/uI")} disabled={timedOut} onClick={() => open("timeout")} />}
  </>;
}

export function ReportTools({ message, post }: { message: Message; post: Channel }) {
  const { guild_id: guildId } = post;
  if (!guildId || !getGuild(guildId)) return null;
  return message.message_snapshots?.map(({ moderator_report: report }, index) => <span key={index} className="reportTools">
    <DeleteTool message={message} post={post} />
    {report?.reported_user_id && <MemberTools userId={report.reported_user_id} post={post} guildId={guildId} />}
  </span>);
}

function ConfirmResolve({ close, resolve }: { close(): void; resolve(): void }) {
  const [skip, setSkip] = useState(false);
  return <ConfirmModal title={t("8R4euh")} subtitle={t("xgOraS")} confirmText={t("ctefO2")} onClose={close} onConfirm={() => {
    if (skip) writeJSON(SKIP_CONFIRM, true);
    resolve();
  }}><Checkbox checked={skip} onChange={setSkip}><Text tag="span" color="text-subtle">{t("3puq5c")}</Text></Checkbox></ConfirmModal>;
}

export function ResolveFlag({ post }: { post: Channel }) {
  const [busy, setBusy] = useState(false);
  const resolved = isArchivedThread(post);
  const owner = useUserStore((s) => s.authSession);
  function resolve() {
    if (useUserStore.getState().authSession !== owner) return;
    setBusy(true);
    void resolveFlag(post.id).catch(showActionError).finally(() => setBusy(false));
  }
  return <Button size="small" variant="secondary" icon={CheckmarkLargeIcon} disabled={resolved} submitting={busy} onClick={() => {
    if (readJSON(SKIP_CONFIRM, false)) resolve();
    else openModal((close) => <ConfirmResolve close={close} resolve={resolve} />);
  }}>{t(resolved ? "2Y4vkk" : "YIbR4r")}</Button>;
}
