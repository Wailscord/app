import { useState } from "react";
import { Button, Slider, Text, Tooltip, useEscapeLayer, useRestoreFocus } from "@/components/common";
import { t } from "@/i18n";
import { DiceIcon, MinusIcon, NitroWheelIcon, PlusMediumIcon, ShareIcon, ThemeDarkIcon, ThemeLightIcon, XSmallIcon } from "@/icons";
import { useCurrentUser } from "@/stores/user";
import { MAX_THEME_COLORS, randomColors, rotateHue, type ClientTheme } from "@/utils/clientTheme";
import { hexToInt } from "@/utils/colors";
import { rgbHex } from "@/utils/profileColors";
import { openNitroPurchase } from "@/views/nitroOrbs";
import { ColorControls } from "./ProfileColorSettings";
import { ShareTheme } from "./ShareTheme";
import { ThemeGallery } from "./ThemeGallery";
import { settingError, useThemesUnlocked } from "./prefs";
import { applyTheme, cancelTheme, editTheme, useThemeEditor } from "./themeEditor";
import "./themeEditor.css";

const snapAngle = (angle: number) => [90, 180, 270].find((stop) => Math.abs(angle - stop) <= 10) ?? angle;

function Amount({ label, value, max, change }: { label: string; value: number; max: 100 | 360; change(value: number): void }) {
  const angle = max === 360, unit = angle ? "°" : "%";
  const [empty, setEmpty] = useState(false);
  return <div className="themeAmount">
    <label><Text variant="body-md/medium">{label}</Text>
      <input type="text" inputMode="numeric" value={empty ? "" : `${value}${unit}`} onFocus={(event) => event.target.select()}
        onBlur={() => setEmpty(false)} onChange={(event) => {
          const digits = event.target.value.replace(unit, "").trim();
          if (!digits) return setEmpty(true);
          if (!/^\d+$/.test(digits)) return;
          setEmpty(false);
          change(Math.min(max, Number(digits)));
        }} />
    </label>
    <div className={angle ? "themeAngle" : undefined}>
      {angle && <div className="themeAngleStops" aria-hidden>{[0, 90, 180, 270, 360].map((stop) => <span key={stop} />)}</div>}
      <Slider value={value} max={max} aria-label={label} aria-valuetext={`${value}${unit}`} onChange={(next) => change(angle ? snapAngle(next) : next)} />
    </div>
  </div>;
}

function ColorStops({ colors, selected, select }: { colors: string[]; selected: number; select(index: number): void }) {
  const position = (index: number) => `${index / (colors.length - 1) * 80 + 10}%`;
  return <div className="themeColorStops" style={{ background: `linear-gradient(to right, ${colors.map((hex, i) => `${hex} ${position(i)}`).join(", ")})` }}>
    {colors.map((hex, i) => <button key={i} type="button" className="wc-focus-ring" aria-pressed={i === selected}
      title={hex} aria-label={`${t("K1xGoG")} ${i + 1}: ${hex}`} onClick={() => select(i)} style={{ backgroundColor: hex, left: position(i) }} />)}
  </div>;
}

