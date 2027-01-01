import { useState } from "react";
import { Popout, useRestoreFocus } from "@/components/common";
import { EyeDropperIcon } from "@/icons";
import { t } from "@/i18n";
import { hsv } from "@/utils/colorSpace";
import { gummyPalette, nameDefaults, namePresets, samePalette, type NameEffect } from "@/utils/displayNameOptions";
import { rgbHex } from "@/utils/profileColors";
import { ColorControls } from "./ProfileColorSettings";
import { navigateSwatches } from "./ThemeGallery";

interface Selection {
  effect: NameEffect;
  colors: number[];
  change: (colors: number[]) => void;
}

function paint(colors: number[], segmented: boolean) {
  if (!colors.length) return "var(--text-default)";
  if (colors.length === 1) return rgbHex(colors[0]);
  const stops = colors.map((rgb, i) => segmented ? `${rgbHex(rgb)} ${i * 100 / colors.length}% ${(i + 1) * 100 / colors.length}%` : rgbHex(rgb));
  return `linear-gradient(90deg,${stops.join(",")})`;
}

function CustomPalette({ effect, colors, change, close }: Selection & { close: () => void }) {
  useRestoreFocus();
  const [stop, setStop] = useState(0);
  const [hue, setHue] = useState(() => effect === 8 ? Math.round(hsv(colors[0]).hue + 18) % 360 : 0);
  function selectHue(value: number) {
    const next = (value + 360) % 360;
    setHue(next);
    change(gummyPalette(next));
  }
  return <div className="profileColorPicker nameStylePicker" role="dialog" aria-label={t("WTqQ5e")}>
    {effect === 8 ? <input autoFocus className="profileColorHue wc-focus-ring" type="range" min={0} max={359} value={hue}
      aria-label={t("FHBa/1")} onChange={(e) => selectHue(e.currentTarget.valueAsNumber)}
      onKeyDown={(e) => {
        switch (e.key) {
          case "ArrowLeft": case "ArrowDown": selectHue(hue - 5); break;
          case "ArrowRight": case "ArrowUp": selectHue(hue + 5); break;
          case "Home": selectHue(0); break;
          case "End": selectHue(359); break;
          case "Enter": case " ": close(); break;
          default: return;
        }
        e.preventDefault();
      }} /> : <>
      {colors.length > 1 && <div className="nameStyleStops" role="radiogroup" aria-label={t("JOpi7z")} onKeyDown={navigateSwatches}>
        {colors.map((value, i) => <button key={i} type="button" className="wc-focus-ring" role="radio" aria-checked={i === stop}
          tabIndex={i === stop ? 0 : -1} aria-label={t("FHfTsV", { number: i + 1, hexList: rgbHex(value) })}
          style={{ backgroundColor: rgbHex(value) }} onClick={() => setStop(i)} />)}
      </div>}
      <ColorControls key={stop} color={colors[stop] ?? 0} onChange={(value) => {
        const next = colors.slice();
        next[stop] = value;
        change(next);
      }} close={close} />
    </>}
  </div>;
}

export function NameStyleColors({ effect, colors, change }: Selection) {
  const presets = namePresets[effect];
  const single = presets[0].length === 1;
  const isDefault = single && samePalette(colors, nameDefaults[effect]);
  const selected = presets.findIndex((palette) => samePalette(palette, colors));
  const custom = !isDefault && selected < 0;
  return <div className="nameStyleColors" data-wide={!single && effect !== 8 ? presets[0].length : undefined}>
    <Popout position="top" align="left" renderPopout={({ closePopout }) =>
      <CustomPalette effect={effect} colors={colors} change={change} close={closePopout} />}>
      <button type="button" className="nameStyleCustom wc-focus-ring" aria-label={t("FHBa/1")} aria-pressed={custom} aria-haspopup="dialog"
        aria-description={custom ? t("7BFCRR", { color: colors.map(rgbHex).join(", ") }) : undefined}
        style={{ background: custom ? paint(colors, effect === 8) : undefined }}><EyeDropperIcon size="xs" /></button>
    </Popout>
    <div role="radiogroup" aria-label={t("JOpi7z")} onKeyDown={navigateSwatches} className="nameStylePalettes">
      {single && <button type="button" role="radio" className="wc-focus-ring" aria-label={t("bBvAEH")} aria-checked={isDefault}
        tabIndex={isDefault || custom ? 0 : -1} style={{ background: paint(nameDefaults[effect], false) }} onClick={() => change(nameDefaults[effect])} />}
      {presets.map((palette, i) => <button key={i} type="button" role="radio" className="wc-focus-ring"
        aria-label={t("FHfTsV", { number: i + 1, hexList: palette.map(rgbHex).join(", ") })} aria-checked={selected === i}
        tabIndex={selected === i || custom && !single && !i ? 0 : -1}
        style={{ background: paint(palette, effect === 8) }} onClick={() => change(palette)} />)}
    </div>
  </div>;
}
