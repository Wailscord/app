import type { HostStatus, Preferences } from "../native";
import type { AttachmentFile, BootInfo, BootStage, ChannelUpload, ClipSubmission, GameEdit, GameInviteRequest, GameJoinRequest, GameJoinTarget, LoginResult, PasswordReset, SendMessageInput, SpotifyInviteRequest, SuspendedRequest, UpdateStatus, WatchInviteRequest } from "../types";
import { askToJoinGame, gameJoinDestination, joinGame, postMessage, prepareClipMessage, sendGameInvite, sendMessage, sendSpotifyInvite, sendWatchInvite, uploadAttachments } from "./discord";
import { saveScheduled } from "./rest/scheduledMessages";
import { memberActivity, setMemberActivityHidden, validActivityReply } from "./memberActivity";
import { checkpointCall } from "./checkpoint";
import { suspendedAccount } from "./rest/accountStanding";
import { forgotPassword, loginStatus, registrationCall, resetPassword, verifyPhone } from "./registration";
import { editGames, gameCandidates, recognizedGames } from "./games";
import { gameApplicationCall, mockGameApplications } from "./gameApplications";
import { editorClipboard, spellingSuggestions } from "./editor";
import { commandSpotifyPlayer, spotifyPlayer, stopSpotifyPlayer } from "./spotify";
import { emit, later } from "./emitter";
import { loungeVoiceLaunch, voiceMode } from "./fixtures/guilds";
import { accounts, ME, U } from "./fixtures/users";
import { mockStartupFacts, mockStatusIncident, noticeRelease, noticeSnapshot } from "./notices";
import { buildSnapshot } from "./snapshot";
import { SESSION_ID } from "./session";
import { mockState } from "./state";
import { hash } from "./util";
import { clearAccountCredentialsFixtureProofs, completeAccountCredentialsRemoval } from "./rest/accountCredentials";
import { clearAccountSecurityFixtureProofs } from "./rest/accountSecurity";
import { mockConsents } from "./rest/consent";
import { finishMockRPCAuthorization, mockRPCAuthorizations } from "./rest/oauth";
import { clearDeviceMFAFixture } from "./rest/devices";

function uploadSelection(channelId: string, batch: ChannelUpload & { files: AttachmentFile[] }) {
  const channel = mockState().channels.get(channelId);
  const ids = channel?.recipient_ids ?? channel?.recipients?.map(u => u.id);
  const audience = batch.audience;
  if (!activeAccount(batch.account_id) || batch.session_id !== SESSION_ID || !channel || audience.type !== channel.type ||
    audience.guildId !== channel.guild_id || ids?.length !== audience.recipientIds?.length || ids?.some((id, i) => id !== audience.recipientIds?.[i])) {
    throw new Error("This selection expired.");
  }
  const refused = batch.files.map(({ name }) => /^upload-(\d{5})\b/.exec(name)?.[1]).find(Boolean);
  return refused ? { code: Number(refused) } : { attachments: uploadAttachments(channelId, batch.files) };
}

function sendSelection(method: "SendClips" | "SendCheckpoint", args: unknown[]) {
  const input = args[1] as SendMessageInput | ClipSubmission;
  if (!activeAccount(input.account_id) || input.session_id !== SESSION_ID) throw new Error("This selection expired.");
  const channelId = String(args[0]);
  if (method === "SendClips" && "clip_draft" in input) {
    const fields = prepareClipMessage(channelId, input);
    const { scheduled_timestamp } = input.clip_draft;
    if (scheduled_timestamp) return saveScheduled({ channel_id: channelId, scheduled_timestamp, ...fields }, mockState());
    return postMessage(channelId, { ...fields, nonce: input.nonce });
  }
  const selection = method === "SendClips" ? input.clip_audience && !!input.local_clips?.length !== !!input.content.trim() : input.checkpoint_audience;
  if (!selection) throw new Error("This selection expired.");
  return sendMessage(channelId, input);
}

