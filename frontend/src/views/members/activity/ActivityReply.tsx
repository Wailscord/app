import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { Button, DiscoveryCoachmark, Popout, Text, TextInput, Tooltip } from "@/components/common";
import type { MemberActivityEntry } from "@/discord/memberActivity";
import type { Channel, User } from "@/discord/types";
import { t } from "@/i18n";
import { AtIcon, CircleCheckIcon, CircleInformationIcon, ReactionIcon, TextIcon, XSmallIcon } from "@/icons";
import { emojiImageURL, surrogateToName } from "@/markdown";
import { channelPath, navigate } from "@/router";
import { activityReplyLimit, canReplyInChannel, replyEmojiAllowed, replyToActivity } from "@/stores/actions/activityReply";
import { DiscoveryContent, dismissDiscoveryContent, useDiscoveryContent } from "@/stores/discovery";
import { proxied } from "@/platform/native";
import { useAccess } from "@/stores/channelAccess";
import { useUsablePacks } from "@/stores/emojiPacks";
import { useGuildStore } from "@/stores/guild";
import { useMember, useMemberStore } from "@/stores/member";
import { useCurrentUser } from "@/stores/user";
import { emojiURL } from "@/utils/cdn";
import { displayName } from "@/utils/names";
import { createNonce } from "@/utils/snowflake";
import { EmojiPicker, type PickedEmoji } from "@/views/expression/EmojiPicker";
import { emojiName, frecencyKey, quickReactions } from "@/views/expression/emojiData";
import { usePickerSettings } from "@/views/expression/pickerSettings";
import "./activityReply.css";

interface Props {
  entry: MemberActivityEntry;
  channel: Channel;
  author: User;
  close(): void;
  current(): boolean;
  hasHeader: boolean;
  actions: ReactNode[];
}

function QuickReplies({ destination, pick, children }: {
  destination?: Channel; pick(emoji: PickedEmoji): void; children: ReactNode;
}) {
  const settings = usePickerSettings();
  const packs = useUsablePacks();
  const guilds = useGuildStore((s) => s.v);
  const members = useMemberStore((s) => s.v);
  const premium = useCurrentUser()?.premium_type;
  const choices = useMemo(() => quickReactions(47, packs).filter((emoji) => emoji.type === "unicode" ? !!emojiImageURL(emoji.surrogates) :
    replyEmojiAllowed(destination, emoji.id, emoji.name, emoji.animated)).slice(0, 5), [settings, packs, guilds, members, premium, destination]);
  const rail = useRef<HTMLDivElement>(null);
  return <div className="activityReplyRail" ref={rail}>
    <ReplyTip target={rail} />
    {choices.map((emoji) => {
      const custom = emoji.type === "custom";
      const url = custom ? emojiURL(emoji.id, emoji.animated, 58) : emojiImageURL(emoji.surrogates);
      return <Tooltip key={frecencyKey(emoji)} text={t("kilW3l", { emojiName: emojiName(emoji) })}>
        <button type="button" className="activityReplyEmoji" onClick={() => pick(custom ? emoji : { id: null, name: emoji.surrogates })}>
          <img alt="" src={url} draggable={false} width={24} height={24} />
        </button>
      </Tooltip>;
    })}
    {children}
  </div>;
}

const replyTip = DiscoveryContent.CONTENT_INVENTORY_ONE_CLICK_REPLY_COACHTIP;
const replyArt = "https://cdn.discordapp.com/assets/content/96dd57d4bf82369b228168d944da9a2d72bdf1f73640cd50802379ffcf925354.svg";

function ReplyTip({ target }: { target: RefObject<HTMLElement | null> }) {
  const [settled, setSettled] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setSettled(true), 300);
    return () => window.clearTimeout(timer);
  }, []);
  const shown = useDiscoveryContent(replyTip);
  return <DiscoveryCoachmark shown={settled && shown} target={target} position="left" title={t("V5y3qZ")} body={t("eSDHDk")}
    graphic={<img src={proxied(replyArt)} alt="" />} onClose={() => void dismissDiscoveryContent(replyTip).catch(() => { })} />;
}

export function ActivityReply(props: Props) {
  return <Reply key={`${props.channel.id}:${props.author.id}:${props.entry.id}`} {...props} />;
}

function useDelivery({ entry, channel, author, close, current }: Props, toChannel: boolean) {
  const [status, setStatus] = useState<"sending" | "sent">();
  const [error, setError] = useState<string>();
  const mounted = useRef(false);
  const busy = useRef(false);
  const timer = useRef<number | undefined>(undefined);
  const retry = useRef<{ toChannel: boolean; text: string; nonce: string } | undefined>(undefined);
  useLayoutEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; window.clearTimeout(timer.current); };
  }, []);

  function active() { return mounted.current && current(); }

  async function send(text: string, quick: boolean) {
    if (busy.current || !active() || !text.trim()) return;
    busy.current = true;
    setError(undefined);
    setStatus("sending");
    if (retry.current?.text !== text || retry.current.toChannel !== toChannel) retry.current = { toChannel, text, nonce: createNonce() };
    const result = await replyToActivity({ entry, channel, author, current: active }, toChannel, text, retry.current.nonce);
    if (!active()) return;
    if ("error" in result) {
      busy.current = false;
      setStatus(undefined);
      setError(result.error);
      return;
    }
    if (quick) {
      setStatus("sent");
      timer.current = window.setTimeout(() => { if (active()) close(); }, 600);
    } else {
      close();
      if (!toChannel) navigate(channelPath(null, result.channelId));
    }
  }

  return { send, status, error, setError, canPick: () => !busy.current && active() };
}

