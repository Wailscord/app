import { useState } from "react";
import type { Channel } from "@/discord/types";
import { t, tx } from "@/i18n";
import { useCurrentUser } from "@/stores";
import { messageContent } from "@/stores/actions/messages";
import { messageLengthLimit } from "@/discord/nitroPerk";
import { outgoingContent } from "@/views/composer/content";
import { EditInput } from "@/views/composer/EditInput";
import { useCanSend } from "@/views/composer/MessageInput";
import "./edit.css";

interface EditProps {
  channel: Channel;
  messageId?: string;
  original: string;
  hasMedia: boolean;
  scheduled?: boolean;
  pending: boolean;
  cancel(): void;
  save(text: string): void;
  remove(): void;
}

export function EditField(props: EditProps) {
  const { channel, original, hasMedia, scheduled, pending, cancel } = props;
  const [value, setValue] = useState(original);
  const [error, setError] = useState("");
  const max = messageLengthLimit(useCurrentUser()?.premium_type);
  const denied = !useCanSend(channel);
  const deleting = !value && !hasMedia;
  const guildId = channel.guild_id ?? null;
  function submit() {
    if (pending || denied) return;
    if (value === original) return cancel();
    if (deleting) return props.remove();
    const content = outgoingContent(value.trim(), guildId, { channelId: channel.id, messageId: props.messageId });
    const text = scheduled ? messageContent(content).content : content;
    if (!text && !hasMedia) return setError(t("PocpFu"));
    if (text.length > max) return setError(t("l8rYLt"));
    if (content === original) return cancel();
    props.save(content);
  }
  return <div className="messageEditor" onContextMenu={(event) => event.stopPropagation()}>
    <EditInput channel={channel} value={value} max={max} mode={scheduled ? "scheduled" : "edit"} disabled={pending || denied}
      onChange={(text) => { setValue(text); setError(""); }} submit={submit} cancel={cancel} />
    <div className="operations">{tx("wDsPXs", { onCancel: "cancel", onSave: "save", $link: (children, key, action) =>
      <button key={key} type="button" disabled={pending || (action === "save" && denied)} onClick={action === "cancel" ? cancel : submit}>
        {action === "save" && deleting && scheduled ? t("O3sL8F") : children}
      </button> })}</div>
    {(error || denied) && <div className="editError" role="alert">{denied ? t("IYKTTc") : error}</div>}
  </div>;
}
