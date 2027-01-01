import type { ComponentProps } from "react";
import { cx, Popout } from "@/components/common";
import { useReducedMotion } from "@/components/common/useReducedMotion";
import { defaultRoleColor } from "@/discord/roleColors";
import type { RoleColors } from "@/discord/types";
import { t } from "@/i18n";
import { CheckmarkLargeIcon, EyeDropperIcon } from "@/icons";
import { intToHex, roleGradientCSS } from "@/utils/colors";
import { perceivedBrightness, rgbHex } from "@/utils/profileColors";
import { useLocalPrefs } from "@/views/settings/prefs";
import { CustomColor, navigateSwatches } from "./GuildAppearance";
import "./roleColors.css";

export const gradients = [
  ["fire", 0xaa3b3b, 0xff4848], ["golddust", 0xd4843d, 0xffde90], ["emerald", 0x369876, 0x71ff9e],
  ["diamond", 0x4cadd0, 0xb2f9ff], ["blurple", 0x9e6bff, 0x9fc1ff], ["cupid", 0xff5dd6, 0xff9cbf],
  ["rosegold", 0x907575, 0xffcec6], ["desert", 0x9b8666, 0xffe1b4], ["moss", 0x749472, 0xb3e1b9],
  ["platinum", 0x8799ae, 0xf1f7ff], ["plum", 0x826bc2, 0xb7a7f1], ["rose", 0x965f7f, 0xffaadc],
] as const;

export interface Selection {
  colors: RoleColors;
  disabled: boolean;
  onChange(colors: RoleColors): void;
}

export function GradientPicker({ colors, disabled, onChange, position = "right" }: Selection & { position?: ComponentProps<typeof Popout>["position"] }) {
  const start = colors.primary_color, end = colors.secondary_color ?? defaultRoleColor;
  const selected = gradients.findIndex(([, a, b]) => a === start && b === end);
  function pick(primary_color: number, secondary_color: number) {
    onChange({ primary_color, secondary_color, tertiary_color: null });
  }
  return <div className="guildGradientPicker" role="group" aria-label={t("XpWmJz")} onKeyDown={navigateSwatches}>
    <div className="guildGradientBar" style={{ background: `linear-gradient(90deg, ${rgbHex(start)}, ${rgbHex(end)})` }}>
      {[start, end].map((color, index) => {
        const label = t(index === 0 ? "apbXbH" : "JaVq1b");
        return <Popout key={index} position={position} renderPopout={({ closePopout }) => <CustomColor color={color} close={closePopout}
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

export function gradient(colors: RoleColors) {
  return roleGradientCSS({ primaryColor: rgbHex(colors.primary_color), secondaryColor: intToHex(colors.secondary_color),
    tertiaryColor: intToHex(colors.tertiary_color) });
}

export function SampleAuthor({ colors, name = t("cqpybK") }: { colors: RoleColors; name?: string }) {
  const animate = !useReducedMotion();
  const factor = useLocalPrefs((s) => s.desaturateUserColors ? s.saturation : 1);
  const enhanced = colors.secondary_color != null;
  return <span className={cx("username", enhanced && animate && "guildRoleMotion")} data-text={name}
    data-username-has-gradient={enhanced || undefined} style={{ color: intToHex(colors.primary_color) ?? undefined,
      backgroundImage: enhanced ? gradient(colors) : undefined,
      filter: enhanced || factor !== 1 ? `saturate(${factor}) brightness(var(--role-preview-brightness, 1))` : undefined }}>{name}</span>;
}
