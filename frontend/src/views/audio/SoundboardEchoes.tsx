import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type RefObject } from "react";
import { AnchoredLayer, Avatar, Button, Spinner, Text, Tooltip, useClickOutside, useEscapeLayer } from "@/components/common";
import { useReducedMotion } from "@/components/common/useReducedMotion";
import { showToast } from "@/extensions/registry";
import { t, tx } from "@/i18n";
import { ChevronSmallRightIcon, ClydeIcon, EyeSlashIcon, SoundboardIcon } from "@/icons";
import { canViewGuildContent, useAccess } from "@/stores/channelAccess";
import { getGuild, isJoinedGuild } from "@/stores/guild";
import { getMember, useMember, useMemberStore } from "@/stores/member";
import { getUser, useUser, useUserStore } from "@/stores/user";
import { getVoiceState } from "@/stores/voiceState";
import { defaultAvatarURL, displayAvatarURL, displayName, guildIconURL } from "@/utils";
import { AccessoryEmoji } from "@/views/chat/accessories/emoji";
import { lookupSoundGuild, type SoundGuild } from "@/views/chat/message/messageSounds";
import { guildAcronym } from "@/views/guilds/ordering";
import { visitDiscoveredServer } from "../guilds/visitDiscoveredServer";
import { openNitroPurchase } from "@/views/nitroOrbs";
import { hidePersonalInformation, useStreamerMode } from "@/views/settings/streamerMode";
import { replaySound } from "./callSounds";
import type { LiveCall } from "./liveVoice";
import { canUseSoundsEverywhere } from "./soundLibrary";
import { currentEcho, useEchoes, type SoundEcho } from "./voiceEffectEvents";
import "./soundboardEchoes.css";

function playedBy({ participants, guildId }: SoundEcho, hidden: boolean) {
  const names: string[] = [];
  if (!hidden) for (const id of participants.keys()) {
    const member = getMember(guildId, id) ?? getVoiceState(guildId, id)?.member;
    const name = displayName(getUser(id) ?? member?.user, member);
    if (name) names.push(name);
    if (names.length === 3) break;
  }
  const [a, b, c] = names;
  const n = participants.size - names.length;
  if (!a) return t("P5JeeM", { n });
  if (!b) return t(n ? "EXaquk" : "DU+Rd+", { a, n });
  if (!c) return t(n ? "EO8JM8" : "qr8Cg3", { a, b, n });
  return t(n ? "+z+JUw" : "3Zq6FM", { a, b, c, n });
}

function Player({ id, guildId, hidden }: { id: string; guildId: string; hidden: boolean }) {
  const member = useMember(guildId, id) ?? getVoiceState(guildId, id)?.member;
  const user = useUser(id) ?? member?.user;
  const src = hidden || !user ? defaultAvatarURL(id) : displayAvatarURL(user, member, guildId);
  return <Avatar src={src} size={32} aria-hidden />;
}

interface DetailsProps {
  entry: SoundEcho;
  close(): void;
}

function focusSource(el: HTMLDivElement | null) {
  el?.focus({ preventScroll: true });
}