const BUILD = {
  hostVersion: "0.0.429",
  releaseChannel: "stable",
  electronVersion: "44.13.2",
  chromeVersion: "152.0.7977.169",
  clientBuildNumber: 700444,
  webVersionHash: "05e526a7e232fc1142da04541299ecd12fd4d2b3",
  nativeBuildNumber: 101988,
  osVersion: "27.2.1",
  osRelease: "27.2.0",
  arch: "arm64",
  appArch: "arm64",
  extensionsDir: "/Users/wren/Library/Application Support/wailscord/extensions",
};

const STAGES: BootStage[] = ["update-gate", "login", "connecting", "connected"];
let stage: BootStage | undefined;
let remotePanel = "";
let promptId = "";
let promptGeneration = 0;
let challenge: NonNullable<LoginResult["mfa"]> | undefined;
let ticketGeneration = 0;
let failNextText = false;
let preferences: Preferences = {
  background: false, backgroundAsked: false, detectGames: false, loginLinks: false, minimizeToTray: true, openAtLogin: false, startMinimized: false,
};

function hostStatus(): HostStatus {
  const host = new URLSearchParams(mockQuery).get("host");
  return { tray: host !== "no-tray", notifications: host !== "blocked", batteryExempt: host === "exempt", restricted: host === "restricted" };
}
let switching = false;
let connectionGeneration = 0;
let desktopIdle = { idle: false, revision: 1 };
const launchKey = `wailscord.mock.launch:${globalThis.location?.search}`;
let launchPath = new URLSearchParams(globalThis.location?.hash?.slice(1)).get("launch")
  ?? globalThis.sessionStorage?.getItem(launchKey) ?? "";
if (launchPath) {
  globalThis.sessionStorage?.setItem(launchKey, "");
  globalThis.history?.replaceState(history.state, "", location.pathname + location.search);
}
const voicePath = loungeVoiceLaunch(voiceMode, SESSION_ID);
launchPath ||= voicePath;

export let locationPath = "/channels/@me";
export let focused = true;

let releaseMode: string | undefined;
let accepted = "";

