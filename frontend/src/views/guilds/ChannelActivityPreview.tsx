import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { OverflowCount, AnchoredLayer, Button, Tooltip, useClickOutside, useEscapeLayer } from "@/components/common";
import { sameActivity } from "@/discord/embeddedActivities";
import type { ApplicationRecord } from "@/discord/games";
import type { Activity, Channel } from "@/discord/types";
import { t } from "@/i18n";
import { UnknownGameIcon } from "@/icons";
import { useMainActivityStore } from "@/stores/actions/mainActivity";
import { roomJoin, roomLeader, type ChannelRoom } from "@/stores/channelRooms";
import { useMember } from "@/stores/member";
import { getActivities, usePresenceStore } from "@/stores/presence";
import { isBlockedOrIgnored, useRelationshipStore } from "@/stores/relationship";
import { useSelectedChannelId } from "@/stores/selected";
import { getUser, useUserStore } from "@/stores/user";
import { applicationAssetURL, applicationIconURL, displayAvatarURL, displayName } from "@/utils";
import { hideInstantInvites, hidePersonalInformation, redactInvites, useStreamerMode } from "@/views/settings/streamerMode";
import { ChannelIcon } from "./ChannelIcon";
import "./channelActivityPreview.css";

function RoomIcon({ app, presence, size }: { app: ApplicationRecord; presence?: Activity; size: 20 | 64 }) {
  const image = presence?.assets;
  const asset = applicationAssetURL(app.id, image?.large_image ?? image?.small_image, 128);
  const src = asset ?? (app.icon ? applicationIconURL(app.id, app.icon, size * 2) : undefined);
  const [failed, setFailed] = useState<string>();
  const hide = useStreamerMode(hideInstantInvites);
  const name = hide ? redactInvites(app.name) : app.name;
  const caption = typeof image?.large_text === "string" ? image.large_text : "";
  const alt = asset ? hide ? redactInvites(caption) : caption : size === 20 ? t("tiKyYg", { applicationName: name }) : name;
  const icon = src && failed !== src ? <img className="channelRoom-icon" alt={alt} src={src} width={size} height={size}
    draggable={false} onError={() => setFailed(src)} /> :
    <UnknownGameIcon className="channelRoom-icon" size="custom" width={size} height={size} aria-label={alt} />;
  return asset || size === 20 ? icon : <Tooltip text={name}><span>{icon}</span></Tooltip>;
}

export function RoomBadges({ rooms }: { rooms: readonly ChannelRoom[] }) {
  return <div className="channelRoom-badges" aria-hidden>
    <RoomIcon app={rooms[0].app} size={20} />
    {rooms.length === 2 ? <RoomIcon app={rooms[1].app} size={20} /> : rooms.length > 2 &&
      <span className="channelRoom-more body-xs/semibold">+{rooms.length - 1}</span>}
  </div>;
}

function Player({ id, guildId }: { id: string; guildId?: string }) {
  const member = useMember(guildId, id);
  const user = getUser(id);
  if (!user) return null;
  const name = displayName(user, member);
  return <Tooltip text={name} position="bottom"><img src={displayAvatarURL(user, member, guildId, false, 24)} alt={name} width={24} height={24} /></Tooltip>;
}

function Players({ channel, room }: { channel: Channel; room: ChannelRoom }) {
  const ids = new Set<string>();
  for (const { user_id } of room.instance.participants) {
    if (!isBlockedOrIgnored(user_id) && getUser(user_id)) ids.add(user_id);
  }
  const shown = ids.size > 7 ? 6 : ids.size;
  const players = [];
  for (const id of ids) {
    if (players.length === shown) break;
    players.push(<Player key={id} id={id} guildId={channel.guild_id} />);
  }
  return <div className="channelRoom-players" role="group" aria-label={t("jNqDh/")}>
    {players}
    {shown < ids.size && <span><OverflowCount count={ids.size - shown} /></span>}
  </div>;
}

