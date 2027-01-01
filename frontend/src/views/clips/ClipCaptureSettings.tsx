import { isAndroid } from "@/platform/phone";
import { useState } from "react";
import { Button, Field, Modal, Select, Text, Tooltip, useFieldIds } from "@/components/common";
import { InlineNotice } from "@/components/common/InlineNotice";
import { t } from "@/i18n";
import { RetryIcon } from "@/icons";
import { clipKeybind, saveKeybinds, useKeybinds } from "@/keybinds";
import { refreshed } from "@/stores/copyRefresh";
import { openModal } from "@/views/menus/shared";
import { Recorder } from "@/views/settings/Keybinds";
import { Category, SelectSetting, SettingRow, SliderSetting, ToggleSetting } from "@/views/settings/ui";
import { ClipFolder } from "./ClipFolder";
import { autoDeleteDays, clipFrameRates, clipLengths, clipResolutions, updateClipSettings, useAutoClips, useClipSettings, type AutoDeleteScope, type ClipSettings } from "./clipSettings";
import { clipsToDelete, deleteExpiredClips, type ClipSession } from "./library";

export function ClipKeybind() {
  const auto = useAutoClips();
  const bindings = useKeybinds();
  const shortcut = clipKeybind(bindings);
  const ids = useFieldIds();
  const title = t(auto ? "8Cx5u+" : "pf54EU");
  const index = bindings.findIndex((binding) => binding.action === "saveClip" && binding.enabled);
  function record(next: string) {
    const binding = { action: "saveClip" as const, shortcut: next, enabled: true };
    saveKeybinds(index < 0 ? [...bindings, binding] : bindings.with(index, binding));
  }
  return <SettingRow title={title}>
    <Field ids={ids} label={title} description={t(auto ? "sved3b" : "QyB/jK")} layout="horizontal">
      <div className="clipKeybind">
        <Recorder binding={index < 0 ? shortcut ? { action: "saveClip", shortcut, enabled: true } : undefined : bindings[index]} onRecord={record} />
        <Tooltip text={t("Kyk1Tp")}><Button variant="icon-only" icon={RetryIcon} aria-label={t("Kyk1Tp")} disabled={auto && shortcut === "alt+C"}
          onClick={() => saveKeybinds(bindings.filter((binding) => binding.action !== "saveClip"))} /></Tooltip>
      </div>
    </Field>
  </SettingRow>;
}

export function clipLengthLabel(ms: number) {
  return ms < 60_000 ? t("bTFv/3", { count: ms / 1000 }) : t("ICo9Nk", { count: ms / 60_000 });
}

export function ClipQuality() {
  const auto = useAutoClips();
  const { clipsQuality, clipsLength, remindersEnabled } = useClipSettings();
  const quality = (change: Partial<ClipSettings["clipsQuality"]>) => updateClipSettings({ clipsQuality: { ...clipsQuality, ...change } });
  return <Category id="clip-quality" title={t(auto ? "E6QvLy" : "TGwzMe")}>
    <SelectSetting title={t(auto ? "CnXTMY" : refreshed("OgfUio", "yVmfAm"))} subtitle={auto ? undefined : t("H7j4tY")} value={String(clipsLength)}
      options={clipLengths.map((ms) => ({ value: String(ms), label: clipLengthLabel(ms) }))} onChange={(ms) => updateClipSettings({ clipsLength: Number(ms) })} />
    <SelectSetting title={t(auto ? "juVL76" : refreshed("2wScL1", "pYFRh1"))} subtitle={t(auto ? "n6Ts7o" : "Rf9+fy")} value={String(clipsQuality.frameRate)}
      options={clipFrameRates.map((fps) => ({ value: String(fps), label: t("eztvbI", { fps }) }))} onChange={(fps) => quality({ frameRate: Number(fps) })} />
    <SelectSetting title={t(auto ? "82AJHx" : refreshed("aFudZJ", "iemlDW"))} subtitle={t(auto ? "0Y9r0P" : "nIrkW5")} value={String(clipsQuality.resolution)}
      options={clipResolutions.map((resolution) => ({ value: String(resolution), label: resolution ? t("TEOC0I", { resolution }) : t("XjXqzh") }))}
      onChange={(resolution) => quality({ resolution: Number(resolution) })} />
    <SliderSetting title={t(auto ? "i2xEfm" : "8bZyov")} subtitle={t(auto ? "sY70pa" : "h8DSx/")} value={clipsQuality.bitratePercent}
      markers={[10, 25, 50, 75, 100]} format={(value) => `${value}%`} onChange={(bitratePercent) => quality({ bitratePercent })} />
    <InlineNotice>{t(auto ? "1C6Gea" : "Z+MfqT")}</InlineNotice>
    <ToggleSetting title={t(auto ? "nvHjmr" : "3zwNf6")} subtitle={t(auto ? "HzqWWF" : "m4Cjj9")} value={remindersEnabled}
      onChange={(enabled) => updateClipSettings({ remindersEnabled: enabled })} />
  </Category>;
}

