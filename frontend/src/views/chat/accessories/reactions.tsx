import { useEffect, useRef, useState, type CSSProperties } from "react";
import type { Channel, Message, Reaction, User } from "@/discord/types";
import { AnchoredLayer, Button, Popout, useEscapeLayer } from "@/components/common";
import { useReactionConfetti } from "@/views/party/triggers";
import { useReducedMotion } from "@/components/common/useReducedMotion";
import { Slot } from "@/extensions/Slot";
import { t, tx, type MessageKey } from "@/i18n";
import { NitroWheelIcon, ReactionIcon } from "@/icons";
import { surrogateToName } from "@/markdown/emoji";
import { burstColor, canSuperReact, fetchReactionUsers, reactionAccess } from "@/stores/actions/reactions";
import { useAccess } from "@/stores/channelAccess";
import { animateEmoji, getChannel, getMember, renderReactions, useCurrentUser, useUserSetting } from "@/stores";
import { isLurkingGuild } from "@/stores/guild";
import { getRelationship, isBlockedOrIgnored, useRelationshipStore } from "@/stores/relationship";
import { displayName } from "@/utils";
import { openModal } from "@/views/menus/shared";
import { openNitroPurchase } from "@/views/nitroOrbs";
import { openSuperReactionUpsell } from "@/views/nitroSubscription/upsells";
import { ReactionSource } from "../EmojiSourcePopout";
import { ReactionPicker, reactToMessage, reactionTarget, useReactionSession } from "../message/ReactionPicker";
import { ReactionUsers } from "../message/ReactionUsers";
import { AccessoryEmoji } from "./emoji";
import { LurkerPrompt } from "./LurkerPrompt";
import "./reactions.css";

interface PillProps {
  reaction: Reaction;
  message: Message;
  burst: boolean;
  readOnly: boolean;
  forum?: boolean;
}

const normalLabels: MessageKey[] = ["Oro30L", "p+0jvt", "bbPMcR"];
const burstLabels: MessageKey[] = ["z4q3+w", "R2HykW", "sNl6XR"];
const normalMore: MessageKey[] = ["dgtYDJ", "0GBwVR", "dK6/7W"];
const burstMore: MessageKey[] = ["G98B0W", "wkcffp", "OhtGxz"];
const normalPlain: MessageKey[] = ["mXild1", "UWGs2n", "UnXdX/"];
const burstPlain: MessageKey[] = ["u/03eN", "T4EYUu", "M8bwl+"];

export function reactionPillLabel(name: string, reactions: number, mine: boolean, burst: boolean) {
  return t(burst ? mine ? "i9DXqM" : "Z/l+qu" : mine ? "CLuzw5" : "PirBBE", { reactions, emojiName: name.replaceAll(/[:_]/g, " ").trim() });
}