function updateStatus(mode: string): UpdateStatus {
  const host = mode === "host";
  const hostRepacked = mode === "host-repack";
  const hostSHA256 = "3e01cc533f93ddc13227575875ed2cc1dbc8cf215f50912a33ee772001bc1a64";
  const local = mode === "installed";
  const installedError = mode === "installed-error" ? ["Could not verify Chromium in the installed Discord runtime"] : undefined;
  const localWebRepacked = mode === "installed-hash";
  const runtimeChanges = mode === "installed-runtime" ? { electron: "44.13.3", chromium: "152.0.7977.170" } : undefined;
  const native = host || mode === "native";
  const publishedModule = mode === "module" || mode === "repack";
  const localModule = mode === "installed-module";
  const archive = mode === "installed-app" ? "app.asar" : mode === "installed-core" ? "core.asar" : null;
  const archives = {
    "app.asar": "90890be1beb65882c9b1aee27a2ea6f537b03c1c56496a378c6929ab95b588be",
    "core.asar": "97d8d9a98ca939c592ce6595943b9e26b662e5303d3f1b425cbf923cd6ee16ef",
  };
  const modulesChanged = publishedModule || localModule;
  const core = { version: 1, required: true, sha256: "ac5383bda08a130c325b06f719a0b4a333cb4a3e55b790eab283bcf6dce35ce1" };
  const supported = { discord_desktop_core: core };
  const changed = host || mode === "web" || mode === "web-optional" || mode === "hash";
  const offline = mode === "offline";
  const latestHost = host ? "0.0.430" : BUILD.hostVersion;
  const nativeBuild = native ? 102050 : BUILD.nativeBuildNumber;
  const webBuild = changed ? 701200 : BUILD.clientBuildNumber;
  const webHash = changed ? hash("web-701200") : BUILD.webVersionHash;
  const checkedAt = new Date(Math.max(Date.now(), release ? Date.parse(release.checkedAt) + 1 : 0)).toISOString();
  const releaseSince = release && releaseMode === mode ? release.releaseSince : checkedAt;
  releaseMode = mode;
  return {
    pinned: {
      hostVersion: BUILD.hostVersion, hostSHA256, webBuildNumber: BUILD.clientBuildNumber, webVersionHash: BUILD.webVersionHash,
      nativeBuildNumber: BUILD.nativeBuildNumber, modules: supported, archives,
      runtime: { electron: BUILD.electronVersion, chromium: BUILD.chromeVersion },
    },
    runtimeChanges,
    archiveChanges: archive ? [archive] : undefined,
    latestModules: offline ? undefined : publishedModule ? {
      discord_desktop_core: { ...core, version: mode === "module" ? 2 : 1, sha256: hash("core-2").repeat(2) },
    } : supported,
    moduleChanges: modulesChanged ? ["discord_desktop_core"] : undefined,
    modulesOutdated: publishedModule,
    latestHost: offline ? "" : latestHost,
    latestHostSHA256: offline ? undefined : host || hostRepacked ? hash(mode).repeat(2) : hostSHA256,
    latestNativeBuild: offline ? undefined : nativeBuild,
    hostRequired: host || hostRepacked || mode === "module",
    latestWebBuild: offline || mode === "hash" ? 0 : webBuild,
    latestWebVersionHash: offline ? "" : webHash,
    webRequired: changed && mode !== "web-optional",
    errors: offline ? ["The desktop update service is offline.", "The web version is unavailable."] : installedError,
    installed: {
      problems: installedError,
      root: "/Users/wren/Library/Application Support/discord",
      hostVersion: local ? "0.0.430" : BUILD.hostVersion,
      modules: { discord_desktop_core: localModule ? 3 : 1 },
      archives: archive ? { ...archives, [archive]: hash(mode).repeat(2) } : local || localModule ? undefined : archives,
      latestHostVersion: local ? "0.0.430" : latestHost,
      nativeBuildNumber: local ? 102050 : nativeBuild,
      buildInfoVersion: local ? "0.0.430" : BUILD.hostVersion,
      releaseChannel: "stable",
      electronVersion: runtimeChanges?.electron ?? BUILD.electronVersion,
      chromeVersion: installedError ? "" : runtimeChanges?.chromium ?? BUILD.chromeVersion,
      webBuildNumber: local ? 701200 : BUILD.clientBuildNumber,
      webVersionHash: localWebRepacked ? hash(mode).repeat(2).slice(0, 40) : local ? hash("web-701200") : BUILD.webVersionHash,
      webReleaseChannel: "stable",
      webSeenAt: new Date().toISOString(),
    },
    checkedAt,
    releaseSince,
    hostOutdated: host,
    hostRepacked,
    nativeOutdated: native,
    webOutdated: changed,
    localHostAhead: local,
    localWebAhead: local,
    localWebRepacked,
    level: native || local || modulesChanged || hostRepacked || archive || runtimeChanges ? "host-changed" : changed || localWebRepacked ? "web-changed" : "none",
  };
}

let updateNoticeScheduled = false;
let interruptedLogin = false;
let release: UpdateStatus | undefined;

function consentRequired(update: UpdateStatus): boolean {
  return (update.level !== "none" || Boolean(update.errors?.length)) && accepted !== update.releaseSince;
}

function announceUpdate(update: UpdateStatus) {
  release = update;
  if (consentRequired(update)) {
    cancelPrompt();
    if (stage === "connecting") {
      ++connectionGeneration;
      interruptedLogin = true;
    }
  }
  emit("app:update", update);
}

