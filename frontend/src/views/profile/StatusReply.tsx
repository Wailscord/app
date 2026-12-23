import { useState, type KeyboardEvent } from "react";
import { Popout, TextArea } from "@/components/common";
import type { Emoji, User } from "@/discord/types";
import { showToast } from "@/extensions/registry";
import { ArrowAngleLeftUpIcon, ReactionIcon } from "@/icons";
import { t } from "@/i18n";
import { useRelationshipStore } from "@/stores";
import { sendProfileReply, canMessageFromProfile } from "@/stores/actions/profileReply";
import { useMemberStore } from "@/stores/member";
import { useUserSettingsStore } from "@/stores/userSettings";
import { userName } from "@/utils/names";
import { EmojiPicker, type PickedEmoji } from "@/views/expression";
import { StatusBubble } from "./StatusBubble";

interface Props { user: User; name: string; emoji?: Pick<Emoji, "id" | "name" | "animated"> | null; text?: string | null }

const emojiText = ({ id, name, animated }: PickedEmoji) => id ? `<${animated ? "a" : ""}:${name}:${id}>` : name;

function quote(headline: string, emoji: Props["emoji"], text: Props["text"], content: string) {
  const symbol = emoji && (emoji.id ? `\`:${emoji.name}:\`` : emoji.name);
  const status = [symbol, text].filter(Boolean).join(" ");
  return `> -# *${headline}*\n${status ? `> ${status}\n` : ""}${content}`;
}

function useSend({ user, emoji, text }: Props, close: () => void) {
  return (kind: "react" | "reply", content: string) => {
    close();
    showToast(t("tcARX0"));
    sendProfileReply(user.id, quote(t(kind === "react" ? "XPQgL2" : "lFXgFV", { username: userName(user) }), emoji, text, content))
      .then(() => showToast(t(kind === "react" ? "Ry2EtG" : "BPaiaa"), { kind: "success" }), (error: unknown) => {
        if (!(error instanceof DOMException && error.name === "AbortError")) showToast(t("fEptJP"), { kind: "error" });
      });
  };
}

function ReplyInput({ name, send }: { name: string; send(content: string): void }) {
  const [value, setValue] = useState("");
  const label = t("g9BTCM", { username: name });
  function submit(event: KeyboardEvent) {
    if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
    event.preventDefault();
    if (value.trim()) send(value.trim());
  }
  return <div className="up-statusReply"><TextArea autoFocus value={value} onChange={setValue} onKeyDown={submit} aria-label={label} placeholder={label} maxLength={2000} /></div>;
}

export function StatusWithReplies(props: Props) {
  const { user, name, emoji, text } = props;
  const [visible, setVisible] = useState(false);
  const [open, setOpen] = useState<"react" | "reply">();
  const close = () => setOpen(undefined);
  const send = useSend(props, close);
  useRelationshipStore((s) => s.v);
  useMemberStore((s) => s.v);
  useUserSettingsStore((s) => s.v);
  const available = !user.bot && canMessageFromProfile(user.id);
  const tools = available && <div className="up-statusTools" data-visible={visible || !!open}>
    <Popout position="left" align="top" shouldShow={open === "react"} onRequestOpen={() => setOpen("react")} onRequestClose={close} renderPopout={({ closePopout }) =>
      <EmojiPicker guildId={null} channelId={null} onClose={closePopout} onSelect={(picked) => send("react", emojiText(picked))} />}>
      <button type="button" className="wc-focus-ring" aria-label={t("TKdBC8")} title={t("nhaI4b")} aria-haspopup="dialog"><ReactionIcon size="xs" /></button>
    </Popout>
    <Popout position="bottom" align="left" spacing={6} shouldShow={open === "reply"} onRequestOpen={() => setOpen("reply")} onRequestClose={close}
      renderPopout={() => <ReplyInput name={name} send={(content) => send("reply", content)} />}>
      <button type="button" className="wc-focus-ring" aria-label={t("C/vzS7")} title={t("RmDYKK")} aria-haspopup="dialog"><ArrowAngleLeftUpIcon size="xs" /></button>
    </Popout>
  </div>;
  return <StatusBubble label={t("91lTRe", { name })} emoji={emoji} text={text} raised={!!open} toolbar={tools} onVisible={setVisible} />;
}
