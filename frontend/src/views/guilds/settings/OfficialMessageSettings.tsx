import { Heading, Text } from "@/components/common";
import { t } from "@/i18n";
import { DEFAULT_OFFICIAL_COLOR } from "@/stores/officialMessages";
import { officialMessagePaint } from "@/views/chat/message/official";
import { useLocalPrefs } from "@/views/settings/prefs";
import { GuildColorPicker, GuildMessageSample } from "./GuildAppearance";

interface Props {
  color: number;
  disabled: boolean;
  onChange(color: number): void;
}

export function OfficialMessageSettings(props: Props) {
  const factor = useLocalPrefs((s) => s.desaturateUserColors ? s.saturation : 1);
  return <div className="officialSettings">
    <div>
      <Heading variant="heading-lg/semibold">{t("xHEzFh")}</Heading>
      <Text variant="body-sm/medium" color="text-default">{t("JTlr3L")}</Text>
    </div>
    <div>
      <Text variant="body-md/medium" color="text-default">{t("2uQ6wZ")}</Text>
      <GuildColorPicker {...props} defaultColor={DEFAULT_OFFICIAL_COLOR} label={t("2uQ6wZ")} />
    </div>
    <div>
      <Text variant="body-md/medium" color="text-default">{t("VI0jGW")}</Text>
      <GuildMessageSample paint={(theme) => officialMessagePaint(props.color, theme, "default", factor)} />
    </div>
  </div>;
}