function scheduleUpdateNotice(): void {
  if (updateNoticeScheduled || typeof location === "undefined") return;
  const mode = new URLSearchParams(location.search).get("update");
  if (!mode || !["host", "host-repack", "native", "web", "web-optional", "hash", "offline", "installed", "installed-hash",
    "module", "repack", "installed-module", "installed-app", "installed-core", "installed-runtime", "installed-error"].includes(mode)) return;
  updateNoticeScheduled = true;
  const key = `wailscord.mock.update:${location.search}`;
  const status = globalThis.sessionStorage?.getItem(key);
  if (status) {
    release = updateStatus(mode);
    if (status === "accepted") accepted = release.releaseSince;
    return;
  }
  later(3000, () => {
    globalThis.sessionStorage?.setItem(key, "pending");
    announceUpdate(updateStatus(mode));
  });
}

function boot(): BootInfo {
  const params = new URLSearchParams(globalThis.location?.search);
  if (stage == null) {
    const requested = params.get("stage");
    stage = accounts.restoredStage ?? STAGES.find((s) => s === requested) ?? "connected";
    desktopIdle.idle = params.has("idle");
  }
  scheduleUpdateNotice();
  const initial = params.get("release");
  const update = release ??= updateStatus(stage === "update-gate" ? initial ?? "host" : "current");
  const gated = consentRequired(update);
  if (stage === "update-gate" && !gated) stage = "login";
  if (!gated && interruptedLogin) {
    interruptedLogin = false;
    connect();
  }
  return {
    stage: gated ? "update-gate" : stage, build: { ...BUILD, osRelease: noticeRelease(BUILD.osRelease) }, update,
    desktopNotifications: params.get("notifications") !== "unavailable",
    streamTools: { count: params.has("streaming") ? 1 : 0, revision: 1 },
    account: !gated && (stage === "connected" || stage === "connecting")
      ? { id: ME.id, username: ME.username, globalName: ME.global_name, avatar: ME.avatar, discriminator: ME.discriminator } : null,
  };
}

export function connect(): void {
  stage = "connecting";
  const generation = ++connectionGeneration;
  const states = ["connecting", "identifying", "ready"] as const;
  states.forEach((state, i) => later(60 + i * 350, () => {
    if (generation !== connectionGeneration) return;
    if (state === "ready") stage = "connected";
    emit("discord:connection", { state });
  }));
}

export function activeAccount(id: unknown): boolean {
  return !switching && (stage == null || stage === "connected") && id === ME.id;
}

function checkCurrent(current: unknown): asserts current is string {
  if (switching || current !== (stage === "login" ? "" : ME.id)) throw new Error("The current account changed.");
}

function validPrompt(prompt: unknown) {
  return !switching && (promptId ? prompt === promptId && stage === "connected" : !prompt && stage === "login");
}

function checkPrompt(prompt: unknown) {
  if (!validPrompt(prompt)) throw new Error("This login prompt has expired.");
}

function cancelPrompt() {
  remotePanel = "";
  promptId = "";
  challenge = undefined;
}

function signedOut(switchAccount = false) {
  const state = mockState();
  clearAccountCredentialsFixtureProofs(state);
  clearAccountSecurityFixtureProofs(state);
  clearDeviceMFAFixture(state);
  cancelPrompt();
  interruptedLogin = false;
  if (switchAccount && stage === "login" && launchPath) globalThis.sessionStorage?.setItem(launchKey, launchPath);
  launchPath = "";
  ++connectionGeneration;
  stage = "login";
  switching = switchAccount;
  emit("discord:connection", switching ? { state: "logged-out", switching } : { state: "logged-out" });
}

function completeLogin(user = accounts.next()): LoginResult {
  accounts.add(user);
  if (promptId || user !== ME) signedOut(true);
  else {
    cancelPrompt();
    connect();
  }
  return { done: true };
}

function startChallenge(methods: string[]): LoginResult {
  remotePanel = "";
  challenge = { ticket: `mock-mfa-${++ticketGeneration}`, methods };
  return { done: false, mfa: structuredClone(challenge) };
}