function ReactionCard({ reaction, message, burst, count, label, name, keyboard, close, toggle }: PillProps & {
  count: number; label: string; name: string; keyboard: boolean; close(): void; toggle(): void;
}) {
  const [users, setUsers] = useState<User[]>([]);
  const [failed, setFailed] = useState(false);
  const premium = canSuperReact(useCurrentUser());
  const { emoji, me_burst } = reaction;
  const current = useReactionSession();
  const active = current();
  const channel = getChannel(message.channel_id);
  useRelationshipStore((s) => s.v);
  useEffect(() => {
    if (!active) return close();
    if (!count) return;
    let live = true;
    fetchReactionUsers(message, emoji, burst, 3).then((page) => {
      if (live) { setFailed(false); setUsers(page); }
    }, () => { if (live) { setUsers([]); setFailed(true); } });
    return () => { live = false; };
  }, [active, message, emoji, burst, count]);
  if (!active) return null;
  const names = users.filter((u) => !isBlockedOrIgnored(u.id)).map((u) =>
    displayName(u, getMember(channel?.guild_id, u.id), channel?.guild_id ? undefined : getRelationship(u.id)));
  const more = Math.max(0, count - names.length);
  const keys = more ? burst ? burstMore : normalMore : burst ? burstLabels : normalLabels;
  const values = { emojiName: name, a: names[0], b: names[1], c: names[2], n: more };
  const plain = !names.length ? label : t((more ? burst ? burstPlain : normalPlain : keys)[names.length - 1], values);
  const description = !names.length || keyboard ? plain : tx(keys[names.length - 1], {
    ...values,
    $link: (children, key) => <span className="reactionMore" key={key}>{children}</span>,
  });
  const canList = !!(count && channel && reactionTarget(message));
  function details() {
    const target = reactionTarget(message);
    if (!current() || !target || !channel || !reactionAccess(target)) return;
    close();
    openModal((dismiss) => <ReactionUsers selected={{ emoji, burst }} message={target} channel={channel} onClose={dismiss} />);
  }
  return <>
    <button type="button" className="reactionSummary" onClick={details} disabled={!canList} aria-label={failed ? undefined : plain}>
      <AccessoryEmoji emoji={emoji} size={32} /><span>{failed ? t("eAn6z2") : description}</span>
    </button>
    {burst && <div className="superReactionPrompt">
      {premium && <NitroWheelIcon size="md" />}
      {me_burst ? t("ZbNJXn") : premium ? <button type="button" onClick={toggle}>{t("kVfuVu")}</button> : <div>
        {t("W1bMkq")}<Button fullWidth onClick={() => { close(); openNitroPurchase(); }}>{t("mr4K7D")}</Button>
      </div>}
    </div>}
    {emoji.id && <ReactionSource id={emoji.id} name={name} animated={emoji.animated === true} close={close} />}
  </>;
}

function BurstMotion({ count, emoji }: { count: number; emoji: Reaction["emoji"] }) {
  const last = useRef(count);
  const enabled = useUserSetting(animateEmoji);
  const reduce = useReducedMotion();
  const [play, setPlay] = useState(false);
  useEffect(() => {
    if (count > last.current && enabled && !reduce) setPlay(true);
    last.current = count;
  }, [count, enabled, reduce]);
  if (!enabled || reduce) return null;
  return <span aria-hidden className="superReactionMotion" data-play={play} onAnimationEnd={() => setPlay(false)}>
    <AccessoryEmoji emoji={emoji} />
  </span>;
}

