import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Popout, Tooltip } from "@/components/common";
import { typingExperiment, type TypingStyle } from "@/discord/typingStyle";
import type { Channel } from "@/discord/types";
import { useHook } from "@/extensions/hooks";
import { TimerIcon } from "@/icons";
import { t, tx } from "@/i18n";
import { getCurrentUserId, getMember, getUser, isBlockedOrIgnored, useCan, useChannel, useChannelStore, useGuildStore,
  useMemberStore, useRelationshipStore, useTypingStore, useTypingUsers, useUserStore } from "@/stores";
import { useAccountSecurityGeneration } from "@/stores/accountSecurity";
import { useEmojiPacks } from "@/stores/emojiPacks";
import { useExperimentBucket } from "@/stores/experiments";
import { useSlowmodeCooldown } from "@/stores/slowmode";
import { typingArtAllowed } from "@/stores/typingEmoji";
import { TypingGlyph, TypingStylePopout, typingSentences } from "./TypingStyle";
import { displayName, Permissions } from "@/utils";
import { GameInviteTip } from "./GameInviteTip";
import "./typing.css";

export interface TypingIndicatorProps {
  channelId: string;
}

export function slowmodeText(seconds: number, post = false): string {
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds - hours * 3600) / 60);
  const secs = seconds - hours * 3600 - minutes * 60;
  if (hours > 0) return t(post ? "oEwLez" : "3hz51F", { hours, minutes, seconds: secs });
  if (minutes > 0) return t(post ? "DARKYm" : "sY3wlG", { minutes, seconds: secs });
  return t(post ? "9yE8Ga" : "IWntYg", { seconds });
}

function cooldownText(ms: number) {
  const seconds = Math.floor(ms / 1000);
  const parts = [Math.floor(seconds / 60) % 60, seconds % 60];
  if (seconds >= 3600) parts.unshift(Math.floor(seconds / 3600));
  return parts.map((part, i) => i ? String(part).padStart(2, "0") : part).join(":");
}

interface PinnedStyle { sender: string; style: TypingStyle; name: string }

function useTypingParticipants(channelId: string, guildId: string | undefined) {
  const ids = useTypingUsers(channelId);
  useUserStore((s) => ids.length && s.v);
  useMemberStore((s) => guildId && ids.length && s.v);
  useRelationshipStore((s) => ids.length && s.v);
  const me = getCurrentUserId();
  const names: string[] = [];
  const userIds: string[] = [];
  for (const id of ids) {
    if (id === me || isBlockedOrIgnored(id)) continue;
    const user = getUser(id);
    if (!user) continue;
    userIds.push(id);
    if (names.length < 4) names.push(displayName(user, getMember(guildId, id)));
  }
  return { sender: userIds.length === 1 ? userIds[0] : undefined, names, userIds };
}

function useVisibleStyle(channelId: string, sender: string | undefined, pin: PinnedStyle | null, enabled: boolean) {
  const id = pin?.sender ?? sender;
  const live = useTypingStore((s) => enabled && id ? s.styles.get(id) : undefined);
  const style = pin?.style ?? live;
  const visible = () => !style || !id || typingArtAllowed(channelId, id, style);
  useGuildStore(visible);
  useMemberStore(visible);
  useEmojiPacks(visible);
  const allowed = useChannelStore(visible);
  return !style || allowed ? style : { ...style, emojis: [], animation: 0 };
}

function typingText(names: string[], style?: TypingStyle) {
  const [a, b, c] = names;
  if (names.length === 1) return style ? tx(typingSentences[style.typing_suggestion], { name: a }) : tx("lJ9sZX", { a });
  if (names.length === 2) return tx("rB0CUa", { a, b });
  if (names.length === 3) return tx("StKThj", { a, b, c });
  return names.length > 3 ? tx("Q8lUnE") : null;
}

