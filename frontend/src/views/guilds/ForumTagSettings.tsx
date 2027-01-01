import { useRef, useState } from "react";
import { Button, Checkbox, Modal, TextInput, Tooltip } from "@/components/common";
import type { Channel, ForumTag } from "@/discord/types";
import { CircleXIcon, PlusSmallIcon, ReactionIcon } from "@/icons";
import { t } from "@/i18n";
import { useCan, useChannel, useCurrentUser } from "@/stores";
import { MANAGE_CHANNEL, type ChannelDraft, type channelSettingsForm } from "@/stores/actions/channelSettings";
import { changeForumTag, sameTag } from "@/stores/actions/forumTags";
import { ActionError } from "@/stores/actions/messages";
import { showActionError } from "@/views/menus/alert";
import { fixedForumTag, MAX_FORUM_TAGS, MAX_TAG_NAME } from "@/stores/forum";
import { ForumEmoji, openTagMenu, TagLabel } from "@/views/forum/PostTags";
import { ControlField } from "./settings/fields";
import { openModal } from "@/views/menus/shared";
import { ForumEmojiPicker } from "./ForumEmojiSettings";

function TagDialog({ channelId, account, tag, close }: {
  channelId: string; account: string; tag?: ForumTag; close: () => void;
}) {
  const channel = useChannel(channelId);
  const accountId = useCurrentUser()?.id;
  const canEdit = useCan(MANAGE_CHANNEL, channel) && account === accountId;
  const [name, setName] = useState(tag?.name ?? "");
  const [moderated, setModerated] = useState(tag?.moderated ?? false);
  const [emoji, setEmoji] = useState({ emoji_id: tag?.emoji_id ?? null, emoji_name: tag?.emoji_name ?? null });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const current = tag && channel?.available_tags?.find((item) => item.id === tag.id);
  const stale = tag ? !current || !sameTag(current, tag) : (channel?.available_tags?.length ?? 0) >= MAX_FORUM_TAGS;
  const disabled = !canEdit || stale || busy;
  const fields = { name: name.trim(), moderated, ...emoji };
  const canSave = !disabled && !!fields.name && (!tag || !sameTag(tag, fields));
  async function submit(remove = false) {
    if (disabled || (!remove && !canSave)) return;
    setBusy(true);
    setError("");
    try {
      if (!tag) await changeForumTag(channelId, { action: "create", fields });
      else if (remove) await changeForumTag(channelId, { action: "delete", tag });
      else await changeForumTag(channelId, { action: "edit", tag, fields });
      close();
    } catch (reason) {
      if (reason instanceof ActionError) showActionError(reason);
      else setError(reason instanceof Error ? reason.message : String(reason));
      setBusy(false);
    }
  }
  return <Modal title={t(tag ? "zeVg5d" : "/jubeD")} subtitle={t("3v8kZH")} onClose={close} dismissable={!busy}
    footerInput={tag && <Button variant="critical-secondary" disabled={disabled} onClick={() => void submit(true)}>{t("huYSMr")}</Button>} footer={<>
    <Button variant="secondary" disabled={busy} onClick={close}>{t("ETE/oC")}</Button>
    <Button disabled={!canSave} submitting={busy} onClick={() => void submit()}>{t("R3BPH+")}</Button>
  </>}>
    <div className="guilds-form">
      <TextInput autoFocus maxLength={MAX_TAG_NAME} aria-label={t("Rtum01")} value={name} onChange={setName} placeholder={t("5vpeb4")} disabled={disabled}
        onKeyDown={(event) => {
          if (event.key === "Enter" && !event.nativeEvent.isComposing) { event.preventDefault(); void submit(); }
        }}
        prefix={<ForumEmojiPicker channel={channel} position="left" onSelect={setEmoji}>
          <button type="button" className="button icon-only textInputIconButton" aria-label={t("qE1uoA")} disabled={disabled}>
            {emoji.emoji_id || emoji.emoji_name ? <ForumEmoji value={emoji} guildId={channel?.guild_id} size={20} /> : <ReactionIcon size="sm" />}
          </button>
        </ForumEmojiPicker>}
        trailing={(name || emoji.emoji_name || emoji.emoji_id) && <Button variant="icon-only" size="small" icon={CircleXIcon} aria-label={t("o8lsHe")} disabled={disabled}
          onClick={() => { setName(""); setEmoji({ emoji_id: null, emoji_name: null }); }} />} />
      <Checkbox checked={moderated} onChange={setModerated} disabled={disabled} labelType="secondary">{t("rMH+rt")}</Checkbox>
      {(!canEdit || stale || error) && <p role="alert" className="guilds-error">{!canEdit ? t("RW4lJz") : stale ? t("4P+Xgt") : error}</p>}
    </div>
  </Modal>;
}

