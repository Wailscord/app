import { useId, type ComponentProps, type ReactNode } from "react";
import { Popout, Text, Tooltip, cx } from "@/components/common";
import { t } from "@/i18n";
import { CirclePlusIcon, CircleErrorIcon, NitroWheelIcon, RetryIcon, TrashIcon } from "@/icons";
import { rgbHex, type ProfileTheme } from "@/utils/profileColors";
import { ColorPicker } from "@/views/settings/ProfileColorSettings";

export interface Clear { type: "remove" | "reset"; label: string; run(): void }

export function StyleGroup({ heading, nitro, disabled, badge, error, children }: {
  heading: string; nitro?: boolean; disabled?: boolean; badge?: ReactNode; error?: string; children: ReactNode;
}) {
  return <section className={cx("pe-group", disabled && "is-disabled")}>
    <Text tag="h3" variant="body-sm/medium" color="currentColor" className="pe-groupTitle">{heading}{nitro && <NitroWheelIcon size="xs" color="currentColor" />}{badge}</Text>
    {children}
    {error && <div className="pe-error" role="alert"><CircleErrorIcon size="xs" color="currentColor" /><Text variant="body-xs/normal" color="none">{error}</Text></div>}
  </section>;
}

function Frame({ label, shape, disabled, clear, children }: { label: string; shape: "square" | "bar"; disabled?: boolean; clear?: Clear; children: ReactNode }) {
  const ClearIcon = clear?.type === "remove" ? TrashIcon : RetryIcon;
  return <fieldset className={cx("pe-tile", `is-${shape}`)} disabled={disabled}>
    <legend className="hiddenVisually">{label}</legend>
    <div className="pe-tileInner">{children}</div>
    {clear && !disabled && <Tooltip text={t(clear.type === "remove" ? "N86XcP" : "wgIPss")}>
      <button type="button" className={cx("pe-clear wc-focus-ring", clear.type === "reset" && "is-shown")} aria-label={clear.label} onClick={clear.run}><ClearIcon size="xs" color="currentColor" /></button>
    </Tooltip>}
  </fieldset>;
}

interface TileProps {
  label: string; action: string; value: string; hint?: string; shape?: "square" | "bar"; disabled?: boolean; clear?: Clear; empty?: boolean;
  open?(): void; popup?: ComponentProps<typeof Popout>["renderPopout"]; children?: ReactNode;
}

export function StyleTile({ label, action, value, hint, shape = "square", disabled, clear, empty, open, popup, children }: TileProps) {
  const id = useId();
  const button = <button type="button" className="pe-tileButton wc-focus-ring" aria-label={action} aria-describedby={id} aria-haspopup="dialog" onClick={open} />;
  return <Frame label={label} shape={shape} disabled={disabled} clear={clear}>
    <span id={id} className="hiddenVisually">{t("kzUdSh", { value })} {hint}</span>
    <div className="pe-tilePreview">{children}</div>
    {popup ? <Popout renderPopout={popup}>{button}</Popout> : button}
    {empty && <CirclePlusIcon className="pe-tileAdd" size="md" color="currentColor" />}
  </Frame>;
}

export function ThemeTile({ label, colors, palette, disabled, clear, change }: {
  label: string; colors: ProfileTheme; palette: ProfileTheme; disabled?: boolean; clear?: Clear; change(colors: ProfileTheme): void;
}) {
  const id = useId();
  const [primary, accent] = colors;
  const choices = [
    { key: "primary", color: primary, name: t("1PvTpO"), value: t("v4X2kc", { colorHex: rgbHex(primary) }), set: (color: number) => change([color, accent]) },
    { key: "accent", color: accent, name: t("stG76C"), value: t("I0tmru", { colorHex: rgbHex(accent) }), set: (color: number) => change([primary, color]) },
  ];
  return <Frame label={label} shape="square" disabled={disabled} clear={clear}>
    <div className="pe-theme" style={{ background: `linear-gradient(${rgbHex(primary)}, ${rgbHex(accent)})` }}>{choices.map(({ key, color, name, value, set }) => <div key={key}>
      <span id={`${id}-${key}`} className="hiddenVisually">{value}</span>
      <Popout renderPopout={({ closePopout }) => <ColorPicker color={color} palette={palette} onChange={set} onOpenChange={() => undefined} close={closePopout} />}>
        <button type="button" className="pe-swatch wc-focus-ring" style={{ background: rgbHex(color) }} aria-label={name} aria-describedby={`${id}-${key}`} aria-haspopup="dialog" />
      </Popout>
    </div>)}</div>
  </Frame>;
}
