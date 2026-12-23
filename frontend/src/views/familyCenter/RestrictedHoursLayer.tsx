import { useEffect, useRef, useState, type ReactNode } from "react";
import { Text, useFocusLock } from "@/components/common";
import { getLayerContainer } from "@/components/common/layer/Layer";
import { RiveArtwork } from "@/components/common/RiveArtwork";
import { useReducedMotion } from "@/components/common/useReducedMotion";
import { isInRestrictedHours, restrictedEndTime } from "@/discord/restrictedSchedule";
import { t, tx, useLocale } from "@/i18n";
import { AppService, errorText } from "@/platform/native";
import { getNotificationSettings, useNotificationSettingsStore } from "@/stores/notifications";
import { startRestrictedHours, useRestrictedHours } from "@/stores/restrictedHours";
import { useCurrentUser } from "@/stores/user";
import { assetURL } from "@/utils/cdn";
import "./restrictedHours.css";

function Downtime({ username, userId, endAt }: { username: string; userId: string; endAt: number | null }) {
  const locale = useLocale();
  const reducedMotion = useReducedMotion();
  const ref = useRef<HTMLDivElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useFocusLock(ref);
  useEffect(() => {
    const layers = getLayerContainer();
    const inert = layers.inert;
    layers.inert = true;
    return () => { layers.inert = inert; };
  }, []);
  const logout = async () => {
    if (busy) return;
    setBusy(true);
    setError("");
    try { await AppService.logout(userId); }
    catch (error) { setError(errorText(error)); setBusy(false); }
  };
  const title = endAt == null ? t("abikhN") : t("VfqJvY", { endTime: new Intl.DateTimeFormat(locale, { weekday: "long", hour: "numeric", minute: "2-digit" }).format(endAt) });
  return <div ref={ref} className="background_pGS-85 restrictedHoursLayer" role="alertdialog" aria-modal="true" aria-label={title} tabIndex={-1} data-reduced-motion={reducedMotion}>
    <div className="backgroundFill_pGS-85" aria-hidden="true" />
    <div className="assetLayers_pGS-85" aria-hidden="true"><div className="sunbeamGradient_pGS-85" style={{ backgroundImage: `url("${assetURL("52432522457760d7.webp")}")` }} /></div>
    <div className="container_pGS-85 fadeInContent_pGS-85">
      <RiveArtwork src="https://cdn.discordapp.com/assets/content/0e8095ebdbf89e1289f83a859a892a5790e8a76949d9bf9bb02e4dfc16190d10.riv" artboard="Teen Screen Time Illo" stateMachine="State Machine 1" className="riveIllustration_pGS-85" reducedMotion={reducedMotion} decorative />
      <Text tag="p" variant="body-lg/medium" color="text-overlay-light" className="description_pGS-85">{title}</Text>
    </div>
    <div className="footer_pGS-85 fadeInContent_pGS-85">
      <Text tag="p" variant="body-sm/medium" color="text-subtle" className="restrictedHoursLogin">{tx("iqeKDz", { username, loginHook: (label, key) => <button key={key} type="button" disabled={busy} onClick={() => void logout()}>{label}</button> })}</Text>
      {error && <Text tag="p" color="text-feedback-critical" role="alert">{error}</Text>}
    </div>
  </div>;
}

export function RestrictedHoursLayer({ children }: { children: ReactNode }) {
  const user = useCurrentUser();
  useRestrictedHours((state) => state.v);
  useEffect(() => startRestrictedHours({ get: () => getNotificationSettings().screenDowntimeReminder, subscribe: useNotificationSettingsStore.subscribe }), []);
  const now = new Date();
  const active = isInRestrictedHours(user?.restricted_schedule, now);
  return <><div className="restrictedHoursContent" inert={active} aria-hidden={active || undefined}>{children}</div>
    {active && user && <Downtime key={user.id} userId={user.id} username={user.username} endAt={restrictedEndTime(user.restricted_schedule, now)} />}</>;
}