function login(login: string, password: string, undelete: boolean): LoginResult {
  if (login.trim() === "") return { done: false, fieldErrors: { login: "This field is required" } };
  if (password === "") return { done: false, fieldErrors: { password: "This field is required" } };
  if (password === "wrong") return { done: false, error: "Invalid login or password.", fieldErrors: { password: "Login or password is invalid." } };
  const status = undelete ? undefined : loginStatus(login, password);
  if (status) return { done: false, status, error: "This account can't sign in yet." };
  if (password === "passkey" || password.toLowerCase() === "mfa" || login.toLowerCase().includes("mfa")) {
    failNextText = new URLSearchParams(mockQuery).get("sms") === "retry";
    return startChallenge(password === "passkey" ? ["webauthn"] : ["totp", "backup", "sms"]);
  }
  return completeLogin();
}

function remoteAuth(panel: string): void {
  remotePanel = panel;
  const prompt = promptId || undefined;
  const user = accounts.next();
  const interrupted = new URLSearchParams(mockQuery).get("qr") === "disconnect";
  const code = () => {
    if (remotePanel === panel) emit("auth:remote", { stage: "qr", panel, prompt, url: "https://discord.com/ra/mock-browser-fixture" });
  };
  later(120, code);
  later(interrupted ? 1000 : 4000, () => {
    const { id, username, avatar, discriminator } = user;
    if (remotePanel === panel) emit("auth:remote", { stage: "scanned", panel, prompt, user: { id, username, avatar, discriminator } });
  });
  if (interrupted) {
    later(2200, () => {
      if (remotePanel === panel) emit("auth:remote", { stage: "error", panel, prompt });
    });
    later(5200, code);
    return;
  }
  later(8000, () => {
    if (remotePanel !== panel) return;
    emit("auth:remote", { stage: "done", panel, prompt });
    if (remotePanel === panel) completeLogin(user);
  });
}

const mockQuery = globalThis.location?.search;

function retainMockQuery(): void {
  if (typeof location === "undefined" || typeof history === "undefined") return;
  const url = new URL(location.href);
  if (url.searchParams.has("mock")) return;
  url.search = mockQuery || "?mock";
  history.replaceState(history.state, "", `${url.pathname}${url.search}${url.hash}`);
}

const gameMethods: Record<string, true> = {
  SendMemberActivity: true, MemberActivity: true, SetMemberActivityHidden: true, ActivityInventory: true,
  LibraryLocations: true, LibraryLaunchers: true, LaunchableGame: true, RunningGame: true, ConnectedGames: true,
  SendGameInvite: true, SendWatchInvite: true, SendSpotifyInvite: true, AskToJoinGame: true, GameJoinDestination: true,
  JoinGame: true, JoinGameElsewhere: true, PrepareActivityJoin: true, GameApplication: true, StartGameAuthorization: true, LaunchGame: true,
  GameRPCConsents: true, CompleteGameRPCConsent: true, RPCAuthorizations: true, CompleteRPCAuthorization: true,
};

function gameCall(method: string, args: unknown[]): unknown {
  if (method === "SendMemberActivity") {
    const input = args[1] as SendMessageInput;
    if (!activeAccount(input.account_id) || input.session_id !== SESSION_ID || !validActivityReply(mockState(), String(args[0]), input)) {
      throw new Error("This activity is no longer available.");
    }
    return sendMessage(String(args[0]), input);
  }
  if (!activeAccount(args[0]) || args[1] !== SESSION_ID) throw new Error("The current game session changed.");
  if (method === "MemberActivity") return memberActivity();
  if (method === "SetMemberActivityHidden") return setMemberActivityHidden(mockState(), args[3] === true);
  if (method === "SendGameInvite") return sendGameInvite(args[2] as GameInviteRequest);
  if (method === "SendWatchInvite") return sendWatchInvite(args[2] as WatchInviteRequest);
  if (method === "SendSpotifyInvite") return sendSpotifyInvite(args[2] as SpotifyInviteRequest);
  if (method === "ConnectedGames") {
    const { state } = mockGameApplications(mockState());
    return state.isConnected || state.canAuthorizeRPC ? [state.applicationId] : [];
  }
  if (method === "RunningGame") {
    const { state } = mockGameApplications(mockState());
    return state.isConnected && state.applicationId === args[2];
  }
  if (method === "AskToJoinGame") return askToJoinGame(args[2] as GameJoinTarget);
  if (method === "GameJoinDestination") return gameJoinDestination(String(args[2]));
  if (method === "JoinGameElsewhere") return { status: 200, body: null };
  if (method === "JoinGame") return joinGame(args[2] as GameJoinRequest);
  if (method === "PrepareActivityJoin") return { status: 404, body: { code: 10020, message: "Unknown Session" } };
  if (method === "GameRPCConsents") return [];
  if (method === "RPCAuthorizations") return mockRPCAuthorizations(String(args[0]), String(args[1]));
  if (method === "CompleteRPCAuthorization") { finishMockRPCAuthorization(); return null; }
  if (method === "CompleteGameRPCConsent") throw new Error("No native RPC consent is pending in the offline preview.");
  return gameApplicationCall(method, args, mockState());
}

