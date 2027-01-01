import { Fragment, useId, type ComponentProps, type ReactNode } from "react";
import { Button, Popout, Text, Tooltip, cx } from "@/components/common";
import { t } from "@/i18n";
import { CirclePlusIcon, CircleErrorIcon, NitroWheelIcon, RetryIcon, TrashIcon } from "@/icons";
import { rgbHex, type ProfileTheme } from "@/utils/profileColors";
import { ColorPicker } from "@/views/settings/ProfileColorSettings";

export interface Clear { type: "remove" | "reset"; label: string; run(): void }

export function StyleGroup({ heading, nitro, disabled, badge, error, children }: {
  heading: string; nitro?: boolean; disabled?: boolean; badge?: ReactNode; error?: string; children: ReactNode;
}) {
  return <section className={cx("pe-group", disabled && "is-disabled")}>
    <div className="pe-groupTitle"><Text tag="h3" variant="body-sm/medium" color="currentColor">{heading}</Text>
      {nitro && <Tooltip text={t("5AFxuK")} shouldShow={disabled ? false : undefined}><span role="img" aria-label={t("5AFxuK")}><NitroWheelIcon size="xs" color={disabled ? "var(--icon-muted)" : "currentColor"} /></span></Tooltip>}
      {badge && <span aria-hidden>{badge}</span>}</div>
    {children}
    {error && <div className="pe-error" role="alert"><CircleErrorIcon size="xs" color="currentColor" /><Text variant="body-xs/normal" color="none">{error}</Text></div>}
  </section>;
}

type Shape = "square" | "bar" | "tall";

function Frame({ label, shape, disabled, invalid, clear, children }: { label: string; shape: Shape; disabled?: boolean; invalid?: boolean; clear?: Clear; children: ReactNode }) {
  const ClearIcon = clear?.type === "remove" ? TrashIcon : RetryIcon;
  return <fieldset className={cx("pe-tile", `is-${shape}`, invalid && "is-invalid")} disabled={disabled}>
    <legend className="hiddenVisually">{label}</legend>
    {children}
    {clear && !disabled && <div className={cx("pe-clear", clear.type === "reset" && "is-shown")}><Tooltip text={t(clear.type === "remove" ? "N86XcP" : "wgIPss")}>
      <Button variant="overlay-secondary" size="small" icon={ClearIcon} aria-label={clear.label} onClick={clear.run} />
    </Tooltip></div>}
  </fieldset>;
}

interface TileProps {
  label: string; action: string; value: string; hint?: string; shape?: Shape; disabled?: boolean; clear?: Clear; empty?: boolean; overlay?: boolean; invalid?: boolean;
  open?(): void; interact?(active: boolean): void; popup?: ComponentProps<typeof Popout>["renderPopout"]; children?: ReactNode;
}

export function StyleTile({ label, action, value, hint, shape = "square", disabled, clear, empty, overlay, invalid, open, interact, popup, children }: TileProps) {
  const id = useId();
  const button = <button type="button" className="pe-tileButton wc-focus-ring" aria-label={action} aria-describedby={id} aria-haspopup="dialog" onClick={open} />;
  return <Frame label={label} shape={shape} disabled={disabled} invalid={invalid} clear={clear}>
    <div className="pe-tileInner" onMouseEnter={interact && (() => interact(true))} onMouseLeave={interact && (() => interact(false))}
      onFocus={interact && (() => interact(true))} onBlur={interact && (() => interact(false))}>
      <span id={id} className="hiddenVisually">{t("kzUdSh", { value })} {hint}</span>
      <div className="pe-tilePreview">{children}</div>
      {popup ? <Popout renderPopout={popup}>{button}</Popout> : button}
      {overlay && <div className="pe-overlay" />}
      {empty && <CirclePlusIcon className="pe-tileAdd" size="md" color="var(--icon-strong)" />}
    </div>
  </Frame>;
}

const lowContrast = (color: number) => {
  const channel = (shift: number) => {
    const value = (color >> shift & 255) / 255;
    return value <= .03928 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4;
  };
  return 1.05 / (.2126 * channel(16) + .7152 * channel(8) + .0722 * channel(0) + .05) < 3;
};

export function ThemeTile({ label, colors, palette, shape = "square", disabled, clear, change }: {
  label: string; colors: ProfileTheme; palette: ProfileTheme; shape?: Shape; disabled?: boolean; clear?: Clear; change(colors: ProfileTheme): void;
}) {
  const id = useId();
  const [primary, accent] = colors;
  const choices = [
    { key: "primary", color: primary, name: t("1PvTpO"), value: t("v4X2kc", { colorHex: rgbHex(primary) }), set: (color: number) => change([color, accent]) },
    { key: "accent", color: accent, name: t("stG76C"), value: t("I0tmru", { colorHex: rgbHex(accent) }), set: (color: number) => change([primary, color]) },
  ];
  return <Frame label={label} shape={shape} disabled={disabled} clear={clear}>
    <div className="pe-theme" style={{ background: `linear-gradient(to bottom, ${rgbHex(primary)}, ${rgbHex(accent)})` }}>{choices.map(({ key, color, name, value, set }) => <Fragment key={key}>
      <span id={`${id}-${key}`} className="hiddenVisually">{value}</span>
      <Popout renderPopout={({ closePopout }) => <ColorPicker color={color} palette={palette} onChange={set} close={closePopout} />}>
        <button type="button" className="pe-swatch wc-focus-ring" data-swatch={key} aria-label={name} aria-describedby={`${id}-${key}`} aria-haspopup="dialog">
          <span className={cx(lowContrast(color) && "is-low")} style={{ background: rgbHex(color) }} /></button>
      </Popout>
    </Fragment>)}</div>
  </Frame>;
}
