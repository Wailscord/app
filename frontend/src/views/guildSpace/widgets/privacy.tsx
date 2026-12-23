import { useEffect, useState } from "react";
import { create } from "zustand";
import { Button, Modal, Spinner, Text } from "@/components/common";
import type { ConnectedAccount } from "@/discord/connections";
import { t } from "@/i18n";
import { errorText } from "@/platform/native";
import { getCurrentUserId, getStatusSetting, setting, useCurrentUser, useUserSettingsStore } from "@/stores";
import { on } from "@/stores/dispatcher";
import { fetchConsents, setConsent, useDataConsents } from "@/stores/actions/consent";
import { fetchConnections, updateConnection } from "@/stores/actions/connections";
import { updateUserSettings } from "@/stores/actions/misc";
import { restrictedServers, setServerPermission } from "@/stores/actions/privacy";
import { useProviderConnection } from "@/views/connections/useProviderConnection";
import { ToggleSetting } from "@/views/settings/ui";
import { useFamilyCenter, familyIsManaged } from "@/stores/familyCenter";
import { openAlert } from "@/views/menus/alert";

type PrivacyStatus = "idle" | "loading" | "ready" | "error";
interface PrivacyState { account: string | null; status: PrivacyStatus; connectionStatus: PrivacyStatus; accounts: ConnectedAccount[]; error: string; connectionError: string }
const initial: PrivacyState = { account: null, status: "idle", connectionStatus: "idle", accounts: [], error: "", connectionError: "" };
const useWidgetPrivacy = create<PrivacyState>(() => initial);
let generation = 0, connectionRevision = 0;
on(["READY", "LOGOUT", "AUTH_SESSION_CHANGE"], () => { generation++; useWidgetPrivacy.setState(initial, true); });
on(["USER_CONNECTIONS_UPDATE"], () => {
  connectionRevision++;
  useWidgetPrivacy.setState({ connectionStatus: "idle", connectionError: "", accounts: [] });
});

export async function loadWidgetPrivacy(includeSpotify = false): Promise<void> {
  const account = getCurrentUserId();
  if (!account) return;
  const request = generation;
  const current = () => request === generation && account === getCurrentUserId();
  const jobs: Promise<void>[] = [];
  const state = useWidgetPrivacy.getState();
  if (state.status !== "loading" && state.status !== "ready") {
    useWidgetPrivacy.setState({ account, status: "loading", error: "" });
    jobs.push(fetchConsents().then(() => {
      if (current()) useWidgetPrivacy.setState({ status: "ready" });
    }, (error) => { if (current()) useWidgetPrivacy.setState({ status: "error", error: errorText(error) }); }));
  }
  if (includeSpotify && state.connectionStatus !== "loading") {
    const revision = connectionRevision;
    useWidgetPrivacy.setState({ account, connectionStatus: "loading", connectionError: "" });
    jobs.push(fetchConnections().then((accounts) => {
      if (current() && revision === connectionRevision) useWidgetPrivacy.setState({
        connectionStatus: "ready", accounts: accounts.filter((item) => item.type === "spotify" && item.verified && !item.revoked),
      });
    }, (error) => {
      if (current() && revision === connectionRevision) useWidgetPrivacy.setState({ connectionStatus: "error", connectionError: errorText(error) });
    }));
  }
  await Promise.all(jobs);
}

export function useContribution(guildId: string, enabled = true, music = false) {
  const privacy = useWidgetPrivacy();
  const me = useCurrentUser();
  useUserSettingsStore((state) => state.v);
  useEffect(() => {
    const state = useWidgetPrivacy.getState();
    if (enabled && me && (state.status === "idle" || music && state.connectionStatus === "idle")) void loadWidgetPrivacy(music);
  }, [me?.id, enabled, music, privacy.status, privacy.connectionStatus]);
  const global = setting("status", "showCurrentGame") !== false;
  const guild = !restrictedServers("activity").includes(guildId);
  const spotify = privacy.accounts;
  const personalization = useDataConsents((state) => state.values?.personalization === true);
  const consentReady = privacy.status === "ready" && privacy.account === me?.id;
  const status = privacy.status === "ready" && music ? privacy.connectionStatus : privacy.status;
  const fetched = consentReady && (!music || privacy.connectionStatus === "ready");
  return { ...privacy, personalization, status, fetched, global, guild, spotify, statusSetting: getStatusSetting(), games: consentReady && global && guild && personalization, music: consentReady && privacy.connectionStatus === "ready" && spotify.some((account) => account.settings.show_activity) && guild && personalization };
}

