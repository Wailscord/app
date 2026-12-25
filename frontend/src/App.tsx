import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Button, Spinner, Text } from "@/components/common";
import { extensionEnv } from "@/extensions/env";
import { initExtensions, showToast } from "@/extensions/registry";
import { setLocale, t, useLocale } from "@/i18n";
import { AppService, DiscordService, NativeEvents } from "@/platform/native";
import type { BootInfo, BootStage, ConnectionEvent, UpdateStatus } from "@/platform/types";
import { getCustomColors, getEffectiveTheme, getForcedColors, getPreset, rememberAccountTheme, subscribeAppearance, useLocalPrefs } from "@/views/settings/prefs";
import { cancelTheme, useThemeEditor } from "@/views/settings/themeEditor";
import { getCurrentUser, useCurrentUser } from "@/stores/user";
import { presetVariables, themeVariables } from "@/utils/clientTheme";
import { needsReleaseWarning, pendingWarning, recordBoot, recordRelease, useSettingsRuntime } from "@/views/settings/runtime";
import { useSettingsModal } from "@/views/settings/store";
import { recordStreamTools } from "@/views/settings/streamerMode";
import { openTextMenu } from "@/views/menus/textMenu";
import { useUIState } from "@/views/uiState";
import { resumeCallUpdates } from "@/views/audio/calls";
import { watchVoiceAlerts } from "@/views/audio/voiceAlerts";
import { navigate, onRouteChange, startRouter } from "@/router";
import { startNotificationClicks } from "@/router/notificationClicks";
import { startDesktopLinks } from "@/router/desktopLinks";
import { ackSelected, emit, onDispatch, setWindowFocused, startNotifications } from "@/stores";
import { createSnapshotStream } from "@/stores/snapshot";
import { resumeGatewaySession, useLurkingStore } from "@/stores/lurking";
import { startBlockedDomains } from "@/stores/blockedDomains";
import { resendSubscriptions, resetMemberRequests, resetSubscriptions } from "@/stores/actions";
import { matchWindowColor } from "@/platform/windowColor";
import type { ReadyPayload } from "@/stores/normalize";
import { getHourCycle, getLocaleSetting, useUserSetting, type Theme } from "@/stores/userSettings";
import { setHourCycle } from "@/i18n/clock";
import AppShell from "@/screens/AppShell";
import Connecting from "@/screens/Connecting";
import Login from "@/screens/Login";
import UpdateGate from "@/screens/UpdateGate";
import { NewRelease } from "@/screens/UpdateGate/NewRelease";
import { watchExtensionUpdates } from "@/views/settings/extensionUpdates";

const THEME_CLASSES: Record<Theme, string[]> = {
  dark: ["theme-dark", "images-dark"],
  darker: ["theme-dark", "theme-darker", "images-dark"],
  midnight: ["theme-dark", "theme-midnight", "images-dark"],
  light: ["theme-light", "images-light"],
};
const ALL_THEME_CLASSES = ["theme-dark", "theme-darker", "theme-midnight", "theme-light", "images-dark", "images-light"];

let activeVariables: Record<string, string> = {};

function applyAppearance(): void {
  rememberAccountTheme();
  const root = document.documentElement;
  const { draft, preview } = useThemeEditor.getState();
  const contrast = getForcedColors();
  const forced = contrast === "enabled";
  const colors = forced ? undefined : draft?.value ?? (preview ? undefined : getCustomColors());
  const preset = forced || colors ? undefined : preview ?? getPreset();
  const theme = draft?.value.theme ?? preview?.theme ?? getEffectiveTheme();
  root.classList.remove(...ALL_THEME_CLASSES);
  root.classList.add(...THEME_CLASSES[theme]);
  root.classList.toggle("enable-forced-colors", forced);
  root.classList.toggle("disable-forced-colors", contrast === "disabled");
  root.classList.toggle("high-contrast-mode", useLocalPrefs.getState().highContrastMode);
  root.classList.toggle("custom-theme-background", !!(colors || preset));
  root.classList.toggle("custom-client-theme", !!colors);
  const vars = colors ? themeVariables(colors, theme === "light") : preset ? presetVariables(preset) : {};
  for (const key in activeVariables) if (!(key in vars)) root.style.removeProperty(key);
  for (const key in vars) if (vars[key] !== activeVariables[key]) root.style.setProperty(key, vars[key]);
  activeVariables = vars;
  matchWindowColor(theme === "light");
}

function watchThemeDraft(): () => void {
  let timer: number | undefined;
  const off = useThemeEditor.subscribe((next, prev) => {
    if (next.draft?.value === prev.draft?.value && next.preview === prev.preview) return;
    clearTimeout(timer);
    if (next.draft && prev.draft && next.draft.value.theme === prev.draft.value.theme) timer = window.setTimeout(applyAppearance, 100);
    else applyAppearance();
  });
  return () => {
    clearTimeout(timer);
    off();
  };
}