function Editor({ draft }: { draft: NonNullable<ReturnType<typeof useThemeEditor.getState>["draft"]> }) {
  const nitro = useCurrentUser()?.premium_type === 2, unlocked = useThemesUnlocked();
  const { original, value, saving, fromSettings } = draft;
  const { colors, theme, baseMix, gradientAngle } = value;
  const [selected, select] = useState(0);
  const [revision, resetPicker] = useState(0);
  const [sharing, setSharing] = useState(false);
  useEscapeLayer(() => cancelTheme(), !sharing && !saving);
  useRestoreFocus();
  const clean = theme === original.theme && gradientAngle === original.gradientAngle && baseMix === original.baseMix &&
    colors.length === original.colors.length && colors.every((hex, index) => hex === original.colors[index]);
  function update(patch: Partial<ClientTheme>) { editTheme({ ...value, ...patch }); }
  function replace(patch: Partial<ClientTheme>, index = 0) {
    select(index);
    resetPicker((v) => v + 1);
    update(patch);
  }
  function add() {
    const next = rotateHue(colors.at(-1) ?? colors[0], 15);
    replace({ colors: [...colors, next] }, colors.length);
  }
  function remove() {
    const next = colors.toSpliced(selected, 1);
    replace({ colors: next }, Math.min(selected, next.length - 1));
  }
  return <aside className="customThemePanel" data-app-right-panel aria-label={t("AsmU85")}>
    <div className="customThemeBody scroller-thin" inert={saving}>
      <div className="customThemeHeading">
        <Text variant="body-md/semibold">{t("AsmU85")}</Text><NitroWheelIcon size="sm" />
        <Button size="small" variant="icon-only" icon={XSmallIcon} aria-label={t("ti7FrI")} onClick={() => cancelTheme(false)} />
      </div>
      <section>
        <Text variant="body-sm/semibold" color="text-subtle">{t("o2NfLF")}</Text>
        <div className="themeBaseModes">
          <Button icon={ThemeDarkIcon} aria-pressed={theme === "darker"} variant="icon-only" onClick={() => update({ theme: "darker" })}
            aria-label={t("Dk+OWY")} title={t("Dk+OWY")} />
          <Button icon={ThemeLightIcon} aria-pressed={theme === "light"} variant="icon-only" onClick={() => update({ theme: "light" })}
            aria-label={t("5vlJkY")} title={t("5vlJkY")} />
        </div>
      </section>
      <section>
        <Text variant="body-sm/semibold" color="text-subtle">{t("uSL2Gy")}</Text>
        <div className="themeColorControls">
          {colors.length > 1 && <ColorStops colors={colors} selected={selected} select={select} />}
          <ColorControls key={`${selected}:${revision}`} color={hexToInt(colors[selected])}
            prefix={<><span className="themeHexPreview" style={{ backgroundColor: colors[selected] }} />#</>}
            action={colors.length > 1 && <Button variant="icon-only" size="small" icon={MinusIcon} aria-label={t("N86XcP")} title={t("N86XcP")} onClick={remove} />}
            onChange={(next) => update({ colors: colors.with(selected, rgbHex(next)) })} />
          {colors.length < MAX_THEME_COLORS && <Button icon={PlusMediumIcon} variant="secondary" fullWidth onClick={add}>{t("JUQcdT")}</Button>}
        </div>
      </section>
      <section>
        <Text variant="body-sm/semibold" color="text-subtle">{t("F1t0c8")}</Text>
        {colors.length > 1 && <Amount label={t("dZkwgx")} value={gradientAngle} max={360} change={(angle) => update({ gradientAngle: angle })} />}
        <Amount label={t("xlXkaL")} value={baseMix} max={100} change={(mix) => update({ baseMix: mix })} />
      </section>
      <div className="customThemeActions">
        <Tooltip position="left" text={<><strong>{t("NJ9m8Y")}</strong><br />{t("6pabtR")}</>}>
          <Button variant="secondary" icon={DiceIcon} fullWidth onClick={() => replace(randomColors())}>{t("c9MBEH")}</Button>
        </Tooltip>
        <Button variant="secondary" fullWidth disabled={clean} onClick={() => replace(original)}>{t("yBZMsQ")}</Button>
      </div>
    </div>
    <footer className={unlocked ? "" : "themeUpsell"}>
      {nitro ? <Button variant="icon-only" icon={ShareIcon} aria-label={t("zgFs8C")} title={t("RDE0Sc")} disabled={saving}
        onClick={() => setSharing(true)} /> : !unlocked && <Button icon={NitroWheelIcon} fullWidth onClick={openNitroPurchase}>{t("pj0XBN")}</Button>}
      <Button variant="secondary" disabled={saving} fullWidth onClick={() => cancelTheme()}>{t(!unlocked && fromSettings ? "Olc2K3" : "13/7kX")}</Button>
      {unlocked && <Button fullWidth submitting={saving} disabled={saving} onClick={() => void applyTheme().catch(settingError)}>{t("1Qm822")}</Button>}
    </footer>
    {nitro && sharing && <ShareTheme theme={value} close={() => setSharing(false)} />}
  </aside>;
}

export function ThemeEditor() {
  const { v, draft, gallery } = useThemeEditor();
  return gallery ? <ThemeGallery /> : draft && <Editor key={v} draft={draft} />;
}
