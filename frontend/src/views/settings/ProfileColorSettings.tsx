import { useEffect, useMemo, useRef, useState, type PointerEvent } from "react";
import { Button, FormItem, Popout, Text, TextInput, useRestoreFocus } from "@/components/common";
import { EyeDropperIcon, NitroWheelIcon, PencilIcon } from "@/icons";
import { t } from "@/i18n";
import type { ProfileChanges } from "@/stores/actions/account";
import { hexToInt } from "@/utils";
import { rgbHex, type ProfileTheme } from "@/utils/profileColors";
import { hsv, rgb, type HSV } from "@/utils/colorSpace";
import "./account.css";

interface PickerProps {
  color: number;
  palette: ProfileTheme;
  onChange: (color: number) => void;
  onOpenChange: (open: boolean) => void;
}

function ColorSpectrum({ selection, select }: { selection: HSV; select: (next: HSV) => void }) {
  function move(x: number, y: number) {
    select({ ...selection, saturation: Math.min(1, Math.max(0, x)), value: Math.min(1, Math.max(0, y)) });
  }

  function point(event: PointerEvent<HTMLDivElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    move((event.clientX - rect.left) / rect.width, (rect.bottom - event.clientY) / rect.height);
  }

  const { hue, saturation, value } = selection;
  return <div className="profileColorSpectrum wc-focus-ring" style={{ backgroundColor: `hsl(${hue} 100% 50%)` }}
    role="slider" tabIndex={0} aria-label={t("5PWWCY")} aria-valuenow={Math.round(saturation * 100)} aria-valuetext={rgbHex(rgb(selection))}
    onKeyDown={(event) => {
      const step = event.shiftKey ? 0.1 : 0.01;
      switch (event.key) {
        case "ArrowLeft": move(saturation - step, value); break;
        case "ArrowRight": move(saturation + step, value); break;
        case "ArrowDown": move(saturation, value - step); break;
        case "ArrowUp": move(saturation, value + step); break;
        case "Home": move(0, value); break;
        case "End": move(1, value); break;
        default: return;
      }
      event.preventDefault();
    }}
    onPointerDown={(event) => { if (event.button === 0) { event.currentTarget.setPointerCapture(event.pointerId); point(event); } }}
    onPointerMove={(event) => { if (event.currentTarget.hasPointerCapture(event.pointerId)) point(event); }}>
    <span style={{ left: `${saturation * 100}%`, top: `${(1 - value) * 100}%` }} />
  </div>;
}

export function ColorPicker({ onOpenChange, ...props }: PickerProps & { close: () => void }) {
  useRestoreFocus();
  useEffect(() => {
    onOpenChange(true);
    return () => onOpenChange(false);
  }, [onOpenChange]);
  return <div className="profileColorPicker" role="dialog" aria-label={t("WTqQ5e")}>
    <ColorControls {...props} />
  </div>;
}