function useAppearance(): void {
  const preferred = useUserSetting(getLocaleSetting);
  const premium = useCurrentUser()?.premium_type === 2;
  const locale = useLocale();
  const [, setClock] = useState(getHourCycle);
  useLayoutEffect(() => { void setLocale(preferred); }, [preferred]);
  useLayoutEffect(() => { document.documentElement.lang = locale; }, [locale]);
  useLayoutEffect(() => {
    function apply() {
      applyAppearance();
      const cycle = getHourCycle();
      setHourCycle(cycle);
      setClock(cycle);
    }
    apply();
    const off = subscribeAppearance(apply);
    const offDraft = watchThemeDraft();
    const offSettings = useSettingsModal.subscribe(({ open }) => { if (open) cancelTheme(false); });
    return () => { off(); offDraft(); offSettings(); };
  }, [premium]);
}

function useWindowFocus(): void {
  useEffect(() => NativeEvents.onIdle((status) => emit("DESKTOP_IDLE", status)), []);
  useEffect(() => {
    const report = () => {
      const focused = document.hasFocus();
      document.documentElement.classList.toggle("app-focused", focused);
      setWindowFocused(focused);
      AppService.setFocused(focused).catch((err: unknown) => console.error("[app] setFocused failed", err));
    };
    const reportViewport = () => {
      AppService.setViewport(window.innerWidth, window.innerHeight).catch((err: unknown) =>
        console.error("[app] setViewport failed", err),
      );
    };
    const controller = new AbortController();
    window.addEventListener("focus", report, { signal: controller.signal });
    window.addEventListener("blur", report, { signal: controller.signal });
    document.addEventListener("visibilitychange", ackSelected, { signal: controller.signal });
    window.addEventListener("resize", reportViewport, { signal: controller.signal });
    report();
    reportViewport();
    return () => controller.abort();
  }, []);
}

function trackActivity() {
  const controller = new AbortController();
  let timer: number | undefined;
  const report = () => {
    window.clearTimeout(timer);
    AppService.recordActivity().catch((err: unknown) => console.error("[app] recordActivity failed", err));
  };
  const schedule = () => {
    window.clearTimeout(timer);
    timer = window.setTimeout(report, 500);
  };
  for (const type of ["mouseup", "wheel", "keypress"]) {
    window.addEventListener(type, schedule, { signal: controller.signal, passive: true });
  }
  const offRoute = onRouteChange((route) => {
    if (route.name === "channel") report();
  });
  return () => {
    offRoute();
    controller.abort();
    window.clearTimeout(timer);
  };
}

function openGatewayConnection(state: ConnectionEvent["state"], isActive: () => boolean, onError: (message: string) => void): void {
  if (state !== "ready" && state !== "resumed") return;
  emit("CONNECTION_OPEN", null);
  if (state === "resumed") {
    const generation = useLurkingStore.getState().generation;
    void resumeGatewaySession(DiscordService.sessionId).catch((err: unknown) => {
      if (isActive() && useLurkingStore.getState().generation === generation) {
        onError(err instanceof Error ? err.message : String(err));
      }
    });
  }
  resendSubscriptions();
}

function connect(): () => void {
  const offExtensions = initExtensions(extensionEnv);
  const offExtensionUpdates = watchExtensionUpdates();
  const offRouter = startRouter();
  const offActivity = trackActivity();
  const offCalls = onDispatch(({ t }) => {
    if (t === "READY" || t === "RESUMED") resumeCallUpdates();
  });
  const offNotifications = startNotifications();
  const offVoiceAlerts = watchVoiceAlerts();
  const offNavigate = startNotificationClicks();
  const offLinks = startDesktopLinks();
  return () => {
    offLinks();
    offVoiceAlerts();
    offNotifications();
    offActivity();
    offNavigate();
    offCalls();
    offExtensionUpdates();
    offExtensions();
    offRouter();
    resetSubscriptions();
    resetMemberRequests();
    useSettingsModal.setState(useSettingsModal.getInitialState());
    useUIState.setState({ sidePanels: {}, replies: {}, editing: {} });
  };
}

function loadSnapshot(
  stream: ReturnType<typeof createSnapshotStream>,
  onConnected: (stop: () => void) => void,
  onError: (message: string) => void,
) {
  const pending = stream.begin();
  let applied = false;
  AppService.snapshot<ReadyPayload>().then((snapshot) => {
    if (pendingWarning() || !pending.apply(snapshot)) return;
    applied = true;
    onConnected(connect());
  }).catch((err: unknown) => {
    if ((applied || pending.cancel()) && !pendingWarning()) onError(err instanceof Error ? err.message : String(err));
  });
  return () => { pending.cancel(); };
}

type Stage = BootStage | "syncing";

function Startup({ error, retry }: { error: string | null; retry: () => void }) {
  return <div className="connectingContainer">
    <div className="connectingContent" role={error == null ? "status" : "alert"}>
      {error == null ? <Spinner aria-label="Checking for Discord updates" /> : <>
        <Text variant="body-md/medium" className="connectingTip">{error}</Text>
        <Button className="connectingRetry" onClick={retry}>Try again</Button>
      </>}
    </div>
  </div>;
}

