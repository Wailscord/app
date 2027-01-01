import { Button, Popout, type PopoutProps, TextButton } from "@/components/common";
import type { Channel } from "@/discord/types";
import { ReactionIcon } from "@/icons";
import { t } from "@/i18n";
import { EmojiPicker } from "@/views/expression";
import { ForumEmoji } from "@/views/forum/PostTags";
import { ControlField } from "./settings/fields";
import "./forumEmojiSettings.css";

type Selection = NonNullable<Channel["default_reaction_emoji"]>;

export function ForumEmojiPicker({ channel, onSelect, children, position }: {
  channel?: Channel; onSelect: (emoji: Selection) => void; children: PopoutProps["children"]; position: "left" | "right";
}) {
  return <Popout position={position} align={position === "left" ? "bottom" : "center"} animation="none" renderPopout={({ closePopout }) => (
    <EmojiPicker guildId={channel?.guild_id} channelId={channel?.id} relatedEmoji onClose={closePopout}
      onSelect={({ id, name }) => onSelect({ emoji_id: id, emoji_name: id ? null : name })} />
  )}>{children}</Popout>;
}

export function ForumReactionSettings({ channel, reaction, onChange, disabled }: {
  channel: Channel; reaction: Selection | null; onChange: (reaction: Selection | null) => void; disabled: boolean;
}) {
  return <ControlField label={t("8ao1+E")} description={t("SdbF0q")} disabled={disabled}>
    <div className="forumReactionSettings">
      <div className="forumReactionControls">
        <ForumEmojiPicker channel={channel} position="right" onSelect={onChange}>
          <Button disabled={disabled}>{t("59QgaD")}</Button>
        </ForumEmojiPicker>
        {reaction && <TextButton variant="critical" disabled={disabled} onClick={() => onChange(null)}>{t("N86XcP")}</TextButton>}
      </div>
      <div className="forumReactionPreview">
        <div className="forumPreviewBody" aria-hidden="true">
          <div className="forumPreviewLines"><span /><span /><span /><span /></div>
          <div className="forumPreviewMedia" />
        </div>
        <div className="forumPreviewFooter">
          <span className="forumPreviewReaction body-sm/semibold" aria-live="polite">
            {reaction ? <ForumEmoji value={reaction} guildId={channel.guild_id} /> : <ReactionIcon size="sm" />}
            <span aria-hidden="true">17</span>
          </span>
          <span className="forumPreviewMeta" aria-hidden="true" />
        </div>
      </div>
    </div>
  </ControlField>;
}
