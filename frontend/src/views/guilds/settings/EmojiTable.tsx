import { useEffect, useState } from "react";
import { Avatar, Button, Text, TextInput, Tooltip } from "@/components/common";
import type { Emoji } from "@/discord/types";
import { t } from "@/i18n";
import { PencilIcon, TrashIcon } from "@/icons";
import { animateEmoji, useUserSetting } from "@/stores";
import { emojiAlias } from "@/stores/actions/guildEmoji";
import { useMember } from "@/stores/member";
import { useUser } from "@/stores/user";
import { displayAvatarURL, emojiURL } from "@/utils/cdn";
import { displayName, userTag } from "@/utils/names";
import "./emojiTable.css";

export type SavedEmoji = Emoji & { id: string };

function Uploader({ guildId, emoji }: { guildId: string; emoji: Emoji }) {
  const user = useUser(emoji.user?.id) ?? emoji.user;
  const member = useMember(guildId, user?.id);
  if (!user) return <Text variant="body-sm/normal" color="text-subtle">{t("30mdIx")}</Text>;
  const tag = userTag(user);
  const name = displayName(user, member);
  return <div className="emojiTableUploader">
    <Avatar size={20} src={displayAvatarURL(user, member, guildId, false, 20)} aria-label={tag} />
    <div>
      <Text variant="body-sm/normal" lineClamp={1}>{name || tag}</Text>
      {name && name !== tag && <Text variant="body-xs/normal" color="text-muted" lineClamp={1}>{tag}</Text>}
    </div>
  </div>;
}

export function EmojiTable({ guildId, emojis, canEdit, disabled, edit, rename, remove, onEditing }: {
  guildId: string; emojis: SavedEmoji[]; canEdit?: (emoji: Emoji) => boolean; disabled: boolean;
  edit(emoji: SavedEmoji): void; rename(emoji: SavedEmoji, name: string): void; remove(emoji: SavedEmoji): void;
  onEditing?(editing: boolean): void;
}) {
  const [alias, setAlias] = useState<{ emoji: SavedEmoji; value: string }>();
  const editing = !!alias && emojis.some(({ id }) => id === alias.emoji.id);
  useEffect(() => { onEditing?.(editing); }, [onEditing, editing]);
  const animate = useUserSetting(animateEmoji);
  return <div className="emojiTable" role="table" aria-label={t("sMOuuS")}>
    <div className="emojiTableHeader" role="row">
      <Text variant="body-sm/semibold" role="columnheader">{t("Z0i3Gp")}</Text>
      <Text variant="body-sm/semibold" role="columnheader">{t("giajw6")}</Text>
      <Text variant="body-sm/semibold" role="columnheader">{t("edavpq")}</Text>
      <span className="emojiTableTools" />
    </div>
    <div className="emojiTableRows" role="rowgroup">{emojis.map((emoji) => {
      const editable = canEdit?.(emoji);
      const draft = alias?.emoji.id === emoji.id ? alias : undefined;
      const image = <img width={32} height={32} src={emojiURL(emoji.id, animate && !!emoji.animated, 32)} alt={`:${emoji.name}:`} />;
      return <div key={emoji.id} role="row" className="emojiTableRow">
        <div role="cell">{emoji.available === false ? <Tooltip text={t("KUzI73")}><span className="emojiTableUnavailable">{image}</span></Tooltip> : image}</div>
        <div role="cell"><div className="emojiTableAlias">
          <TextInput size="sm" fullWidth={false} disabled={!editable || disabled} aria-label={t("qUpzYO")} autoComplete="off" minLength={1} maxLength={32}
            value={draft?.value ?? emoji.name ?? ""} onChange={(value) => setAlias(value === emoji.name ? undefined : { emoji: draft?.emoji ?? emoji, value })}
            onKeyDown={(event) => {
              if (event.nativeEvent.isComposing) return;
              if (event.key === "Enter") event.currentTarget.blur();
              if (event.key === "Escape" && draft) { event.stopPropagation(); setAlias(undefined); }
            }} onBlur={() => {
              if (!draft) return;
              setAlias(undefined);
              const name = emojiAlias(draft.value);
              if (name !== draft.emoji.name) rename(draft.emoji, name);
            }} />
        </div></div>
        <div role="cell"><Uploader guildId={guildId} emoji={emoji} /></div>
        {editable && <div role="cell" className="emojiTableTools">
          <Tooltip text={t("FOYn8U")} labelChild={false}><Button size="small" variant="secondary" disabled={disabled} icon={PencilIcon}
            aria-label={t("FOYn8U")} onClick={() => edit(emoji)} /></Tooltip>
          <Tooltip text={t("+euLPe")} labelChild={false}><Button size="small" variant="critical-secondary" disabled={disabled} icon={TrashIcon}
            aria-label={t("+euLPe")} onClick={() => remove(emoji)} /></Tooltip>
        </div>}
      </div>;
    })}</div>
  </div>;
}
