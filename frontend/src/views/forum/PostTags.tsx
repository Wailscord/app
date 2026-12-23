import type { MouseEvent } from "react";
import { ContextMenu, Tooltip, openContextMenu } from "@/components/common";
import type { Channel, ForumTag } from "@/discord/types";
import { t } from "@/i18n";
import { IdIcon } from "@/icons";
import { useGuild } from "@/stores";
import { appliedPostTags } from "@/stores/forum";
import { isDeveloperMode } from "@/stores/userSettings";
import { AccessoryEmoji } from "@/views/chat/accessories/emoji";
import { copyText } from "@/views/menus/shared";
import "./tags.css";

export function ForumEmoji({ value, guildId, size = 16 }: {
  value: NonNullable<Channel["default_reaction_emoji"]>; guildId?: string | null; size?: number;
}) {
  const guild = useGuild(value.emoji_id ? guildId : null);
  const custom = value.emoji_id && guild?.emojis.find((emoji) => emoji.id === value.emoji_id);
  return <AccessoryEmoji size={size} emoji={custom || { id: value.emoji_id, name: value.emoji_name }} />;
}

export function TagLabel({ tag, guildId }: { tag: ForumTag; guildId?: string | null }) {
  return <span className="forumTagLabel">
    {(tag.emoji_id || tag.emoji_name) && <span aria-hidden="true"><ForumEmoji value={tag} guildId={guildId} /></span>}
    <span>{tag.name}</span>
  </span>;
}

export function openTagMenu(event: MouseEvent, tag: ForumTag) {
  if (!isDeveloperMode()) return;
  event.stopPropagation();
  openContextMenu(event, (close) => <ContextMenu inline onClose={close} aria-label={t("AzTwiu")}
    items={[{ type: "item", id: "devmode-copy-id", label: t("8VG6IY"), icon: IdIcon, action: () => copyText(tag.id) }]} />);
}

export function PostTags({ post, parent, card = false, manage = false }: { post: Channel; parent: Channel; card?: boolean; manage?: boolean }) {
  if (!post.applied_tags?.length) return null;
  const applied = appliedPostTags(post, parent);
  const tags = card || manage ? applied : applied.filter((tag) => !tag.moderated);
  if (!tags.length) return null;
  const overflow = card && tags.length > 3 ? tags.slice(3) : null;
  const chip = (tag: ForumTag) => <span className="forumTag" key={tag.id} onContextMenu={(event) => openTagMenu(event, tag)}><TagLabel tag={tag} guildId={post.guild_id} /></span>;
  return <div className="postTags">
    {(overflow ? tags.slice(0, 3) : tags).map(chip)}
    {overflow && <Tooltip text={<div className="postTags">{overflow.map(chip)}</div>}>
      <span className="forumTag" tabIndex={0} aria-label={overflow.map((tag) => tag.name).join(", ")}>+{overflow.length}</span>
    </Tooltip>}
  </div>;
}