function useReleaseGate(setStage: React.Dispatch<React.SetStateAction<Stage | null>>) {
  useEffect(() => NativeEvents.onUpdate((status) => {
    recordRelease(status);
    if (pendingWarning()) {
      setStage((s) => s == null || s === "connected" ? s : "update-gate");
    }
  }), [setStage]);
  return useSettingsRuntime((s) => s.update);
}

const switchedKey = "wailscord.switchedAccount";
function confirmSwitch() {
  const user = getCurrentUser();
  if (!user || !sessionStorage.getItem(switchedKey)) return;
  sessionStorage.removeItem(switchedKey);
  showToast(t("wx7O3L", { username: user.username }), { kind: "success" });
}

function leaveAccount(switching: boolean): Stage {
  emit("LOGOUT", switching ? { isSwitchingAccount: true } : null);
  useSettingsRuntime.setState(({ boot }) => ({ boot: boot && { ...boot, account: null, stage: "login" } }));
  if (switching) {
    sessionStorage.setItem(switchedKey, "1");
    history.replaceState(null, "", `/${location.search}`);
    window.location.reload();
    return "connecting";
  }
  navigate("/channels/@me", { replace: true });
  return pendingWarning() ? "update-gate" : "login";
}

function useTextMenu() {
  useEffect(() => {
    document.addEventListener("contextmenu", openTextMenu);
    return () => document.removeEventListener("contextmenu", openTextMenu);
  }, []);
}

const skippedKey = "wailscord.skippedRelease";

function StageScreen({ stage, update, onContinue }: {
  stage: Stage; update: UpdateStatus | null | undefined; onContinue(info: BootInfo): void;
}) {
  const release = useSettingsRuntime((s) => s.boot?.release);
  const [skipped, setSkipped] = useState(() => sessionStorage.getItem(skippedKey));
  if (release && release.version !== skipped) return <NewRelease release={release} onContinue={() => {
    sessionStorage.setItem(skippedKey, release.version);
    setSkipped(release.version);
  }} />;
  switch (stage) {
    case "update-gate":
      return update == null ? <Connecting /> : <UpdateGate key={update.releaseSince} status={update} onContinue={onContinue} />;
    case "login":
      return <Login />;
    case "connected":
      return <AppShell />;
    default:
      return <Connecting />;
  }
}

export default function App() {
  const [stage, setStage] = useState<Stage | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const update = useReleaseGate(setStage);
  const boot = useRef<Promise<BootInfo> | null>(null);
  const [stream] = useState(createSnapshotStream);
  const [connection, setConnection] = useState<ConnectionEvent>();
  const teardown = useRef<(() => void) | null>(null);
  useAppearance();
  useWindowFocus();
  useEffect(startBlockedDomains, []);
  useTextMenu();
  useEffect(() => NativeEvents.onStreamTools(recordStreamTools), []);

  function enter(info: BootInfo) {
    const next = recordBoot(info);
    setError(null);
    setStage(next === "connected" ? "syncing" : next);
  }

  useEffect(() => {
    let active = true;
    const offDispatch = NativeEvents.onDispatch(stream.receive);
    const offConnection = NativeEvents.onConnection((e) => {
      setConnection(e);
      if (e.state !== "ready" && e.state !== "resumed") stream.reset();
      if (e.state === "disconnected" || e.state === "reconnecting") emit("CONNECTION_CLOSED", null);
      if (e.state === "logged-out") {
        active = false;
        teardown.current?.();
        teardown.current = null;
        setError(e.fatal && !pendingWarning() ? e.error ?? null : null);
        setStage(leaveAccount(e.switching === true));
      } else {
        setStage((s) => (s === "login" ? "connecting" : s));
      }
      if (e.state === "ready") resetMemberRequests();
      openGatewayConnection(e.state, () => active, setError);
    });
    boot.current ??= AppService.boot();
    boot.current.then((info) => {
      if (active) enter(info);
    }).catch((err: unknown) => {
      if (active) setError(err instanceof Error ? err.message : String(err));
    });
    return () => {
      active = false;
      offDispatch();
      offConnection();
      stream.reset();
      teardown.current?.();
      teardown.current = null;
    };
  }, [attempt, stream]);

  useEffect(() => {
    if (stage !== "update-gate" || !update || needsReleaseWarning(update) || document.hasFocus()) return;
    let active = true;
    AppService.boot().then((info) => { if (active) enter(info); }, (err: unknown) => console.error("[app] sign-in after the release check failed", err));
    return () => { active = false; };
  }, [stage, update]);

  useEffect(() => {
    if ((stage !== "syncing" && stage !== "connecting") || teardown.current) return;
    if (connection ? connection.state !== "ready" && connection.state !== "resumed" : stage !== "syncing") return;
    return loadSnapshot(stream, (stop) => {
      teardown.current = stop;
      setStage("connected");
      confirmSwitch();
    }, setError);
  }, [stage, connection, stream]);

  if (error != null || stage == null) return <Startup error={error} retry={() => {
    setStage(null);
    setConnection(undefined);
    setError(null);
    boot.current = null;
    setAttempt((n) => n + 1);
  }} />;

  return <StageScreen stage={stage} update={update} onContinue={enter} />;
}