export function ReactionPill(props: PillProps) {
  const { reaction, message, burst, readOnly, forum } = props;
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [keyboard, setKeyboard] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const target = useRef<HTMLButtonElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const premium = canSuperReact(useCurrentUser());
  const guildId = getChannel(message.channel_id)?.guild_id;
  const lurking = useAccess(() => !!guildId && isLurkingGuild(guildId));
  const count = burst ? reaction.count_details?.burst ?? 0 : reaction.count_details?.normal ?? reaction.count;
  const mine = burst ? reaction.me_burst : reaction.me;
  useReactionConfetti(target, count);
  const color = burstColor(reaction);
  const style = burst ? { "--burst-color": color, borderColor: mine ? color : undefined } as CSSProperties : undefined;
  const name = `:${(reaction.emoji.id ? reaction.emoji.name : surrogateToName(reaction.emoji.name ?? "")) || reaction.emoji.name || ""}:`;
  const label = count ? t(burst ? "dkieH5" : "CRrc7c", { emojiName: name, n: count }) : t("L1JQwE", { emojiName: name });
  const stop = () => clearTimeout(timer.current);
  const close = () => { stop(); setOpen(false); };
  const leave = () => { stop(); timer.current = setTimeout(close, 200); };
  const show = (focused: boolean) => {
    stop();
    if (!open) setKeyboard(focused);
    if (!open && !busy && (!readOnly || lurking)) timer.current = setTimeout(() => setOpen(true), burst ? 750 : 500);
  };
  useEffect(() => stop, []);
  useEscapeLayer(() => { target.current?.focus(); close(); }, open && (!readOnly || lurking));
  async function toggle() {
    if (busy || readOnly) return;
    close();
    if (burst && !premium) return openSuperReactionUpsell();
    setBusy(true);
    try { await reactToMessage(message, reaction.emoji, !mine, burst, forum ? "Forum Toolbar" : "Message Inline Button"); }
    finally { setBusy(false); }
  }
  return <>
    <button type="button" ref={target} className={`reaction${mine ? " reactionMe" : ""}${burst ? " burstReaction" : ""}`}
      aria-pressed={mine} aria-disabled={readOnly} disabled={busy} aria-label={reactionPillLabel(name, count, mine, burst)} style={style}
      onMouseEnter={() => show(false)} onFocus={(e) => show(e.currentTarget.matches(":focus-visible"))} onMouseLeave={leave} onBlur={leave}
      onKeyDown={(e) => {
        if (e.key !== "ArrowDown" || readOnly) return;
        e.preventDefault(); e.stopPropagation(); stop(); setOpen(true);
        requestAnimationFrame(() => card.current?.querySelector<HTMLButtonElement>("button:enabled")?.focus());
      }} onClick={readOnly ? undefined : (e) => { e.stopPropagation(); void toggle(); }}>
      {burst && <><span className="burstGlow" /><BurstMotion count={count} emoji={reaction.emoji} /></>}
      <span className="reactionInner"><AccessoryEmoji emoji={reaction.emoji} />{count > 0 && <span className="reactionCount">{count}</span>}
        <Slot name="message.reaction" props={{ message, reaction, burst }} /></span>
    </button>
    {open && lurking && guildId && <AnchoredLayer target={target} position="top" spacing={8}>
      {() => <div ref={card} onMouseEnter={stop} onFocus={stop} onMouseLeave={leave} onBlur={leave}><LurkerPrompt guildId={guildId} onClose={close} /></div>}
    </AnchoredLayer>}
    {open && !readOnly && !lurking && <AnchoredLayer target={target} position="top" spacing={8}>
      {() => <div ref={card} role="dialog" aria-label={label} className="reactionTooltip body-sm/normal" onClick={(e) => e.stopPropagation()}
        onMouseEnter={stop} onFocus={stop} onMouseLeave={leave} onBlur={leave}>
        <ReactionCard {...props} count={count} name={name} label={label} keyboard={keyboard} toggle={toggle} close={close} />
      </div>}
    </AnchoredLayer>}
  </>;
}

export function Reactions({ message, channel, post }: { message: Message; channel: Channel; post?: { fallback?: Reaction; limit: number } }) {
  const enabled = useUserSetting(renderReactions);
  const access = useAccess(() => enabled && (post || message.reactions?.length) ? reactionAccess(message) : null);
  if (!access || (!post && !message.reactions?.length)) return null;
  const empty = !message.reactions?.length;
  return <div className="reactions">
    {empty && post?.fallback && access === "create" && <ReactionPill reaction={post.fallback} message={message} burst={false} readOnly={false} forum />}
    {message.reactions?.map((reaction, index) => post && index >= post.limit ? null : [
      reaction.count_details?.burst > 0 && <ReactionPill key={`${reaction.emoji.id ?? reaction.emoji.name}-burst`} reaction={reaction} message={message} burst readOnly={access === "read"} forum={!!post} />,
      (reaction.count_details?.normal ?? reaction.count) > 0 && <ReactionPill key={`${reaction.emoji.id ?? reaction.emoji.name}-normal`} reaction={reaction} message={message} burst={false} readOnly={access === "read"} forum={!!post} />,
    ])}
    {access === "create" && <Popout position="top" align="left" renderPopout={({ closePopout }) =>
      <ReactionPicker message={message} channel={channel} onClose={closePopout} />}>
      <button className="reactionBtn" aria-label={t("lfIHs4")}><ReactionIcon size="sm" />{post && empty && t("xpOyTO")}</button>
    </Popout>}
  </div>;
}