function EchoSource({ entry, close }: DetailsProps) {
  const { sound } = entry;
  const id = sound.guild_id;
  const premium = useAccess(canUseSoundsEverywhere);
  const local = useAccess(() => !getGuild(id) ? undefined : isJoinedGuild(id) && canViewGuildContent(id) ? getGuild(id) : null);
  const [source, setSource] = useState<SoundGuild | null>();
  useEffect(() => {
    if (id === "0" || local !== undefined) return;
    const controller = new AbortController();
    const current = () => !controller.signal.aborted && currentEcho(entry);
    const timeout = setTimeout(() => finish(null), 5000);
    function cancel() {
      clearTimeout(timeout);
      controller.abort();
    }
    function finish(guild: SoundGuild | null) {
      if (controller.signal.aborted) return;
      setSource(current() ? guild : null);
      cancel();
    }
    queueMicrotask(() => {
      if (!controller.signal.aborted) void lookupSoundGuild(sound, controller.signal, current).then(finish, () => finish(null));
    });
    return cancel;
  }, [sound, id, local]);
  if (id !== "0" && local === undefined && source === undefined) return <Spinner type="pulsingEllipsis" aria-label={t("pfChQr")} />;
  const guild = local === undefined ? source : local;
  const icon = guild?.icon ? guildIconURL({ id, icon: guild.icon }, 64, false) : undefined;
  function action() {
    if (!currentEcho(entry)) return;
    close();
    if (local && isJoinedGuild(id) && !canUseSoundsEverywhere()) openNitroPurchase();
    else if (!getGuild(id) && source?.discoverable) visitDiscoveredServer(id);
  }
  return <div className="echoSource" tabIndex={-1} ref={focusSource}>
    <div className="echoDescription">
      <span className="echoIcon" aria-hidden>{icon ? <img alt="" src={icon} /> : guild ? guildAcronym(guild.name) :
        id === "0" ? <ClydeIcon size="refresh_sm" /> : <EyeSlashIcon size="refresh_sm" />}</span>
      <div>
        <Text variant="body-sm/medium">{guild?.name ?? t(id === "0" ? "rWPrJC" : "T7AWtb")}</Text>
        <Text variant="body-xs/medium" color="text-muted">{t(id === "0" ? "ixMwGl" : local ? "l3QzyC" : guild ? "s5No7R" : "Z4UD3R")}</Text>
      </div>
    </div>
    {local && !premium && <div className="echoUpsell">
      <Text variant="body-xs/medium" color="text-muted">{tx("/ZJIuo", { guildName: local.name, $b: (text, key) => <strong key={key}>{text}</strong> })}</Text>
      <Button variant="brand" size="small" fullWidth onClick={action}>{t("pj0XBN")}</Button>
    </div>}
    {!local && guild && <div className="echoPreview">
      <button type="button" className="echoShowSource wc-focus-ring body-sm/medium" onClick={action}>{t("BETi5Z")}</button>
      <Text variant="body-xs/normal" color="text-muted">{t("QzKwEQ")}</Text>
    </div>}
  </div>;
}

function Details({ entry, close, label }: DetailsProps & { label: string }) {
  const [expanded, setExpanded] = useState(false);
  const reduced = useReducedMotion();
  const expired = useEchoes((s) => !s.active.has(entry.sound.sound_id));
  return <div className="echoDetails scroller-base scroller-thin" role="dialog" aria-label={entry.sound.name}>
    <div className="echoDescription">
      {entry.emoji ? <AccessoryEmoji emoji={{ ...entry.emoji, animated: !reduced && entry.emoji.animated }} size={40} /> : <SoundboardIcon size="md" />}
      <div><Text variant="body-sm/medium">{entry.sound.name}</Text>
        <Text variant="body-xs/medium" color="text-muted">{label}</Text></div>
    </div>
    {expired ? <Text color="text-subtle" variant="body-sm/normal" className="echoDescription">{t("VqNHoS")}</Text> :
      expanded ? <EchoSource entry={entry} close={close} /> :
      <button type="button" className="echoShowSource wc-focus-ring body-sm/medium" onClick={() => setExpanded(true)}>
        {t("UQT3/h")}<ChevronSmallRightIcon size="xs" />
      </button>}
  </div>;
}

function Players({ entry, release }: { entry: SoundEcho; release(): void }) {
  const hidden = useStreamerMode(hidePersonalInformation);
  const select = () => playedBy(entry, hidden);
  useMemberStore(select);
  const label = useUserStore(select);
  const [open, setOpen] = useState(false);
  const target = useRef<HTMLButtonElement>(null);
  const layer = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const refs = useMemo(() => [target, layer], []);
  const show = () => { clearTimeout(timer.current); setOpen(true); };
  const close = useCallback(() => {
    clearTimeout(timer.current);
    setOpen(false);
    release();
  }, [release]);
  const leave = useCallback(() => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      if (!layer.current?.matches(":has(:focus-visible), :hover") && !target.current?.matches(":focus-visible, :hover")) close();
    }, 200);
  }, [close]);
  useEffect(() => {
    if (!open) return;
    const entered = (event: PointerEvent) => {
      const node = event.target;
      if (node instanceof Node && !refs.some((ref) => ref.current?.contains(node))) leave();
    };
    document.addEventListener("pointerover", entered, true);
    return () => {
      clearTimeout(timer.current);
      document.removeEventListener("pointerover", entered, true);
    };
  }, [open, refs, leave]);
  useClickOutside(refs, close, open);
  useEscapeLayer(() => {
    if (layer.current?.contains(document.activeElement)) target.current?.focus();
    close();
  }, open);
  const { author, latest, guildId } = entry;
  return <div className="echoActors" onMouseEnter={show} onMouseLeave={leave} onBlur={leave}>
    <button ref={target} type="button" className="echoPlayers wc-focus-ring" aria-label={label} aria-haspopup="dialog" aria-expanded={open}
      onClick={show} onFocus={show} onKeyDown={(e) => {
        if (e.key === "Tab" && !e.shiftKey && layer.current) { e.preventDefault(); layer.current.querySelector("button")?.focus(); }
      }}>
      <Player id={author} guildId={guildId} hidden={hidden} />
      {latest && latest !== author && <Player id={latest} guildId={guildId} hidden={hidden} />}
    </button>
    {open && <AnchoredLayer target={target} position="top" layerRef={layer} spacing={8} clampHeight>
      {() => <div onMouseEnter={show} onMouseLeave={leave}><Details entry={entry} label={label} close={close} /></div>}
    </AnchoredLayer>}
  </div>;
}