function useNarrowTyping(measure: boolean) {
  const container = useRef<HTMLDivElement>(null);
  const label = useRef<HTMLSpanElement>(null);
  const [narrow, setNarrow] = useState(false);
  useLayoutEffect(() => {
    const row = container.current, text = label.current;
    if (!measure || !row || !text) return;
    const update = () => setNarrow(text.scrollWidth + 56 > row.getBoundingClientRect().width);
    const observer = new ResizeObserver(update);
    observer.observe(row);
    observer.observe(text);
    update();
    return () => observer.disconnect();
  }, [measure]);
  return { container, label, narrow: measure && narrow };
}

function ChannelTyping({ channel }: { channel: Channel }) {
  const bucket = useExperimentBucket(typingExperiment);
  const [pinned, pin] = useState<PinnedStyle | null>(null);
  const blocked = useRelationshipStore(() => !!pinned && isBlockedOrIgnored(pinned.sender));
  const known = useUserStore(() => !pinned || (!!getUser(pinned.sender) && getCurrentUserId() !== pinned.sender));
  const active = bucket === 1 && !blocked && known ? pinned : null;
  useEffect(() => { if (pinned && !active) pin(null); }, [pinned, active]);
  const people = useTypingParticipants(channel.id, channel.guild_id);
  const names = active ? [active.name] : people.names;
  const sender = active?.sender ?? people.sender;
  const style = useVisibleStyle(channel.id, sender, active, bucket === 1 || bucket === 2);
  const text = useHook("typing.label", typingText(names, style), { channelId: channel.id, guildId: channel.guild_id, userIds: people.userIds });
  const { container, label, narrow } = useNarrowTyping(!style && names.length > 0 && names.length <= 3);
  const rate = channel.rate_limit_per_user ?? 0;
  const immune = useCan(Permissions.BYPASS_SLOWMODE, channel);
  const { remaining, emphasized } = useSlowmodeCooldown(channel);
  if (!names.length && !rate) return <><GameInviteTip channel={channel} /><span className="typingAnnouncer" aria-live="polite" /></>;
  const content = <>
    {!!names.length && <TypingGlyph style={style} />}
    <span className="typingText" aria-hidden>{narrow ? tx("qD/0qZ") : text}</span>
  </>;
  const name = names[0];
  return <>
    <div className="typing typingBase inTextChannel">
      <div className="typingDots" ref={container}>
        {bucket === 1 && style && sender ? <Popout position="top" align="left" animation="fade" ignoreModalClicks
          shouldShow={!!active} onRequestOpen={() => pin({ sender, style, name })} onRequestClose={() => pin(null)}
          renderPopout={({ closePopout }) => <TypingStylePopout name={name} style={style} close={closePopout} />}>
          <button type="button" className="typingStyleTrigger wc-focus-ring" aria-haspopup="dialog"
            aria-label={t(typingSentences[style.typing_suggestion], { name })}>{content}</button>
        </Popout> : content}
        <span className="typingMeasurement" aria-hidden ref={label}>{text}</span>
      </div>
      {rate > 0 && <Tooltip text={slowmodeText(rate)}>
        <div className="cooldownWrapper">
          <div className="cooldownText body-xs/medium" style={{ color: emphasized ? "var(--text-feedback-critical)" : "var(--text-muted)", fontVariantNumeric: "tabular-nums" }}>
            <TimerIcon size="xxs" color="currentColor" className="slowModeIcon" />
            {immune ? t("8+NidX") : remaining > 0 ? cooldownText(remaining) : t("Icu3bf")}
          </div>
        </div>
      </Tooltip>}
    </div>
    <span className="typingAnnouncer" aria-live="polite" aria-atomic>{text}</span>
  </>;
}

export function TypingIndicator({ channelId }: TypingIndicatorProps) {
  const channel = useChannel(channelId);
  const generation = useAccountSecurityGeneration();
  if (!channel) return <span className="typingAnnouncer" aria-live="polite" />;
  return <ChannelTyping channel={channel} key={`${channelId}:${generation}`} />;
}
