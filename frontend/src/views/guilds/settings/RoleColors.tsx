import { InfoBox } from "./fields";
import { useState } from "react";
import { Button, cx, FormItem, Popout, Text } from "@/components/common";
import { useReducedMotion } from "@/components/common/useReducedMotion";
import { defaultRoleColor, roleStyle, solidColor, styleDefaults, type RoleStyle } from "@/discord/roleColors";
import type { RoleIconChange } from "@/discord/roleIcons";
import type { Role, RoleColors } from "@/discord/types";
import { t, tx } from "@/i18n";
import { BoostGemIcon, CheckmarkLargeIcon, EyeDropperIcon } from "@/icons";
import { emojiImageURL } from "@/markdown/emojiImage";
import { assetURL } from "@/utils/cdn";
import { roleIconSource } from "@/utils/roleIcon";
import { intToHex, roleGradientCSS } from "@/utils/colors";
import { perceivedBrightness, rgbHex } from "@/utils/profileColors";
import { openWidgetBoost } from "@/views/guildSpace/boosts";
import { boostSKUs } from "@/views/guildSpace/boosts/model";
import { useLocalPrefs } from "@/views/settings/prefs";
import { CustomColor, GuildColorPicker, GuildMessageSample, navigateSwatches } from "./GuildAppearance";
import { RoleIconEditor } from "./RoleIcon";
import "./roleColors.css";

const gradients = [
  ["fire", 0xaa3b3b, 0xff4848], ["golddust", 0xd4843d, 0xffde90], ["emerald", 0x369876, 0x71ff9e],
  ["diamond", 0x4cadd0, 0xb2f9ff], ["blurple", 0x9e6bff, 0x9fc1ff], ["cupid", 0xff5dd6, 0xff9cbf],
  ["rosegold", 0x907575, 0xffcec6], ["desert", 0x9b8666, 0xffe1b4], ["moss", 0x749472, 0xb3e1b9],
  ["platinum", 0x8799ae, 0xf1f7ff], ["plum", 0x826bc2, 0xb7a7f1], ["rose", 0x965f7f, 0xffaadc],
] as const;
const styles = [["solid", "8Qyahn"], ["gradient", "XpWmJz"], ["holographic", "QTKppe"]] as const;

interface Selection {
  colors: RoleColors;
  disabled: boolean;
  onChange(colors: RoleColors): void;
}

function GradientPicker({ colors, disabled, onChange }: Selection) {
  const start = colors.primary_color, end = colors.secondary_color ?? defaultRoleColor;
  const selected = gradients.findIndex(([, a, b]) => a === start && b === end);
  function pick(primary_color: number, secondary_color: number) {
    onChange({ primary_color, secondary_color, tertiary_color: null });
  }
  return <div className="guildGradientPicker" role="group" aria-label={t("XpWmJz")} onKeyDown={navigateSwatches}>
    <div className="guildGradientBar" style={{ background: `linear-gradient(90deg, ${rgbHex(start)}, ${rgbHex(end)})` }}>
      {[start, end].map((color, index) => {
        const label = t(index === 0 ? "apbXbH" : "JaVq1b");
        return <Popout key={index} position="right" renderPopout={({ closePopout }) => <CustomColor color={color} close={closePopout}
          onChange={(value) => index === 0 ? pick(Math.max(1, value), end) : pick(start, Math.max(1, value))} />}>
          <button type="button" className="wc-focus-ring" disabled={disabled} aria-label={label} title={label} aria-haspopup="dialog"
            aria-description={rgbHex(color)} style={{ backgroundColor: rgbHex(color), color: perceivedBrightness(color) < 230 ? "white" : "black" }}>
            <EyeDropperIcon size="custom" width={14} height={14} />
          </button>
        </Popout>;
      })}
    </div>
    <div className="guildGradientPresets">
      {gradients.map(([name, a, b], index) => <button type="button" key={name} disabled={disabled} className="wc-focus-ring"
        aria-label={name} aria-pressed={selected === index} tabIndex={Math.max(0, selected) === index ? 0 : -1}
        style={{ background: `linear-gradient(180deg, ${rgbHex(a)}, ${rgbHex(b)})` }} onClick={() => pick(a, b)}>
        {selected === index && <CheckmarkLargeIcon size="xs" color={perceivedBrightness(a) < 204 ? "white" : "black"} />}
      </button>)}
    </div>
  </div>;
}

function gradient(colors: RoleColors) {
  return roleGradientCSS({ primaryColor: rgbHex(colors.primary_color), secondaryColor: intToHex(colors.secondary_color),
    tertiaryColor: intToHex(colors.tertiary_color) });
}

function SampleAuthor({ colors }: { colors: RoleColors }) {
  const animate = !useReducedMotion();
  const factor = useLocalPrefs((s) => s.desaturateUserColors ? s.saturation : 1);
  const name = t("cqpybK");
  const enhanced = colors.secondary_color != null;
  return <span className={cx("username", enhanced && animate && "guildRoleMotion")} data-text={name}
    data-username-has-gradient={enhanced || undefined} style={{ color: intToHex(colors.primary_color) ?? undefined,
      backgroundImage: enhanced ? gradient(colors) : undefined,
      filter: enhanced || factor !== 1 ? `saturate(${factor}) brightness(var(--role-preview-brightness, 1))` : undefined }}>{name}</span>;
}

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
