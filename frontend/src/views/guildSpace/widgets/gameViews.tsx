import { Avatar, Button, Modal, Spinner, Text } from "@/components/common";
import { t } from "@/i18n";
import { DenyIcon, EyeSlashIcon, GameControllerIcon } from "@/icons";
import { errorText } from "@/platform/native";
import { isBlocked, isBlockedOrIgnored, isIgnored, useCurrentUser, useMember, useRelationshipStore, useUser } from "@/stores";
import { requestMembers } from "@/stores/actions/members";
import { applicationIconURL, displayName, userAvatarURL } from "@/utils";
import { openGameProfile } from "@/views/gameProfile/open";
import { openUserProfileModal } from "@/views/profile";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { gameAssetURL } from "../../gameProfile/media";
import { canOpenGameProfile } from "@/discord/games";
import { fetchWidgetGames, type ResolvedGame } from "./actions";

export function useGames(ids: readonly string[]) {
  const key = [...new Set(ids)].join(",");
  const user = useCurrentUser();
  const [revision, setRevision] = useState(0);
  const [resource, setResource] = useState<{ key: string; account: string; games?: Map<string, ResolvedGame>; error?: string }>();
  useEffect(() => {
    if (!user) return;
    let active = true;
    fetchWidgetGames(key ? key.split(",") : []).then((games) => {
      if (active) setResource({ key, account: user.id, games });
    }, (error) => { if (active) setResource({ key, account: user.id, error: errorText(error) }); });
    return () => { active = false; };
  }, [key, user?.id, revision]);
  const current = resource?.key === key && resource.account === user?.id ? resource : undefined;
  return { games: current?.games, error: current?.error, retry: () => { setResource(undefined); setRevision((value) => value + 1); } };
}

export function useWidgetMembers(guildId: string, ids: readonly string[]) {
  const key = [...new Set(ids)].join(",");
  useEffect(() => { if (key) requestMembers(guildId, key.split(",")); }, [guildId, key]);
}

export function useFloatingSelf(...content: unknown[]) {
  const ownRow = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const [floatingSelf, setFloatingSelf] = useState<"top" | "bottom" | null>(null);
  useEffect(() => {
    const row = ownRow.current, root = scroller.current;
    if (!row || !root) { setFloatingSelf(null); return; }
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry?.rootBounds) return;
      setFloatingSelf(entry.intersectionRatio >= .99 ? null : entry.boundingClientRect.top < entry.rootBounds.top ? "top" : "bottom");
    }, { root, threshold: [0, .99, 1] });
    observer.observe(row);
    return () => observer.disconnect();
  }, content);
  return { ownRow, scroller, floatingSelf };
}

export function WidgetIdentity({ guildId, userId, suffix = false, secondary, rank, children }: { guildId: string; userId: string; suffix?: boolean; secondary?: ReactNode; rank?: number | null; children?: ReactNode }) {
  const user = useUser(userId);
  const member = useMember(guildId, userId);
  useRelationshipStore((state) => state.v);
  const blocked = isBlocked(userId), ignored = isIgnored(userId);
  const hidden = blocked || ignored;
  const name = blocked ? t("I3YOjC") : ignored ? t("CfMzwe") : displayName(user, member);
  if (!user && !hidden) return null;
  return <div className="hubUserRow" data-self={suffix || undefined}>
    <button className="hubIdentity" type="button" disabled={!user || hidden} onClick={() => openUserProfileModal(userId, guildId, "activity")}>
      {rank === null && <span className="hubRank" aria-label={t("oHdW+u")}>?</span>}
      {rank != null && <span className="hubRank" aria-label={t("I4JiAQ", { rank })}>{rank}</span>}
      {hidden ? <span className="hubRedacted">{blocked ? <DenyIcon size="sm" /> : <EyeSlashIcon size="sm" />}</span> : <Avatar size={32} src={user ? userAvatarURL(user, false, 64) : undefined} aria-hidden />}
      <span className="hubIdentityText"><Text tag="span" variant="body-sm/semibold">{suffix && !hidden ? t("subXXA", { name }) : name}</Text>{!hidden && secondary}</span>
    </button>
    {!hidden && children}
  </div>;
}

export function GameButton({ resolved, compact = false, fallback }: { resolved?: ResolvedGame; compact?: boolean; fallback?: () => void }) {
  const user = useCurrentUser();
  if (!resolved) return compact ? null : <div className="hubGameCard"><GameControllerIcon size="lg" /><Text>{t("GIWFlF")}</Text></div>;
  const { application, game } = resolved;
  const enabled = game != null && canOpenGameProfile(game, user?.nsfw_allowed);
  const name = game?.name ?? application.name;
  const image = gameAssetURL(game?.id ?? application.id, compact ? game?.media?.icon : game?.media?.cover) ?? gameAssetURL(game?.id ?? application.id, game?.media?.icon, compact ? 32 : 256) ?? (application.icon ? applicationIconURL(application.id, application.icon, compact ? 32 : 256) : undefined);
  const content = <>{image ? <img src={image} alt="" loading="lazy" /> : <GameControllerIcon size={compact ? "xs" : "lg"} />}{!compact && <Text tag="span" variant="body-sm/semibold">{name}</Text>}</>;
  return enabled || fallback ? <button className={compact ? "hubGameIcon" : "hubGameCard"} type="button" aria-label={t("8QLQB+", { gameName: name })} title={name} onClick={() => {
    if (enabled && game) openGameProfile(game.id, { game }); else fallback?.();
  }}>{content}</button> : <div className={compact ? "hubGameIcon" : "hubGameCard"} title={name}>{content}</div>;
}

export function Players({ guildId, userIds, total, label }: { guildId: string; userIds: string[]; total: number; label: string }) {
  const [open, setOpen] = useState(false);
  useRelationshipStore((state) => state.v);
  const visible = userIds.filter((id) => !isBlockedOrIgnored(id)).slice(0, 5);
  const overflow = Math.max(0, total - visible.length);
  return <>
    <Button size="small" variant="secondary" disabled={!visible.length} aria-label={label} onClick={() => setOpen(true)}>{total}</Button>
    {open && <Modal title={label} onClose={() => setOpen(false)} size="small"><div className="hubWidgetList">{visible.map((id) => <WidgetIdentity key={id} guildId={guildId} userId={id} />)}{overflow > 0 && <Text color="text-subtle">{t("F6iMs4", { count: overflow })}</Text>}</div></Modal>}
  </>;
}

export function GameLoadError({ error, retry }: { error?: string; retry: () => void }) {
  return error ? <div className="hubWidgetState"><Text role="alert" color="text-feedback-critical">{error}</Text><Button variant="secondary" size="small" onClick={retry}>{t("w3ND8L")}</Button></div> : <Spinner />;
}
