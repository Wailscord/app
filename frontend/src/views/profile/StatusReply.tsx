import { useEffect, useMemo, useRef, useState } from "react";
import { AnchoredLayer, Text, Tooltip, useClickOutside, useEscapeLayer } from "@/components/common";
import type { Emoji, User } from "@/discord/types";
import { showToast } from "@/extensions/registry";
import { ArrowAngleLeftUpIcon, CircleCheckIcon, ReactionIcon } from "@/icons";
import { t } from "@/i18n";
import { useRelationshipStore } from "@/stores";
import { sendProfileReply, canMessageFromProfile } from "@/stores/actions/profileReply";
import { useMemberStore } from "@/stores/member";
import { useUserSettingsStore } from "@/stores/userSettings";
import { userName } from "@/utils/names";
import { emojiText } from "@/views/composer/MessageInput";
import { EmojiPicker } from "@/views/expression";
import { ProfileComposer } from "./RichInput";
import { StatusBubble } from "./StatusBubble";

type Kind = "react" | "reply";
interface Props { user: User; name: string; modal?: boolean; emoji?: Pick<Emoji, "id" | "name" | "animated"> | null; text?: string | null }

function quote(headline: string, emoji: Props["emoji"], text: Props["text"], content: string) {
  const symbol = emoji && (emoji.id ? `\`:${emoji.name}:\`` : emoji.name);
  const status = [symbol, text].filter(Boolean).join(" ");
  return `> -# *${headline}*\n${status ? `> ${status}\n` : ""}${content}`;
}

interface Sent { kind?: Kind; leaving?: boolean }

function useSend({ user, emoji, text }: Props) {
  const [sent, setSent] = useState<Sent>();
  useEffect(() => {
    if (!sent?.kind) return;
    const timer = window.setTimeout(() => setSent(sent.leaving ? undefined : { ...sent, leaving: true }), sent.leaving ? 500 : 2700);
    return () => window.clearTimeout(timer);
  }, [sent]);
  async function send(kind: Kind, content: string) {
    setSent({});
    try {
      await sendProfileReply(user.id, quote(t(kind === "react" ? "XPQgL2" : "lFXgFV", { username: userName(user) }), emoji, text, content));
      setSent({ kind });
    } catch (error) {
      setSent(undefined);
      if (!(error instanceof DOMException && error.name === "AbortError")) showToast(t("fEptJP"), { kind: "error" });
      throw error;
    }
  }
  return { sent, send };
}

function SentToast({ kind, leaving }: Sent) {
  return <div className="up-toast" data-leaving={leaving} role="status"><div className={kind ? "toast toastSuccess" : "toast"}>
    {kind && <CircleCheckIcon size="sm" color="var(--icon-feedback-positive)" />}
    <Text variant="body-md/normal" color="text-strong">{t(kind === "react" ? "Ry2EtG" : kind ? "BPaiaa" : "tcARX0")}</Text>
  </div></div>;
}

export function StatusWithReplies(props: Props) {
  const { user, name, modal, emoji, text } = props;
  const [visible, setVisible] = useState(false);
  const [open, setOpen] = useState<Kind>();
  const bubble = useRef<HTMLDivElement>(null), layer = useRef<HTMLDivElement>(null);
  const refs = useMemo(() => [layer, bubble], []);
  const { sent, send } = useSend(props);
  const close = () => setOpen(undefined);
  useEscapeLayer(close, !!open);
  useClickOutside(refs, close, !!open, ".menuLayer");
  useRelationshipStore((s) => s.v);
  useMemberStore((s) => s.v);
  useUserSettingsStore((s) => s.v);
  const available = !user.bot && canMessageFromProfile(user.id);
  const tools = (expandable: boolean) => available && <div className="up-statusTools" data-visible={visible && !open} data-slow={expandable || undefined}>
    <Tooltip text={t("nhaI4b")} labelChild={false}><button type="button" className="wc-focus-ring" aria-label={t("TKdBC8")} aria-haspopup="dialog" onClick={() => setOpen("react")}><ReactionIcon size="xs" color="currentColor" /></button></Tooltip>
    <Tooltip text={t("RmDYKK")} labelChild={false}><button type="button" className="wc-focus-ring" aria-label={t("C/vzS7")} aria-haspopup="dialog" onClick={() => setOpen("reply")}><ArrowAngleLeftUpIcon size="xs" color="currentColor" /></button></Tooltip>
  </div>;
  return <>
    <StatusBubble ref={bubble} label={t("91lTRe", { name })} emoji={emoji} text={text} raised={!!open} toolbar={tools} onVisible={setVisible} />
    {open === "react" && <AnchoredLayer layerRef={layer} target={bubble} position="left" align="start" spacing={8}>
      {() => <EmojiPicker guildId={null} channelId={null} onClose={close} onSelect={(picked) => { close(); void send("react", emojiText(picked)).catch(() => undefined); }} />}
    </AnchoredLayer>}
    {open === "reply" && <AnchoredLayer layerRef={layer} target={bubble} position="bottom" align={modal ? "center" : "start"} spacing={6}>
      {() => <div className="up-statusReply" data-popout={!modal || undefined} role="dialog" aria-label={t("g9BTCM", { username: name })}>
        <ProfileComposer label={t("g9BTCM", { username: name })} submit={async (content) => { await send("reply", content); close(); }} />
      </div>}
    </AnchoredLayer>}
    {sent && <SentToast {...sent} />}
  </>;
}
