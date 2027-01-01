import { Button, Field, Popout, Text, useFieldIds, InputWrapper } from "@/components/common";
import type { Guild } from "@/discord/types";
import { ReactionIcon, XSmallIcon } from "@/icons";
import { t } from "@/i18n";
import { surrogateToName } from "@/markdown";
import { AccessoryEmoji } from "@/views/chat/accessories/emoji";
import { EmojiPicker } from "@/views/expression/EmojiPicker";
import "./relatedEmoji.css";

interface RelatedEmojiProps {
  guild: Guild;
  value: string;
  change(value: string): void;
  disabled: boolean;
  required?: boolean;
}

export function RelatedEmoji({ guild, value, change, disabled, required }: RelatedEmojiProps) {
  const ids = useFieldIds();
  const custom = guild.emojis.find((e) => e.id === value);
  const name = custom?.name ?? surrogateToName(value);
  return <Field label={t("3BQmiC")} ids={ids} required={required} disabled={disabled}>
    <InputWrapper disabled={disabled} className="relatedEmoji">
      <Popout position="top" animation="none" spacing={2} renderPopout={({ closePopout }) => (
        <EmojiPicker guildId={guild.id} channelId={null} relatedEmoji onClose={closePopout} onSelect={(e) => change(e.id ?? e.name)} />
      )}>
        <button id={ids.controlId} className="relatedEmojiChoose" disabled={disabled} type="button">
          {name ? <AccessoryEmoji emoji={custom ?? { id: null, name: value }} size={24} /> : <ReactionIcon size="md" />}
          <Text tag="span" lineClamp={1} variant="body-md/normal" color={name ? "text-default" : "text-muted"}>{name ? `:${name}:` : t("QTK0TJ")}</Text>
        </button>
      </Popout>
      {name && <Button variant="icon-only" type="button" size="small" icon={XSmallIcon} disabled={disabled}
        aria-label={t("IhMxgu")} onClick={() => change("")} />}
    </InputWrapper>
  </Field>;
}