function acknowledgeUpdate(since: unknown) {
  if (release && since === release.releaseSince) {
    accepted = release.releaseSince;
    if (new URLSearchParams(globalThis.location?.search).get("update") === releaseMode) {
      globalThis.sessionStorage?.setItem(`wailscord.mock.update:${location.search}`, "accepted");
    }
  }
  return boot();
}

function registeredGamesCall(method: "GameCandidates" | "RegisteredGames", [account, edit]: unknown[]) {
  if (account !== ME.id || stage === "login") throw new Error("Not logged in.");
  const s = mockState();
  if (method === "GameCandidates") return structuredClone(gameCandidates(s.registered));
  if (edit != null) editGames(s, edit as GameEdit);
  return structuredClone(s.registered);
}

export function appCall(method: string, args: unknown[]): unknown {
  if (Object.hasOwn(gameMethods, method)) return gameCall(method, args);
  if (["StartPaymentSDKHost", "StopPaymentSDKHost", "ConfigurePaymentSDKPopup"].includes(method)) throw new Error("Native payment SDK isolation is unavailable in the mock browser preview.");
  switch (method) {
    case "Boot": return boot();
    case "AcknowledgeUpdate": return acknowledgeUpdate(args[0]);
    case "CheckUpdates": {
      const mode = typeof location !== "undefined" ? new URLSearchParams(location.search).get("recheck") : null;
      announceUpdate(updateStatus(mode ?? "host"));
      return release;
    }
    case "StartVideoEmbed":
      throw new Error("Embedded video playback is unavailable in the offline preview.");
    case "CheckMainActivityPurchase": case "CompleteMainActivityPurchase":
      throw new Error("Activity checkout requires a live authorized session.");
    case "StartMainActivity":
      if (!activeAccount(args[0]) || args[1] !== SESSION_ID) throw new Error("The current activity session changed.");
      throw new Error("Activities require the desktop app and a live Discord session. The offline preview cannot start an activity.");
    case "StartProviderConnection":
      throw new Error("Provider authorization is unavailable offline.");
    case "ReadCheckpoint": case "CompleteCheckpoint": case "SaveCheckpointImage":
      if (!activeAccount(args[0]) || args[1] !== SESSION_ID) throw new Error("This Checkpoint closed.");
      return checkpointCall(mockState(), method, args[2]);
    case "SaveCalendarEvent": {
      if (!activeAccount(args[0]) || args[1] !== SESSION_ID) throw new Error("This event closed.");
      const link = document.createElement("a");
      link.download = "discord-event.ics";
      link.href = `data:text/calendar;charset=utf-8,${encodeURIComponent(String(args[2]))}`;
      link.click();
      return true;
    }
    case "UploadAttachments": return uploadSelection(String(args[0]), args[1] as ChannelUpload & { files: AttachmentFile[] });
    case "SendClips": case "SendCheckpoint": return sendSelection(method, args);
    case "FriendsWidgetOrder": {
      if (!activeAccount(args[0]) || args[1] !== SESSION_ID || new URLSearchParams(globalThis.location?.search).get("friendsList") !== "1" ||
          !mockConsents(mockState()).personalization.consented) return null;
      return { friends: { [U.milo.id]: 0, [U.nova.id]: 1 }, suggestions: { [U.cleo.id]: 0, [U.vex.id]: 1 } };
    }
    case "HasDMAffinity":
      return activeAccount(args[0]) && args[1] === SESSION_ID && args[3] === U.nova.id && new URLSearchParams(globalThis.location?.search).get("gifts") === "anniversary";
    case "SpellingSuggestions": return spellingSuggestions(String(args[0]));
    case "EditorClipboardKind": return editorClipboard.kind();
    case "Snapshot": return { ...noticeSnapshot(buildSnapshot(mockState())), desktop_idle: desktopIdle };
    case "StartupFacts":
      if (!activeAccount(args[0]) || args[1] !== SESSION_ID) throw new Error("The session changed.");
      return mockStartupFacts(mockState());
    case "StatusIncident": return mockStatusIncident();
    case "TakeDesktopLink": {
      if (stage !== "connected" || args[0] !== ME.id) return "";
      const path = launchPath;
      launchPath = "";
      return path;
    }
    case "RecordActivity":
      if (desktopIdle.idle) {
        desktopIdle = { idle: false, revision: desktopIdle.revision + 1 };
        emit("app:idle", desktopIdle);
      }
      return undefined;
    case "GameCandidates": case "RegisteredGames": return registeredGamesCall(method, args);
    case "SetCallTray": case "SetTrayLabels": case "OpenHostSettings": case "ClearNotifications": return undefined;
    case "HostStatus": return hostStatus();
    case "AllowNotifications": return hostStatus().notifications;
    case "NotifiedChannels": return {};
    case "TakeNotification": return null;
    case "Preferences": return { ...preferences };
    case "SetPreferences": preferences = args[0] as Preferences; return undefined;
    case "SpotifyState": return spotifyPlayer();
    case "SpotifyCommand": return commandSpotifyPlayer(String(args[2]), String(args[3]), args[4] === true);
    case "StopSpotify": return stopSpotifyPlayer(args[1] === true);
    case "RecognizedGames": return recognizedGames(mockState().registered);
    case "Notify": case "SetReleaseAlerts": case "SetCallAttention":
    case "SetBadge": case "SetViewport": case "SetWindowColor": return undefined;
    case "SetLocation": locationPath = String(args[0]); retainMockQuery(); return undefined;
    case "SetFocused": focused = Boolean(args[0]); return undefined;
    default: return accountCall(method, args);
  }
}