export function RoomPreview({ channel, room, close, current }: {
  channel: Channel; room: ChannelRoom; close(): void; current?(): boolean;
}) {
  const { app, instance } = room;
  const hidden = useStreamerMode(hidePersonalInformation);
  const hideInvites = useStreamerMode(hideInstantInvites);
  useRelationshipStore(s => s.v);
  useUserStore(s => s.v);
  useSelectedChannelId();
  useMainActivityStore(s => s);
  const leader = roomLeader(instance);
  const presence = usePresenceStore(() => !hidden && leader ? getActivities(leader.id).find(activity =>
    activity.application_id === app.id && (!activity.instance_id || activity.instance_id === instance.composite_instance_id)) : undefined);
  if (!leader) return null;
  const action = roomJoin(channel, room);
  const text = (value: string) => hideInvites ? redactInvites(value) : value;
  const title = action?.self ? t(action.joined ? "TYSymS" : "0OiwfH") : undefined;
  const button = action && <Button variant="brand" size="small" fullWidth disabled={action.self || action.joining}
    submitting={action.joining} onClick={() => { if (!current || current()) action.join(); close(); }}>
    {t(action.joined ? "DPfdsq" : action.joining ? "bf6Ci7" : "VJlc0S")}
  </Button>;
  return <div className="channelRoom-card">
    <div className="channelRoom-detail">
      <RoomIcon app={app} presence={presence} size={64} />
      <div className="channelRoom-lines">
        <div className="heading-xs/semibold">{text(app.name)}</div>
        {typeof presence?.details === "string" && presence.details && <div className="body-xs/normal">{text(presence.details)}</div>}
        {typeof presence?.state === "string" && presence.state && <div className="body-xs/normal">{text(presence.state)}</div>}
        {!hidden && <Players channel={channel} room={room} />}
      </div>
    </div>
    {title ? <Tooltip text={title}><div>{button}</div></Tooltip> : button}
  </div>;
}

export function ChannelActivityPreview({ channel, rooms, target }: {
  channel: Channel; rooms: readonly ChannelRoom[]; target: RefObject<HTMLDivElement | null>;
}) {
  const layer = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const [mode, show] = useState<"hover" | "keyboard">();
  const selected = useSelectedChannelId();
  const auth = useUserStore(s => s.authSession);
  const known = () => rooms.some(room => roomLeader(room.instance));
  useRelationshipStore(known);
  const enabled = useUserStore(known) && !!auth;
  const shown = enabled && !!mode;
  function clear() { clearTimeout(timer.current); }
  function close() {
    clear();
    if (layer.current?.contains(document.activeElement)) target.current?.querySelector<HTMLElement>('[role="treeitem"]')?.focus();
    show(undefined);
  }
  function leave() {
    clear();
    timer.current = setTimeout(() => { if (!layer.current?.contains(document.activeElement)) close(); }, 250);
  }
  useEffect(() => {
    const node = target.current;
    if (!node || !enabled) return;
    const controller = new AbortController();
    const options = { signal: controller.signal };
    node.addEventListener("mouseenter", event => {
      clear();
      if (!event.buttons) timer.current = setTimeout(() => show("hover"), 200);
    }, options);
    node.addEventListener("mouseleave", leave, options);
    node.addEventListener("mousedown", close, options);
    node.addEventListener("dragstart", close, options);
    node.addEventListener("keydown", event => {
      if (event.key !== "ArrowRight" || !(event.target instanceof Element) || !event.target.matches('[role="treeitem"]')) return;
      event.preventDefault();
      clear();
      show("keyboard");
    }, options);
    return () => { controller.abort(); clear(); };
  }, [enabled, target]);
  const previous = useRef(rooms);
  useLayoutEffect(() => {
    const prior = previous.current;
    if (prior.length !== rooms.length || rooms.some(({ instance }, i) => !sameActivity(prior[i].instance, instance) ||
      prior[i].instance.participants[0]?.user_id !== instance.participants[0]?.user_id)) close();
    previous.current = rooms;
  }, [rooms]);
  useLayoutEffect(() => { close(); }, [selected, auth, enabled, channel.name]);
  useEffect(() => {
    if (!shown || mode !== "keyboard") return;
    const frame = requestAnimationFrame(() => {
      const content = panel.current;
      if (content) (content.querySelector<HTMLElement>("button:enabled") ?? content).focus();
    });
    return () => cancelAnimationFrame(frame);
  }, [shown, mode]);
  useEscapeLayer(close, shown);
  useClickOutside([target, layer], close, shown);
  if (!shown) return null;
  return <AnchoredLayer target={target} layerRef={layer} position="right" spacing={17} clampHeight>
    {() => <div data-popout-root className="channelRoom-popout scroller-base scroller-thin" role="dialog" aria-label={channel.name ?? undefined}
      ref={panel} tabIndex={-1} onMouseEnter={clear} onMouseLeave={leave}
      onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) close(); }}>
      <div className="channelRoom-heading body-md/semibold"><ChannelIcon className="channelRoom-type" channel={channel} />{channel.name}</div>
      {rooms.map(room => <RoomPreview key={room.app.id} room={room} channel={channel} close={close} />)}
    </div>}
  </AnchoredLayer>;
}
