import { useCallback, useEffect, useMemo, useState } from "react";
import { Avatar, Popout, Spinner, Text } from "@/components/common";
import { useReducedMotion } from "@/components/common/useReducedMotion";
import type { Channel, Guild, User } from "@/discord/types";
import { t } from "@/i18n";
import { ChevronSmallRightIcon, GroupIcon, UserPlusIcon, XSmallIcon } from "@/icons";
import { getMembers, useCan, useGuild, useMemberStore, useStatus, useVoiceStateStore } from "@/stores";
import { sendInviteLink, voiceSuggestions } from "@/stores/actions/inviteFriends";
import { createInvite } from "@/stores/actions/invites";
import { computePermissions } from "@/stores/permission";
import { loadUserAffinities, useUserAffinities } from "@/stores/userAffinities";
import { userAvatarURL } from "@/utils/cdn";
import { userName } from "@/utils/names";
import { hasPermission, Permissions } from "@/utils/permissions";
import { useLiveVoice } from "@/views/audio/liveVoice";
import { openInviteModal } from "@/views/menus/InviteFriends";
import { presenceToAvatarStatus } from "@/views/profile/useProfileData";
import "./voiceInviteSuggestions.css";

const lifetime = 10_000;
let dismissed: string | undefined;
useLiveVoice.subscribe(({ call }) => { if (dismissed && call?.channelId !== dismissed) dismissed = undefined; });

function Suggestion({ user, invite }: { user: User; invite(): Promise<string | undefined> }) {
  const status = useStatus(user.id);
  const [state, setState] = useState<"sending" | "sent">();
  const name = userName(user);
  async function send() {
    if (state) return;
    setState("sending");
    const code = await invite();
    setState(code && await sendInviteLink({ id: user.id, user }, code) ? "sent" : undefined);
  }
  return <li><button type="button" className="voiceSuggestion wc-focus-ring" aria-label={`${t("jYnGPG")} ${name}`} aria-disabled={!!state} onClick={() => void send()}>
    <Avatar size={24} src={userAvatarURL(user, false, 48)} status={status === "offline" ? undefined : presenceToAvatarStatus(status, false)} aria-hidden />
    <Text className="voiceSuggestionName" variant="body-sm/medium" lineClamp={1}>{name}</Text>
    {state === "sending" ? <Spinner type="pulsingEllipsis" /> : state === "sent" ? <Text variant="body-xs/medium" color="text-muted">{t("8BEiNn")}</Text> :
      <UserPlusIcon size="sm" />}
  </button></li>;
}

function Suggestions({ channel, guild, close }: { channel: Channel; guild: Guild; close(): void }) {
  const revision = [useMemberStore((s) => s.v), useVoiceStateStore((s) => s.v), useUserAffinities((s) => s.v)].join();
  const users = useMemo(() => voiceSuggestions(channel.id, getMembers(guild.id).map((member) => member.user_id),
    (user) => hasPermission(computePermissions(channel, user.id), Permissions.VIEW_CHANNEL | Permissions.CONNECT)),
  [channel, guild.id, revision]);
  const [link] = useState<{ code?: Promise<string | undefined> }>({});
  function invite() {
    link.code ??= createInvite(guild.id, channel.id, { validate: null }).then((created) => created.code, () => { link.code = undefined; return undefined; });
    return link.code;
  }
  useEffect(() => { void loadUserAffinities(); }, []);
  return <div role="dialog" aria-label={t("o53CL2")} className="voiceSuggestions"><ul>
    {users.map((user) => <Suggestion key={user.id} user={user} invite={invite} />)}
    <li><button type="button" className="voiceSuggestion wc-focus-ring" onClick={() => { close(); openInviteModal(guild, channel); }}>
      <span className="voiceSuggestionMore"><GroupIcon size="custom" width={16} height={16} /></span>
      <Text className="voiceSuggestionName" variant="body-sm/medium" lineClamp={1}>{t("NOP3Ry")}</Text>
    </button></li>
  </ul></div>;
}

function Entry({ channel, guild, dismiss }: { channel: Channel; guild: Guild; dismiss(): void }) {
  const [open, setOpen] = useState(false);
  const [row, setRow] = useState(false);
  const [list, setList] = useState(false);
  const [pinned, setPinned] = useState(false);
  const still = useReducedMotion();
  const active = row || list || pinned;
  useEffect(() => {
    if (active) return setOpen(true);
    const timer = setTimeout(() => setOpen(false), 150);
    return () => clearTimeout(timer);
  }, [active]);
  useEffect(() => {
    if (active || still) return;
    const timer = setTimeout(dismiss, lifetime);
    return () => clearTimeout(timer);
  }, [active, still, dismiss]);
  const close = useCallback(() => { setOpen(false); setList(false); setPinned(false); }, []);
  return <Popout position="right" align="top" spacing={17} shouldShow={open} onRequestClose={close} renderPopout={() =>
    <div onPointerEnter={() => setList(true)} onPointerLeave={() => setList(false)}><Suggestions channel={channel} guild={guild} close={close} /></div>}>
    <div className="voiceSuggestEntry" onPointerEnter={() => setRow(true)} onPointerLeave={() => setRow(false)}>
      <button type="button" className="voiceSuggestInvite wc-focus-ring" aria-label={t("F3qiJr")} onClick={() => openInviteModal(guild, channel)}>
        <span className="voiceSuggestTimer" data-running={!active && !still || undefined}><UserPlusIcon size="custom" width={14} height={14} /></span>
        <Text variant="body-sm/medium" lineClamp={1}>{t("EE+P0H")}</Text>
      </button>
      {active ? <button type="button" className="voiceSuggestSide wc-focus-ring" aria-label={t("cpT0Cq")} onClick={dismiss}><XSmallIcon size="xs" /></button> :
        <button type="button" className="voiceSuggestSide wc-focus-ring" aria-label={t("o53CL2")} onClick={() => setPinned(true)}><ChevronSmallRightIcon size="xs" /></button>}
    </div>
  </Popout>;
}

export function VoiceInviteSuggestions({ channel }: { channel: Channel }) {
  const guild = useGuild(channel.guild_id);
  const joined = useLiveVoice((s) => s.call?.channelId === channel.id);
  const allowed = useCan(Permissions.CREATE_INSTANT_INVITE, channel);
  const [, refresh] = useState(0);
  const dismiss = useCallback(() => { dismissed = channel.id; refresh((n) => n + 1); }, [channel.id]);
  if (!guild || !joined || !allowed || dismissed === channel.id) return null;
  return <Entry channel={channel} guild={guild} dismiss={dismiss} />;
}