function sendLoginSMS(ticket: unknown) {
  if (!challenge || challenge.ticket !== ticket || !challenge.methods.includes("sms")) throw new Error("The verification request expired.");
  if (failNextText) {
    failNextText = false;
    throw new Error("Unable to send a text message.");
  }
  if (new URLSearchParams(mockQuery).get("sms") === "captcha-unavailable") {
    return { captcha: { captcha_key: ["captcha-required"], captcha_service: "turnstile", captcha_sitekey: "offline" } };
  }
  return { phone: "**** 0141" };
}

function answerMFA(ticket: unknown, factor: unknown, code: unknown) {
  if (!challenge || challenge.ticket !== ticket || !challenge.methods.includes(String(factor))) throw new Error("The verification request expired.");
  if (String(code ?? "").length < 6 || code === "000000") return { done: false, error: "Invalid two-factor code." };
  if (new URLSearchParams(mockQuery).get("mfa") === "captcha-unavailable") {
    return { done: false, captcha: { captcha_key: ["captcha-required"], captcha_service: "turnstile", captcha_sitekey: "offline" } };
  }
  return completeLogin();
}

function switchAccount(from: unknown, to: unknown) {
  checkCurrent(from);
  if (from === to) throw new Error("Choose another saved account.");
  accounts.switchTo(to);
  signedOut(true);
}