export function openForumTagDialog(channelId: string, account: string) {
  openModal((close) => <TagDialog channelId={channelId} account={account} close={close} />);
}

export function ForumTagSettings({ channel, form, disabled, change }: {
  channel: Channel; form: ReturnType<typeof channelSettingsForm>; disabled: boolean; change: (draft: ChannelDraft) => void;
}) {
  const account = useCurrentUser()?.id;
  const source = useRef<string | null>(null);
  const [target, setTarget] = useState<string>();
  const tags = form.tags;
  function edit(tag?: ForumTag) {
    if (!account || disabled || (tag && fixedForumTag(channel, tag))) return;
    openModal((close) => <TagDialog channelId={channel.id} account={account} tag={tag} close={close} />);
  }
  function move(from: number, to: number) {
    if (disabled || from < 0 || from === to || to < 0 || to >= tags.length) return;
    const tagOrder = tags.map((tag) => tag.id);
    tagOrder.splice(to, 0, ...tagOrder.splice(from, 1));
    change({ tagOrder });
  }
  function end() {
    source.current = null;
    setTarget(undefined);
  }
  return <>
    <ControlField label={t("P/y+sj")} description={t("/oQQ3y")} disabled={disabled}>
      <div className="forumTags editForumTags">{tags.map((tag, index) => {
        const fixed = fixedForumTag(channel, tag);
        const button = <Button key={tag.id} size="small" variant="secondary" disabled={disabled} aria-disabled={fixed || disabled}
          aria-keyshortcuts="Alt+ArrowLeft Alt+ArrowRight" draggable={!disabled} data-drop-target={tag.id === target || undefined}
          aria-label={t("jhSvB9", { name: tag.name })} onContextMenu={(event) => openTagMenu(event, tag)} onClick={() => edit(tag)} onKeyDown={(event) => {
            if (!event.altKey || (event.key !== "ArrowLeft" && event.key !== "ArrowRight")) return;
            event.preventDefault();
            event.stopPropagation();
            move(index, index + (event.key === "ArrowLeft" ? -1 : 1));
          }} onDragStart={(event) => {
            source.current = tag.id;
            event.dataTransfer.effectAllowed = "move";
            event.dataTransfer.setData("application/x-wailscord-forum-tag", tag.id);
          }} onDragOver={(event) => {
            if (!source.current) return;
            event.preventDefault();
            event.dataTransfer.dropEffect = "move";
            setTarget(tag.id);
          }} onDragEnd={end} onDrop={(event) => {
            if (!source.current) return;
            event.preventDefault();
            move(tags.findIndex((item) => item.id === source.current), index);
            end();
          }}>
          <TagLabel tag={tag} guildId={channel.guild_id} />
        </Button>;
        return fixed ? <Tooltip key={tag.id} text={t("FiKFKs")}>{button}</Tooltip> : button;
      })}
        {tags.length ? <button type="button" className="addForumTag wc-focus-ring" disabled={disabled || tags.length >= MAX_FORUM_TAGS}
          aria-label={t("/jubeD")} onClick={() => edit()}><PlusSmallIcon size="custom" width={20} height={20} /></button>
          : <Button disabled={disabled} onClick={() => edit()}>{t("/jubeD")}</Button>}
      </div>
    </ControlField>
    <Checkbox disabled={disabled || !form.canRequireTag} checked={form.requireTag} onChange={(requireTag) => change({ requireTag })}>{t("9g2Zyv")}</Checkbox>
  </>;
}
