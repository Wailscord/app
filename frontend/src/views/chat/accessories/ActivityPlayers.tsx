import { useEffect, useMemo, useState } from "react";
import { OverflowCount, Text } from "@/components/common";
import { useReducedMotion } from "@/components/common/useReducedMotion";
import type { EmbeddedActivityInstance } from "@/discord/embeddedActivities";
import type { User } from "@/discord/types";
import { t } from "@/i18n";
import { GameControllerIcon, MusicIcon, PaperIcon, ScreenStreamIcon } from "@/icons";
import { useMember } from "@/stores/member";
import { getActivities, usePresenceStore } from "@/stores/presence";
import { getUser, useUserStore } from "@/stores/user";
import { displayAvatarURL } from "@/utils/cdn";

export function PlayerAvatar({ user, guildId, size = 16 }: { user: User; guildId: string | null; size?: number }) {
  const member = useMember(guildId, user.id);
  return <img alt={user.username} width={size} height={size} draggable={false} src={displayAvatarURL(user, member, guildId, false, size)} />;
}

export function PlayerPile({ users, guildId }: { users: User[]; guildId: string | null }) {
  const overflow = users.length > 6;
  return <span className="appEmbedPlayers">
    {(overflow ? users.slice(0, 5) : users).map((user) => <PlayerAvatar key={user.id} user={user} guildId={guildId} />)}
    {overflow && <span className="appEmbedMore"><OverflowCount count={users.length - 5} /></span>}
  </span>;
}

export function Runtime({ start }: { start: number }) {
  const reduced = useReducedMotion();
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    let timer: number;
    function update() {
      clearInterval(timer);
      setNow(Date.now());
      timer = window.setInterval(() => setNow(Date.now()), reduced || !document.hasFocus() ? 15_000 : 1000);
    }
    update();
    window.addEventListener("focus", update);
    window.addEventListener("blur", update);
    return () => { clearInterval(timer); window.removeEventListener("focus", update); window.removeEventListener("blur", update); };
  }, [reduced]);
  const elapsed = Math.max(0, Math.floor((now - start) / 1000));
  const hours = Math.floor(elapsed / 3600);
  const pad = (value: number) => String(value).padStart(2, "0");
  return <>{hours > 0 && `${pad(hours)}:`}{pad(Math.floor(elapsed / 60) % 60)}:{pad(elapsed % 60)}</>;
}

export function ActivityPlayers({ instance, summary = false }: { instance: EmbeddedActivityInstance; summary?: boolean }) {
  const ids = useMemo(() => new Set(instance.participants.map((p) => p.user_id)), [instance]);
  const users = useUserStore((s) => s.v);
  const participants = useMemo(() => Array.from(ids, getUser).filter((user) => user != null), [ids, users]);
  const activity = usePresenceStore(() => {
    if (summary) return;
    for (const id of ids) {
      const match = getActivities(id).find((row) => row.application_id === instance.application_id);
      if (match) return match;
    }
  });
  const start = activity?.timestamps?.start ?? activity?.created_at;
  const Icon = activity?.type === 1 ? ScreenStreamIcon : activity?.type === 2 ? MusicIcon : GameControllerIcon;
  return <>
    {activity?.details != null && <Text tag="span" className="appEmbedPresence" variant="body-xs/medium" color="none">
      {start != null && Number.isFinite(start) && <span><Icon size="xxs" /><Runtime start={start} /></span>}
      <span><PaperIcon size="xxs" /><span className="appEmbedDetail">{activity.details}</span></span>
    </Text>}
    {participants.length > 0 && <Text tag="span" className="appEmbedCount" variant="body-xs/normal" color="none">
      <PlayerPile users={participants} guildId={instance.location.guild_id ?? null} />
      {t(activity?.type === 1 ? "tyCw2q" : activity?.type === 2 ? "2l8yka" : "yJj035", { count: participants.length })}
    </Text>}
  </>;
}
