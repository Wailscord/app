import { InfoBox } from "./fields";
import { useState } from "react";
import { Button, FormItem, Text } from "@/components/common";
import { defaultRoleColor, roleStyle, solidColor, styleDefaults, type RoleStyle } from "@/discord/roleColors";
import type { RoleIconChange } from "@/discord/roleIcons";
import type { Role } from "@/discord/types";
import { t, tx } from "@/i18n";
import { BoostGemIcon } from "@/icons";
import { emojiImageURL } from "@/markdown/emojiImage";
import { assetURL } from "@/utils/cdn";
import { roleIconSource } from "@/utils/roleIcon";
import { openWidgetBoost } from "@/views/guildSpace/boosts";
import { boostSKUs } from "@/views/guildSpace/boosts/model";
import { gradient, GradientPicker, SampleAuthor, type Selection } from "./GradientPicker";
import { GuildColorPicker, GuildMessageSample } from "./GuildAppearance";
import { RoleIconEditor } from "./RoleIcon";
import "./roleColors.css";

const styles = [["solid", "8Qyahn"], ["gradient", "XpWmJz"], ["holographic", "QTKppe"]] as const;

function UnlockStyles({ guildId, disabled }: { guildId: string; disabled: boolean }) {
  const [error, setError] = useState(false);
  const magical = t("+/IHLl");
  function unlock() {
    setError(false);
    void openWidgetBoost(guildId, boostSKUs.roleStyles).catch(() => setError(true));
  }
  return <div className="guildStyleUnlock">
    <div>
      <Text variant="body-sm/semibold">{tx("VpEDJc", { magical: <span className="guildStyleMagic" data-text={magical}
        style={{ backgroundImage: gradient(styleDefaults.holographic) }}>{magical}</span> })}</Text>
      <Text variant="body-xs/medium">{t("FJZeZF")}</Text>
      {error && <Text variant="body-sm/normal" color="text-feedback-critical" role="alert">{t("ZF3EfP")}</Text>}
    </div>
    <Button variant="expressive" icon={BoostGemIcon} disabled={disabled} onClick={unlock}>{t("+7XY31")}</Button>
  </div>;
}

interface Props extends Selection {
  guildId: string;
  role?: Role;
  enhanced: boolean;
  icons: boolean;
  badge?: RoleIconChange;
  onIcon(value: RoleIconChange): void;
  onStyle(style: RoleStyle): void;
}

export function RoleColorsEditor({ guildId, role, enhanced, colors, disabled, onChange, onStyle, icons, badge, onIcon }: Props) {
  const style = enhanced ? roleStyle(colors) : "solid";
  const src = badge ? badge.icon ?? (badge.unicode_emoji ? emojiImageURL(badge.unicode_emoji) : undefined)
    : role && (icons || role.tags?.subscription_listing_id != null) ? roleIconSource(role, 32) : undefined;
  const icon = { dark: src ?? assetURL("6263c90899ad6dae.svg"), light: src ?? assetURL("36799e0a695f945e.svg") };
  const display = style === "solid" && colors.secondary_color != null ? solidColor(colors.primary_color) : colors;
  return <>
    <FormItem title={t("9wVJRB")}>
      <div className="guildRoleStyles">
        {styles.map(([key, label]) => <button type="button" key={key} className="wc-focus-ring" aria-pressed={key === style}
          disabled={disabled || (!enhanced && key !== "solid")} onClick={() => { if (key !== style) onStyle(key); }}>
          <div className="guildStyleThumbnail"><GuildMessageSample thumbnail icon={icon} author={<SampleAuthor colors={styleDefaults[key]} />} /></div>
          <span>{t(label)}</span>
        </button>)}
      </div>
      {!enhanced && <UnlockStyles guildId={guildId} disabled={disabled} />}
    </FormItem>
    {style === "holographic" ? <div className="guildStyleInfo"><InfoBox>{t("tBhCyr")}</InfoBox></div> :
      <FormItem title={t("1F6FzL")} required description={t("9UCxlf")}>
        {style === "gradient" ? <GradientPicker {...{ colors, disabled, onChange }} /> :
          <GuildColorPicker label={t("1F6FzL")} defaultColor={defaultRoleColor} color={colors.primary_color || defaultRoleColor}
            position="right" disabled={disabled} onChange={(value) => onChange(solidColor(value === defaultRoleColor ? 0 : Math.max(1, value)))} />}
      </FormItem>}
    <RoleIconEditor guildId={guildId} src={src} enabled={icons} disabled={disabled} onChange={onIcon} />
    <GuildMessageSample icon={icon} author={<SampleAuthor colors={display} />}
      notice={style !== "solid" && <Text className="guildStyleNotice" variant="body-xs/medium" color="text-subtle">{t("nxwm3I")}</Text>} />
  </>;
}