export function ColorControls({ color, palette, onChange, close }: Pick<PickerProps, "color" | "onChange"> & {
  palette?: ProfileTheme;
  close?: () => void;
}) {
  const [selection, setSelection] = useState(() => hsv(color));
  const [hex, setHex] = useState(() => rgbHex(color).slice(1));
  const input = useRef<HTMLInputElement>(null);
  const EyeDropper = (window as Window & { EyeDropper?: new () => { open: () => Promise<{ sRGBHex: string }> } }).EyeDropper;
  useEffect(() => { if (palette) input.current?.select(); }, [palette]);

  function select(next: HSV) {
    const value = rgb(next);
    setSelection(next);
    setHex(rgbHex(value).slice(1));
    if (value !== color) onChange(value);
  }

  function enter(value: string) {
    const digits = value.trim().replace(/^#/, "");
    if (!/^[\da-f]{0,6}$/i.test(digits)) return;
    setHex(digits);
    if (digits.length === 6) {
      const next = hexToInt(digits);
      setSelection(hsv(next));
      onChange(next);
    }
  }

  async function sample() {
    if (!EyeDropper) return;
    try {
      const { sRGBHex } = await new EyeDropper().open();
      if (input.current) enter(sRGBHex);
    } catch (error) {
      if (!(error instanceof DOMException && error.name === "AbortError")) console.warn("[profile] color sampling failed", error);
    }
  }

  const suggestions = useMemo(() => {
    if (!palette) return;
    const base = hsv(palette[0]);
    const colors = new Set(palette);
    for (const turn of [270, 180, 90]) {
      colors.add(rgb({ hue: (base.hue + turn) % 360, saturation: Math.max(0.3, base.saturation), value: Math.max(0.3, base.value) }));
    }
    return Array.from(colors, rgbHex);
  }, [palette]);
  return <>
    <ColorSpectrum selection={selection} select={select} />
    <input className="profileColorHue wc-focus-ring" type="range" min={0} max={360} aria-label={t("2d7Mkg")} value={selection.hue}
      onChange={(event) => select({ ...selection, hue: event.currentTarget.valueAsNumber })} />
    <TextInput inputRef={input} aria-label={t("5J59hU")} value={hex} onChange={enter} prefix="#" maxLength={7} spellCheck={false}
      onKeyDown={(event) => { if (close && event.key === "Enter") { event.preventDefault(); close(); } }}
      onBlur={() => { if (hex.length !== 6) setHex(rgbHex(color).slice(1)); }}
      onPaste={(event) => {
        const text = event.clipboardData.getData("text").trim();
        if (/^#?[\da-f]{6}$/i.test(text)) { event.preventDefault(); enter(text); }
      }}
      trailing={EyeDropper && <Button variant="icon-only" size="small" icon={EyeDropperIcon} aria-label={t("0dU9Ny")} onClick={() => void sample()} />} />
    {suggestions && <div className="profileColorSuggestions">
      {suggestions.map((hex) => <button type="button" className="wc-focus-ring" key={hex} aria-label={t("XFIqyk", { hex })} title={hex}
        style={{ backgroundColor: hex }} onClick={() => enter(hex)} />)}
    </div>}
  </>;
}

function Swatch({ label, disabled, ...props }: PickerProps & { label?: string; disabled: boolean }) {
  const color = rgbHex(props.color);
  return <div className="profileColorSwatch">
    <Popout renderPopout={({ closePopout }) => <ColorPicker {...props} close={closePopout} />}>
      <button type="button" className="wc-focus-ring" disabled={disabled} aria-label={t("Qp04hK")} aria-description={label ? `${label}, ${color}` : color} aria-haspopup="dialog" title={color}
        style={{ backgroundColor: color }}><PencilIcon size="custom" width={14} height={14} /></button>
    </Popout>
    {label && <Text variant="body-xs/normal">{label}</Text>}
  </div>;
}

export function ProfileColorSettings({ server, nitro, disabled, accent, theme, inherited, palette, onOpenChange, edit }: {
  server: boolean;
  nitro: boolean;
  disabled: boolean;
  accent: number | null;
  theme: ProfileTheme | null;
  inherited: ProfileTheme | null;
  palette: ProfileTheme;
  onOpenChange: (open: boolean) => void;
  edit: (changes: ProfileChanges) => void;
}) {
  if (!server && !nitro) return <FormItem title={t("/X3fkf")} disabled={disabled}>
    <div className="profileColorRow">
      <Swatch color={accent ?? palette[0]} palette={palette} disabled={disabled} onOpenChange={onOpenChange}
        onChange={(accentColor) => edit({ accentColor })} />
      {accent != null && <Button variant="secondary" size="small" disabled={disabled} onClick={() => edit({ accentColor: null })}>{t("CHf9iJ")}</Button>}
    </div>
  </FormItem>;

  const [primary, secondary] = theme ?? inherited ?? palette;
  const common = { palette, disabled: disabled || !nitro, onOpenChange };
  return <FormItem title={<span className="profileThemeTitle">{t("DMeO2X")} <NitroWheelIcon size="xs" aria-label={t("ZCsqqJ")} /></span>} disabled={common.disabled}>
    <div className="profileColorRow">
      <Swatch {...common} label={t("C3KTQk")} color={primary} onChange={(color) => edit({ themeColors: [color, secondary] })} />
      <Swatch {...common} label={t("8elvy6")} color={secondary} onChange={(color) => edit({ themeColors: [primary, color] })} />
      {theme && <Button variant="secondary" size="small" disabled={disabled} title={server ? t("MA9iNr") : undefined}
        onClick={() => edit({ themeColors: null })}>{t("L+GmoR")}</Button>}
    </div>
  </FormItem>;
}