function removeAccount(from: unknown, removed: unknown) {
  checkCurrent(from);
  accounts.remove(from, removed);
  if (from === removed) signedOut();
  else cancelPrompt();
}

function beginAddAccount(from: unknown) {
  checkCurrent(from);
  if (stage !== "connected") throw new Error("Not logged in.");
  accounts.next();
  cancelPrompt();
  promptId = `mock-add-${++promptGeneration}`;
  return promptId;
}

function accountCall(method: string, args: unknown[]) {
  if (release && consentRequired(release) &&
      !["CancelAddAccount", "CancelRemoteAuth", "Logout", "Quit"].includes(method) &&
      !(stage === "connected" && (method === "SavedAccounts" || method === "RemoveAccount" || method === "CompleteAccountRemoval"))) {
    throw new Error("Review the Discord update before signing in.");
  }
  switch (method) {
    case "SavedAccounts": return accounts.list();
    case "SwitchAccount": return switchAccount(args[0], args[1]);
    case "RemoveAccount": return removeAccount(args[0], args[1]);
    case "BeginAddAccount": return beginAddAccount(args[0]);
    case "CancelAddAccount":
      if (promptId && args[0] === promptId) cancelPrompt();
      return;
    case "Login":
      checkPrompt(args[3]);
      return login(String(args[0] ?? ""), String(args[1] ?? ""), args[4] === true);
    case "SuspendedAccount": return suspendedAccount(args[0] as SuspendedRequest);
    case "CloseSuspendedAccount": return;
    case "LaunchLink": return stage === "login" ? launchPath : "";
    case "ForgetLaunchLink": launchPath = ""; return;
    case "LoginWithLink": launchPath = ""; return completeLogin();
    case "RegistrationOptions": case "Register": case "SuggestUsername": case "CheckUsername":
      checkPrompt("");
      return registrationCall(method, args, completeLogin);
    case "ForgotPassword":
      checkPrompt(args[2]);
      return forgotPassword(String(args[0] ?? ""));
    case "VerifyLoginPhone":
      checkPrompt(args[4]);
      return verifyPhone(String(args[1] ?? ""), args[2] === true);
    case "ResendLoginPhone":
      checkPrompt(args[1]);
      return;
    case "ResetPassword":
      checkPrompt(args[2]);
      return resetPassword(args[0] as PasswordReset, startChallenge, completeLogin);
    case "LoginWithToken": {
      checkPrompt("");
      if (String(args[0] ?? "").trim() === "") return { done: false, error: "A token is required." };
      return completeLogin();
    }
    case "LoginWithBrowser":
      checkPrompt("");
      return new Promise((resolve) => setTimeout(() => resolve({ done: false, error: "Your browser is not logged in to Discord." }), 3000));
    case "CancelBrowserLogin":
      return;
    case "CancelMFA":
      if (validPrompt(args[1]) && challenge?.ticket === args[0]) challenge = undefined;
      return;
    case "SubmitMFA":
      checkPrompt(args[3]);
      return answerMFA(args[0], args[1], args[2]);
    case "SendMFASMS":
      checkPrompt(args[1]);
      return sendLoginSMS(args[0]);
    case "StartRemoteAuth":
      checkPrompt(args[0]);
      if (challenge) throw new Error("Verification is in progress.");
      if (!args[1]) throw new Error("Missing QR panel.");
      return remoteAuth(String(args[1]));
    case "CancelRemoteAuth":
      if (validPrompt(args[0]) && remotePanel === args[1]) remotePanel = "";
      return;
    case "CompleteAccountRemoval":
      checkCurrent(args[0]);
      completeAccountCredentialsRemoval(mockState(), args[0], args[1]);
      accounts.remove(ME.id, ME.id);
      return signedOut();
    case "Logout":
      checkCurrent(args[0]);
      accounts.remove(ME.id, ME.id);
      return signedOut();
    case "Quit": return signedOut();
    default: throw new Error(`Unknown mock AppService method: ${method}`);
  }
}