const scopeOptions = (): { value: AutoDeleteScope; label: string }[] =>
  [{ value: "all", label: t("lscwjQ") }, { value: "auto", label: t("xrOIkz") }, { value: "manual", label: t("D7HSLJ") }];
const dayOptions = () => autoDeleteDays.map((days) => ({ value: String(days), label: t("9ol8D6", { days }) }));

type AutoDelete = Pick<ClipSettings, "autoDeleteEnabled" | "autoDeleteScope" | "autoDeleteAfterDays">;

function apply(change: AutoDelete) {
  updateClipSettings(change);
  void deleteExpiredClips();
}

export function changeAutoDelete(change: Partial<AutoDelete>) {
  const { autoDeleteEnabled, autoDeleteScope, autoDeleteAfterDays } = useClipSettings.getState();
  const next = { autoDeleteEnabled, autoDeleteScope, autoDeleteAfterDays, ...change };
  if (next.autoDeleteEnabled && clipsToDelete(next).length) openModal((close) => <AutoDeleteModal initial={next} close={close} />);
  else apply(next);
}

function AutoDeleteModal({ initial, close }: { initial: AutoDelete; close(): void }) {
  const [scope, setScope] = useState(initial.autoDeleteScope);
  const [days, setDays] = useState(initial.autoDeleteAfterDays);
  const scopeIds = useFieldIds(), dayIds = useFieldIds();
  const count = clipsToDelete({ autoDeleteScope: scope, autoDeleteAfterDays: days }).length;
  return <Modal title={t("6AJPpT")} onClose={close} footer={<>
    <Button variant="secondary" onClick={close}>{t("ETE/oC")}</Button>
    <Button variant={count ? "danger" : "brand"} onClick={() => {
      apply({ autoDeleteEnabled: true, autoDeleteScope: scope, autoDeleteAfterDays: days });
      close();
    }}>{t(count ? "oyYWHE" : "R3BPH+")}</Button>
  </>}>
    <div className="clipAutoDelete">
      <Text variant="body-sm/normal" color="text-subtle">{t("wU98w0")}</Text>
      {count > 0 && <InlineNotice type="warning">{t("7rpTvT", { count })}</InlineNotice>}
      <Field ids={scopeIds} label={t("7mnM5X")}><Select fullWidth aria-labelledby={scopeIds.labelId} options={scopeOptions()} value={scope} onChange={setScope} /></Field>
      <Field ids={dayIds} label={t("wwwOi1")}><Select fullWidth aria-labelledby={dayIds.labelId} options={dayOptions()} value={String(days)} onChange={(value) => setDays(Number(value))} /></Field>
    </div>
  </Modal>;
}

export function ClipStorage({ owner }: { owner?: ClipSession }) {
  const { autoDeleteEnabled, autoDeleteScope, autoDeleteAfterDays } = useClipSettings();
  return <Category id="clip-storage" title={t("0Q+pdZ")}>
    {owner && !isAndroid && <ClipFolder key={owner.session} owner={owner} />}
    <ToggleSetting title={t("6AJPpT")} subtitle={t("wU98w0")} value={autoDeleteEnabled} onChange={(enabled) => changeAutoDelete({ autoDeleteEnabled: enabled })} />
    {autoDeleteEnabled && <>
      <SelectSetting title={t("7mnM5X")} options={scopeOptions()} value={autoDeleteScope} onChange={(scope) => changeAutoDelete({ autoDeleteScope: scope })} />
      <SelectSetting title={t("wwwOi1")} options={dayOptions()} value={String(autoDeleteAfterDays)} onChange={(days) => changeAutoDelete({ autoDeleteAfterDays: Number(days) })} />
    </>}
  </Category>;
}