function ReplyPicker({ inline, destination, pick }: { inline: boolean; destination?: Channel; pick(emoji: PickedEmoji): void }) {
  const label = inline ? t("lPHwuQ") : t("lfIHs4");
  return <Tooltip text={label} labelChild={false}>
    <span className="activityReplyPicker">
      <Popout position="top" align="right" renderPopout={({ closePopout }) => (
        <EmojiPicker guildId={destination?.guild_id} channelId={destination?.id} onClose={closePopout}
          onSelect={(emoji) => { closePopout(); pick(emoji); }} />
      )}>
        <button className="activityReplyIcon" type="button" aria-label={label} aria-haspopup="dialog">
          <ReactionIcon size="custom" width={inline ? 20 : 24} height={inline ? 20 : 24} />
        </button>
      </Popout>
    </span>
  </Tooltip>;
}

function Reply(props: Props) {
  const { channel, author, hasHeader, actions } = props;
  const [toChannel, setToChannel] = useState(false);
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState("");
  const { send, status, error, setError, canPick } = useDelivery(props, toChannel);
  const input = useRef<HTMLInputElement>(null);
  const allowed = useAccess(() => canReplyInChannel(channel));
  const member = useMember(channel.guild_id, author.id);
  const placeholder = toChannel ? t("8lzR/R", { channel: `#${channel.name}` }) : t("4c+CAx", { channel: `@${displayName(author, member)}` });
  const destination = toChannel ? channel : undefined;
  const showInput = actions.length === 0 || (actions.length === 1 && editing);
  const tooLong = value.length > activityReplyLimit;
  useLayoutEffect(() => {
    if (showInput && editing) input.current?.focus();
  }, [showInput, editing]);

  function pick(emoji: PickedEmoji) {
    if (!canPick()) return;
    const { id, name, animated } = emoji;
    if (id ? !replyEmojiAllowed(destination, id, name, !!animated) : !surrogateToName(name)) {
      setError(t("a0FPOb"));
      return;
    }
    const text = id ? `<${animated ? "a" : ""}:${name}:${id}>` : name;
    if (!hasHeader) return void send(text, true);
    const field = input.current;
    if (!field) return;
    field.setRangeText(text, field.selectionStart ?? value.length, field.selectionEnd ?? value.length, "end");
    setValue(field.value);
    setError(undefined);
    field.focus();
  }

  const picker = <ReplyPicker inline={hasHeader} destination={destination} pick={pick} />;
  const toggle = (allowed || toChannel) && <Tooltip text={toChannel ? t("Z2CUgn") : t("XLGiTG")}>
    <button className="activityReplyIcon" type="button" onClick={() => {
      setToChannel(!toChannel);
      setError(undefined);
      input.current?.focus();
    }}>
      {toChannel ? <TextIcon size="custom" width={20} height={20} /> : <AtIcon size="custom" width={20} height={20} />}
    </button>
  </Tooltip>;
  return <div className="activityReply" aria-busy={!!status}>
    <div inert={!!status}>
      {!hasHeader && <QuickReplies destination={destination} pick={pick}>{picker}</QuickReplies>}
      {showInput ? <div className="activityReplyInput">
        <TextInput value={value} inputRef={input} placeholder={placeholder} aria-label={placeholder} prefix={toggle || undefined}
          trailing={hasHeader ? picker : undefined} onChange={(text) => { setValue(text); setError(undefined); }}
          autoComplete="off" error={tooLong ? t("ycEPx/", { maximum: activityReplyLimit }) : undefined}
          onKeyDown={(event) => {
            if (event.key !== "Enter" || event.nativeEvent.isComposing || event.keyCode === 229 || event.defaultPrevented) return;
            event.preventDefault();
            event.stopPropagation();
            if (!event.repeat && !tooLong) void send(value, false);
          }} />
        {actions.length > 0 && <button className="activityReplyIcon" type="button" aria-label={t("ti7FrI")} onClick={() => {
          setEditing(false);
          setToChannel(false);
          setError(undefined);
        }}><XSmallIcon size="custom" width={20} height={20} /></button>}
      </div> : <div className="activityReplyActions">
        {actions.length === 1 && <Button fullWidth variant="secondary" onClick={() => setEditing(true)}>{t("OAJQlP")}</Button>}
        {actions}
      </div>}
    </div>
    {error && <div role="alert" className="activityReplyError body-sm/medium">{error}</div>}
    {status && <div className="activityReplyStatus" role="status">
      <div className="activityReplyNotice">
        {status === "sent" ? <CircleCheckIcon size="xs" color="var(--icon-feedback-positive)" /> : <CircleInformationIcon size="xs" />}
        <Text variant="body-sm/medium" color="text-strong">{status === "sent" ? t("fjcCk5") : t("5z/hlE")}</Text>
      </div>
    </div>}
  </div>;
}