export function PrivacyError({ music = false }: { music?: boolean }) {
  const privacy = useWidgetPrivacy();
  const error = privacy.status === "error" ? privacy.error : music && privacy.connectionStatus === "error" ? privacy.connectionError : "";
  if (!error) return null;
  return <div className="hubWidgetState"><Text role="alert" color="text-feedback-critical">{error}</Text><Button variant="secondary" size="small" onClick={() => void loadWidgetPrivacy(music)}>{t("w3ND8L")}</Button></div>;
}

export function ContributionDialog({ guildId, music, games, onClose }: { guildId: string; music: boolean; games?: boolean; onClose: () => void }) {
  const privacy = useContribution(guildId, true, music);
  const managed = useFamilyCenter(familyIsManaged);
  const savingConsent = useDataConsents((state) => state.saving);
  const [pending, setPending] = useState(false);
  const account = useCurrentUser();
  const connection = useProviderConnection();
  async function save(change: () => Promise<unknown>) {
    if (pending) return;
    setPending(true);
    try { await change(); }
    catch { openAlert({ title: t("j2d6Km"), body: t("HmFYc5"), confirmText: t("BddRzS") }); }
    finally { setPending(false); }
  }
  async function spotifyActivity(enabled: boolean) {
    const updated = await Promise.all(privacy.spotify.filter((item) => item.settings.show_activity !== enabled).map((item) => updateConnection(item, "show_activity", enabled)));
    if (privacy.spotify === useWidgetPrivacy.getState().accounts) useWidgetPrivacy.setState({
      accounts: privacy.spotify.map((item) => updated.find((next) => next.id === item.id) ?? item),
    });
  }
  return <Modal title={t("3LJ1u9")} subtitle={t(music ? "BeCUHZ" : games ? "e7pD5m" : "PJn0ih", { widgetName: t("ZdPp2q") })} onClose={onClose} dismissable={!pending}>
    <div className="hubWidgetForm">
      {!privacy.fetched ? <><PrivacyError music={music} />{privacy.status !== "error" && <Spinner />}</> : <>
        {music && <>
          <Text>{t("B39UTK")}</Text>
          <Text variant="body-sm/normal" color="text-subtle">{t("bZ0yGQ")}</Text>
          {privacy.spotify.length ? <Text>{t("LV+CXH")}</Text> : <>
            <Button variant="secondary" disabled={pending || !account || !!connection.pending} submitting={!!connection.pending}
              onClick={() => void connection.connect("spotify")}>{t("V5eNx6")}</Button>
            {connection.error && <Text role="alert" color="text-feedback-critical">{connection.error}</Text>}
          </>}
          <Button variant="secondary" size="small" disabled={pending} onClick={() => void loadWidgetPrivacy(true)}>{t("w3ND8L")}</Button>
          <ToggleSetting title={t("6u6J0q", { platform: "Spotify" })} value={privacy.spotify.some((item) => item.settings.show_activity)} disabled={pending || !privacy.spotify.length} onChange={(enabled) => void save(() => spotifyActivity(enabled))} />
        </>}
        {!music && <ToggleSetting title={t("2uUp8B")} value={privacy.global} disabled={pending} onChange={(enabled) => void save(() => updateUserSettings({ status: { showCurrentGame: enabled } }))} />}
        <ToggleSetting title={t(music ? "FoqwvH" : "eZhXQa")} value={privacy.guild} disabled={pending || !music && !privacy.global} onChange={(enabled) => void save(() => setServerPermission(guildId, "activity", enabled))} />
        <ToggleSetting title={t("MNKzyg")} value={privacy.personalization} disabled={pending || managed || savingConsent} onChange={(enabled) => void save(() => setConsent("personalization", enabled))} />
      </>}
    </div>
  </Modal>;
}

export function ContributionPrompt({ guildId, music, games, empty = false }: { guildId: string; music: boolean; games?: boolean; empty?: boolean }) {
  const privacy = useContribution(guildId, true, music);
  const [open, setOpen] = useState(false);
  if (!privacy.fetched) return <PrivacyError music={music} />;
  if (music ? privacy.music : privacy.games) return null;
  return <div className="hubContribution">
    <div><Text variant="body-sm/semibold">{t("WhdCGP")}</Text><Text variant="body-xs/normal" color="text-subtle">{t(music ? privacy.spotify.length ? "49Jv0I" : "y1neEe" : privacy.global && privacy.guild ? "uQOR1j" : "wyK5KO", { widgetName: t("ZdPp2q") })}</Text></div>
    <Button size="small" variant="secondary" onClick={() => setOpen(true)}>{t(empty ? "A4ZMJL" : music ? privacy.spotify.length ? "KY0ilj" : "jB1fWC" : privacy.personalization && !(privacy.global && privacy.guild) ? "fMbgeZ" : "3/IlR0")}</Button>
    {open && <ContributionDialog guildId={guildId} music={music} games={games} onClose={() => setOpen(false)} />}
  </div>;
}
