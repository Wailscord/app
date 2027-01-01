import { useEffect, useState } from "react";
import { Button, Checkbox, Modal, Spinner, Text, TextInput } from "@/components/common";
import { t } from "@/i18n";
import { useCurrentUser, useGuild } from "@/stores";
import { api } from "@/stores/actions/messages";
import { guildSpaceEntry, type GuildSpacePowerup } from "@/stores/guildSpace";
import { billingError } from "@/views/billing/data";
import { boostAdmin, refreshBoostContext } from "./actions";
import { boostActivation } from "./model";

interface GuildTheme { enabled: boolean; preset_id: number | null; custom_user_theme_settings: { colors: string[]; gradient_color_stops: unknown[]; gradient_angle: number; base_mix: number } | null }
const themePresets = [[1, "+k8Q/o", "#69426A", "#111731"], [9, "tXRcxU", "#5359AD", "#121238"], [8, "qn90j5", "#245B92", "#141D40"],
  [10, "XyrxOp", "#533D9E", "#1A1035"], [7, "x3h/OV", "#5E4C85", "#1E1740"], [2, "tTJY6S", "#8A3F7F", "#2C0D25"],
  [3, "S8/OZA", "#9B2C2C", "#2A0C0C"], [4, "nCbxEN", "#6C523D", "#241912"], [5, "TiGQro", "#58694E", "#222A1C"], [6, "6ZeQDd", "#297071", "#18203F"]] as const;

function ThemeConfiguration({ value, change, disabled }: { value: GuildTheme; change: (value: GuildTheme) => void; disabled: boolean }) {
  return <div className="boostConfiguration">
    <Checkbox checked={value.enabled} disabled={disabled} onChange={(enabled) => change({ ...value, enabled })}>{t("aZpFFn")}</Checkbox>
    <fieldset disabled={disabled} className="boostThemePresets"><legend><Text tag="span" variant="body-sm/semibold">{t("jSrqR2")}</Text></legend>{themePresets.map(([id, label, first, second]) =>
      <button type="button" key={id} aria-pressed={value.preset_id === id} style={{ background: `linear-gradient(${first}, ${second})` }}
        onClick={() => change({ enabled: true, preset_id: id, custom_user_theme_settings: null })}>{t(label)}</button>)}</fieldset>
    <TextInput type="color" label={t("zSbMdX")} disabled={disabled} value={value.custom_user_theme_settings?.colors[0] ?? "#5865F2"}
      onChange={(color) => change({ enabled: true, preset_id: null, custom_user_theme_settings: {
        colors: [color], gradient_color_stops: [], gradient_angle: 0, base_mix: 74,
      } })} />
    <Text variant="body-xs/medium" color="text-muted">{t("HkvkHP")}</Text>
  </div>;
}
export function PowerupConfiguration({ guildId, account, powerup, onClose }: { guildId: string; account: string; powerup: GuildSpacePowerup; onClose: () => void }) {
  const currentAccount = useCurrentUser()?.id;
  const guild = useGuild(guildId);
  const [theme, setTheme] = useState<GuildTheme>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => { if (currentAccount !== account || !guild) onClose(); }, [currentAccount, account, guild, onClose]);
  useEffect(() => {
    let active = true;
    const load = async () => {
      boostAdmin(guildId, account);
      const value = await api<{ theme?: GuildTheme | null }>("GET", `/guilds/${guildId}`);
      boostAdmin(guildId, account);
      if (active) setTheme(value.theme ?? { enabled: false, preset_id: 1, custom_user_theme_settings: null });
    };
    void load().catch((error) => { if (active) setError(billingError(error)); });
    return () => { active = false; };
  }, [guildId, account, attempt]);
  const loaded = theme !== undefined;
  const save = async () => {
    if (busy || !theme) return;
    setBusy(true); setError("");
    try {
      await refreshBoostContext(guildId, account);
      const current = boostAdmin(guildId, account);
      if (boostActivation(current, powerup.skuId, guildSpaceEntry(guildId).powerupEntitlements) === "inactive") throw new Error(t("teWe5G"));
      await api("PATCH", `/guilds/${guildId}/theme`, theme);
      boostAdmin(guildId, account);
      await refreshBoostContext(guildId, account);
      onClose();
    } catch (error) { setError(billingError(error)); } finally { setBusy(false); }
  };
  return <Modal title={powerup.title} onClose={() => { if (!busy) onClose(); }} dismissable={!busy} className="boostConfigure" footer={<>
    <Button variant="secondary" disabled={busy} onClick={onClose}>{t("ETE/oC")}</Button><Button submitting={busy} disabled={!loaded} onClick={() => void save()}>{t("XYBEaV")}</Button>
  </>}>
    {!loaded && !error && <Spinner aria-label={t("pfChQr")} />}
    {theme && <ThemeConfiguration value={theme} change={setTheme} disabled={busy} />}
    {error && <div role="alert" className="boostError">{error}{!loaded && <Button variant="secondary" onClick={() => { setError(""); setAttempt(attempt + 1); }}>{t("w3ND8L")}</Button>}</div>}
  </Modal>;
}
