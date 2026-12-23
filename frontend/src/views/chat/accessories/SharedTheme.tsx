import { Avatar, Button, Text } from "@/components/common";
import type { Message } from "@/discord/types";
import { t, tx } from "@/i18n";
import { NitroWheelIcon } from "@/icons";
import { useMember, useRelationship } from "@/stores";
import { displayAvatarURL, displayName } from "@/utils";
import { sharedTheme, themeGradient } from "@/utils/clientTheme";
import { previewTheme } from "@/views/settings/themeEditor";

export function SharedTheme({ message, guildId }: { message: Message; guildId?: string | null }) {
  const { author } = message;
  const member = useMember(guildId, author.id) ?? message.member;
  const relationship = useRelationship(author.id);
  const theme = sharedTheme(message.shared_client_theme);
  if (!theme) return null;
  const name = displayName(author, member, guildId == null ? relationship : undefined);
  return <div className="sharedThemeCard">
    <div className="sharedThemePreview">
      <div className="sharedThemeSwatch" role="img" aria-label="Custom theme preview" style={{ background: themeGradient(theme) }} />
      <div className="sharedThemeByline">
        <Text variant="body-md/semibold" color="text-strong">{t("KSBBpC")} <NitroWheelIcon size="xs" /></Text>
        <Text variant="body-sm/medium" color="text-subtle">{tx("fQPSEf", { username: <span key={author.id}>
          <Avatar size={20} src={displayAvatarURL(author, member, guildId, false, 40)} />{name}
        </span> })}</Text>
      </div>
    </div>
    <Button onClick={() => previewTheme(theme)}>{t("SKNnqq")}</Button>
  </div>;
}