const combos = [[100, "ZctfZ/"], [200, "LKiPeX"], [366, "KiYrRC"], [513, "Ec5lqb"], [789, "24Kzud"],
  [1000, "5/WCf/"], [5000, "5ifydJ"], [10000, "N8tPFd"], [100000, "6hvboB"]] as const;

function Combo({ count, reduced }: { count: number; reduced: boolean }) {
  const rank = combos.findLastIndex(([minimum]) => count >= minimum);
  const [style, setStyle] = useState<CSSProperties>();
  useEffect(() => {
    if (rank < 0) return;
    setStyle(reduced ? {} : { fontSize: 40 + rank * 5, transform: `translate(${Math.random() * 200 - 100}px, -${20 + Math.random() * 80}px) rotate(${Math.random() * 25 - 12.5}deg)` });
    const timer = setTimeout(() => setStyle(undefined), 1500);
    return () => clearTimeout(timer);
  }, [rank, reduced]);
  return style && rank >= 0 ? <span className="echoCombo" style={style}>{t(combos[rank][1])}</span> : null;
}

function Row({ entry, call, denial, release }: { entry: SoundEcho; call: LiveCall; denial?: string; release(): void }) {
  const [pending, setPending] = useState(false);
  const reduced = useReducedMotion();
  const { sound, count, emoji } = entry;
  const submit = async () => {
    if (denial || pending || !currentEcho(entry)) return;
    setPending(true);
    try { await replaySound(call, entry); }
    catch { if (currentEcho(entry)) showToast(t("/a5qY0"), { kind: "error" }); }
    finally { setPending(false); }
  };
  return <div className="echoRow" data-disabled={!!denial} data-motion={!reduced}>
    <Players entry={entry} release={release} />
    <Tooltip text={denial}>
      <button type="button" className="echoPlay wc-focus-ring body-md/medium" aria-description={denial} aria-disabled={pending || !!denial}
        aria-label={t("VOmeSq", { name: sound.name })} onClick={submit}>
        {emoji && <AccessoryEmoji emoji={{ ...emoji, animated: !reduced && emoji.animated }} size={20} />}
        <span className="echoName">{sound.name}</span>
        <span className="echoCount">x<span key={count}>{count}</span></span>
      </button>
    </Tooltip>
    <Combo count={count} reduced={reduced} />
  </div>;
}

interface Props {
  call: LiveCall;
  denial?: string;
  anchor?: RefObject<HTMLButtonElement | null>;
}

export function SoundboardEchoes({ call, denial, anchor }: Props) {
  const { active, expired } = useEchoes();
  const [held, setHeld] = useState<string[]>();
  const root = useRef<HTMLDivElement>(null);
  const release = useCallback(() => {
    if (!root.current?.matches(":hover, :has(:focus-visible)")) setHeld(undefined);
  }, []);
  const keys = held ?? Array.from(active.keys()).slice(-3).reverse();
  const entries = keys.map((id) => active.get(id) ?? expired.get(id)).filter((e) => e && e.channelId === call.channelId);
  useEffect(() => { if (held && !entries.length) setHeld(undefined); }, [held, entries.length]);
  if (!entries.length) return null;
  const list = <div ref={root} className="soundEchoes" data-tray={!!anchor} onMouseEnter={() => setHeld(keys)}
    onMouseLeave={(e) => { if (!e.currentTarget.querySelector(".echoPlayers[aria-expanded=true]")) release(); }}
    onFocus={() => setHeld(keys)} onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) release(); }}>
    {entries.map((entry) => entry && <Row entry={entry} key={entry.sound.sound_id} call={call} release={release}
      denial={expired.has(entry.sound.sound_id) ? t("VqNHoS") : denial} />)}
  </div>;
  return anchor ? <AnchoredLayer target={anchor} position="top" spacing={16}>{() => list}</AnchoredLayer> : list;
}
