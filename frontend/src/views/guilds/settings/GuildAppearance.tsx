import { useState, type CSSProperties, type KeyboardEvent, type ReactNode } from "react";
import { cx, Popout, Tooltip, useRestoreFocus } from "@/components/common";
import { t } from "@/i18n";
import { CheckmarkLargeIcon, PencilIcon } from "@/icons";
import { displayCompactAvatars, getTheme, isCompact, useUserSetting, type Theme } from "@/stores/userSettings";
import { assetURL } from "@/utils/cdn";
import { hexToInt } from "@/utils/colors";
import { perceivedBrightness, rgbHex } from "@/utils/profileColors";
import { timestampPresentation } from "@/views/chat/message/presentation";
import { ColorControls } from "@/views/settings/ProfileColorSettings";
import { guildPalette } from "../guildPalette";
import "@/views/chat/message/message.css";
import "./officialMessageSettings.css";

const avatar = "content/2532e8cd0600ccfbc61ff81c21959bde90a6645d0e71644a92f6cde5bfc48439.png";
const presets = guildPalette.map(hexToInt);
const themes = ["dark", "darker", "midnight", "light"] as const;

interface Selection {
  color: number;
  onChange(color: number): void;
}

export function CustomColor({ color, onChange, close }: Selection & { close(): void }) {
  useRestoreFocus();
  return <div className="profileColorPicker officialCustomPicker" role="dialog" aria-label={t("WTqQ5e")}>
    <ColorControls color={color} onChange={onChange} close={close} />
  </div>;
}

export function navigateSwatches(event: KeyboardEvent<HTMLDivElement>) {
  if (event.key !== "ArrowLeft" && event.key !== "ArrowRight" && event.key !== "Home" && event.key !== "End") return;
  const buttons = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>("button:not(:disabled)"));
  const index = buttons.indexOf(event.target as HTMLButtonElement);
  if (index < 0) return;
  event.preventDefault();
  const step = event.key === "ArrowLeft" ? -1 : 1;
  const next = event.key === "Home" ? 0 : event.key === "End" ? buttons.length - 1 : (index + step + buttons.length) % buttons.length;
  buttons[next].focus();
}

interface PickerProps extends Selection {
  defaultColor: number;
  label: string;
  disabled: boolean;
  position?: "right" | "bottom";
}

export function GuildColorPicker({ color, defaultColor, label, disabled, onChange, position }: PickerProps) {
  const preset = presets.indexOf(color);
  const custom = color !== defaultColor && preset === -1;
  const hex = rgbHex(color);
  const ink = perceivedBrightness(color) < 204 ? "white" : "black";
  const check = <CheckmarkLargeIcon size="custom" width={19} height={19} color={ink} />;
  return <div className="officialSwatches" role="group" aria-label={label} onKeyDown={navigateSwatches}>
    <Tooltip text={t("bBvAEH")} position="bottom">
      <button type="button" className="wc-focus-ring" disabled={disabled} aria-label={t("bBvAEH")} aria-pressed={color === defaultColor}
        style={{ backgroundColor: rgbHex(defaultColor) }} onClick={() => onChange(defaultColor)}>
        {color === defaultColor && check}
      </button>
    </Tooltip>
    <Tooltip text={t("FHBa/1")} position="bottom">
      <div className="officialCustomSwatch">
        <Popout position={position} renderPopout={({ closePopout }) => <CustomColor color={color} onChange={onChange} close={closePopout} />}>
          <button type="button" className="wc-focus-ring" disabled={disabled} aria-label={t("FHBa/1")} aria-haspopup="dialog"
            aria-pressed={custom} aria-description={custom ? hex : undefined} style={{ backgroundColor: color === defaultColor ? undefined : hex }}>
            <PencilIcon size="custom" width={14} height={14} color={custom ? ink : "white"} />
            {custom && check}
          </button>
        </Popout>
      </div>
    </Tooltip>
    <div className="officialPresets">
      {presets.map((value, index) => <button key={value} type="button" className="wc-focus-ring" disabled={disabled} aria-label={guildPalette[index]}
        tabIndex={index === Math.max(0, preset) ? 0 : -1}
        aria-pressed={value === color} style={{ backgroundColor: guildPalette[index] }} onClick={() => onChange(value)}>
        {value === color && <CheckmarkLargeIcon size="custom" width={16} height={16} color={ink} />}
      </button>)}
    </div>
  </div>;
}

export function GuildMessageSample({ author, paint, icon, notice, thumbnail }: {
  author?: ReactNode;
  icon?: { light: string; dark: string };
  paint?: (theme: Theme) => CSSProperties | undefined;
  notice?: ReactNode;
  thumbnail?: boolean;
}) {
  const [stamp] = useState(() => new Date().toISOString());
  const compact = useUserSetting(isCompact);
  const showAvatar = useUserSetting(() => !isCompact() || displayCompactAvatars());
  const { text, widthClass } = timestampPresentation(stamp, compact);
  const time = <span className={cx("timestamp", compact ? widthClass : "timestampInline")}>{text}</span>;
  const theme = useUserSetting(getTheme);
  const contents = (light: boolean) => <div className="contents">
    {showAvatar && <img className={cx("avatar", compact && "compactAvatar")} alt="" src={assetURL(avatar)} />}
    <div className="header">
      {compact && time}
      <span className={cx("headerText", !!icon && "hasRoleIcon")}>
        {author ?? <span className="username">{t("cqpybK")}</span>}
        {icon && <img className="roleIcon" alt="" src={light ? icon.light : icon.dark} />}
      </span>
      {!compact && time}
    </div>
    <div className="messageContent">{t("Mi9Kbe")}</div>
  </div>;
  const classes = cx("chatMessage", !!paint && "guildOfficialMessage", compact ? "compact" : "cozy");
  if (thumbnail) return <div className={classes} aria-hidden>{contents(theme === "light")}</div>;
  return <div className="officialPreview" aria-hidden inert>
    {themes.map((theme) => <div key={theme} className={cx("officialSample", (theme === "darker" || theme === "midnight") && "theme-dark", `theme-${theme}`)}>
      <div className={classes} style={paint?.(theme)}>{contents(theme === "light")}</div>
      {theme === "light" && notice}
    </div>)}
  </div>;
}
