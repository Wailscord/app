import { drawsWindowButtons, isAndroid } from "./phone";
import { Call, Events } from "@wailsio/runtime";
import type { MarketingPromotion } from "@/stores/marketing";
import type { BrowserConnectionProvider } from "@/discord/connections";
import type { EmbeddedActivityAuthorization } from "@/discord/embeddedActivities";
import type { ChannelActivityTarget, MainActivityBounds, MainActivityEvent, MainActivityLink, MainActivityPreferences } from "@/discord/mainActivity";
import type { MemberActivityEntry } from "@/discord/memberActivity";
import type { Character } from "@/views/checkpoint/types";
import type { Channel, Sticker, User } from "@/discord/types";
import { UploadRefused } from "./uploadRefused";
import type { InviteOptions } from "@/stores/actions/invites";
import type {
  APIResponse,
  ActivityMenuTarget,
  BootInfo,
  CaptchaSolution,
  ConnectionEvent,
  DesktopIdle,
  DiscordError,
  ExtensionEvent,
  ExtensionCatalog,
  ExtensionFlag,
  ExtensionInfo,
  GameApplicationState,
  GameInviteRequest,
  GameJoinRequest,
  GameJoinTarget,
  GameRPCConsent,
  RPCAuthorization,
  GameCandidate,
  GameEdit,
  GatewayDispatch,
  InstallLocations,
  ClipLocation,
  LocalClip,
  LocalClipInput,
  ClipSourceData,
  LocalClipEdit,
  LocationEdit,
  LoginResult,
  SuspendedReply,
  SuspendedRequest,
  MessageQuery,
  PasswordRecovery,
  PasswordReset,
  PaymentSDK,
  PaymentSDKHost,
  PhoneProof,
  RecognizedGame,
  RegisteredGames,
  Registration,
  RegistrationOptions,
  LaunchLink,
  RemoteAuthEvent,
  RequestOptions,
  SavedAccount,
  ScreenInput,
  ScreenUpdate,
  SendMessageInput,
  SpotifyInviteRequest,
  WatchInviteRequest,
  StreamInput,
  StreamRequest,
  StreamTools,
  StreamUpdate,
  UpdateStatus,
  AttachmentFile,
  ChannelUpload,
  UploadFile,
  UploadStickerInput,
  UploadedAttachment,
  UsernameCheck,
  VideoInput,
  VoiceInput,
  VoiceIntent,
  SurveyEvent,
  VoiceSound,
  VoicePeer,
  VoiceUpdate,
  MFAVerification,
  ClientOptions,
} from "./types";

const PKG = "github.com/Wailscord/app/internal/app";

export interface FriendSuggestion {
  suggested_user: User;
  reasons: { platform_type: string; name: string }[] | null;
}

interface OfferDates { id: string; user_id: string; expires_at?: string | null; is_generic?: boolean }
export interface TrialOffer extends OfferDates {
  trial_id: string; redeemed_at?: string | null; referrer_id?: string | null;
  subscription_trial: { id: string; interval: 1 | 2 | 3; interval_count: number; sku_id: string } | null;
}
export interface DiscountOffer extends OfferDates {
  discount_id: string; applied_at?: string | null;
  discount: { id: string; amount: number; plan_ids: string[]; user_usage_limit_interval: 1 | 2 | 3 | 4; user_usage_limit_interval_count: number };
}
export interface PremiumOffer { user_trial_offer?: TrialOffer | null; user_discount_offer?: DiscountOffer | null; available_nudge?: 1 | 2 | null }

export interface StartupFacts {
  maintenance: { id: string; scheduled_for: string; scheduled_until: string | null } | null;
  friendSuggestions: FriendSuggestion[] | null;
  premiumOffer: PremiumOffer | null;
  checkoutRecovery: boolean;
  promotions: MarketingPromotion[] | null;
  shopMarketing: { marketings?: Record<string, ShopMarketing | null> | null } | null;
}

export interface CertifiedName { name: string; url: string }
export interface CertifiedDevice { type: "audioinput" | "audiooutput" | "videoinput"; id: string; vendor: CertifiedName; model: CertifiedName; hardware_mute: boolean }
export interface Preferences {
  checkForUpdates: boolean;
  detectGames: boolean;
  loginLinks: boolean;
  minimizeToTray: boolean;
  openAtLogin: boolean;
  startMinimized: boolean;
}
export interface HostStatus { tray: boolean; notifications: boolean }
export interface PushSettings { enabled: boolean; hideInvites: boolean; silent: boolean }
export interface CallTrayItem { label: string; checked: boolean; enabled: boolean }
export interface CallTray { icon: "connected" | "speaking" | "muted" | "deafened"; mute: CallTrayItem; deafen: CallTrayItem; open: string; settings: string; quit: string; disconnect: string; channel: string }

export interface SpotifyPlayerState { linked: boolean; available: boolean; trackId: string; userId: string; partyId: string; autoPaused: number }

export interface ShopMarketing {
  type: number;
  version: number;
  title?: string;
  body?: string;
  asset?: string;
  asset_dark?: string;
  asset_light?: string;
  popout_asset?: string;
  revert_text_color?: boolean;
  button_label?: string;
  badge_text?: string;
  badge_countdown_ends_at?: string | null;
}

export interface StatusIncident {
  name: string;
  body: string;
}

export interface ActivityInventoryEntry {
  id: string;
  applicationId: string;
  authorId: string;
  participants: string[];
  live?: boolean;
  trending?: boolean;
  expiresAt?: number;
}

export type UserSettingsResult<T> =
  | { settings: T; error?: undefined }
  | { settings?: T; error: { message: string; status?: number; body?: DiscordError } };

export interface Transport {
  call(service: string, method: string, args: unknown[]): Promise<unknown>;
  on(event: string, fn: (data: unknown) => void): () => void;
  media(url: URL): string;
}

const wailsTransport: Transport = {
  call: (service, method, args) => Call.ByName(`${PKG}.${service}.${method}`, ...args),
  on: (event, fn) => Events.On(event, (ev) => fn(ev.data)),
  media: (u) => `/dmedia/${u.host}${u.pathname}${u.search}`,
};

export const isMock = import.meta.env.DEV && typeof location !== "undefined" && new URLSearchParams(location.search).has("mock");

let transport = wailsTransport;

export function installTransport(replacement: Transport) {
  transport = replacement;
}

function call<T>(service: string, method: string, ...args: unknown[]): Promise<T> {
  return transport.call(service, method, args) as Promise<T>;
}

async function cancellableCall<T>(service: "DiscordService" | "AppService", method: string, signal: AbortSignal | undefined, ...args: unknown[]): Promise<T> {
  signal?.throwIfAborted();
  if (isMock) {
    const value = await call<T>(service, method, ...args);
    signal?.throwIfAborted();
    return value;
  }
  const request = Call.ByName(`${PKG}.${service}.${method}`, ...args);
  let rejectCanceled: ((error: unknown) => void) | undefined;
  const canceled = new Promise<never>((_, reject) => { rejectCanceled = reject; });
  const abort = () => {
    rejectCanceled?.(new DOMException("Request canceled", "AbortError"));
    void request.cancel().catch((error: unknown) => rejectCanceled?.(error));
  };
  signal?.addEventListener("abort", abort, { once: true });
  if (signal?.aborted) abort();
  try { return await Promise.race([request, canceled]); }
  finally { signal?.removeEventListener("abort", abort); }
}

function on<T>(event: string, fn: (data: T) => void): () => void {
  return transport.on(event, (data) => fn(data as T));
}

export function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

export interface NotificationPreview { title: string; body: string; conversation?: string; icon?: string }

export type NotificationTarget =
  | { kind: "restricted-hours"; accountId: string }
  | { kind: "extension"; accountId: string; resourceId: string; path?: string }
  | { kind: "friend-request"; accountId: string; resourceId: string }
  | { kind: "friend-accepted"; accountId: string; resourceId: string }
  | { kind: "friend-playing"; accountId: string; resourceId: string }
  | { kind?: "reaction" | "forum" | "reminder"; accountId: string; channelId: string; messageId: string }
  | { kind: "stage" | "stage-invite"; accountId: string; guildId: string; channelId: string; resourceId: string }
  | { kind: "event"; accountId: string; guildId: string; channelId?: string; resourceId: string };

let paymentSDKDocument: string | undefined;

export function supportsCallWindows() {
  return !isAndroid && !drawsWindowButtons && (isMock || !!paymentSDKDocument);
}

async function bootCall(method: "Boot" | "AcknowledgeUpdate", ...args: unknown[]): Promise<BootInfo> {
  const info = await call<BootInfo & { paymentSDKDocument?: string }>("AppService", method, ...args);
  if (info.paymentSDKDocument !== undefined) paymentSDKDocument = info.paymentSDKDocument;
  delete info.paymentSDKDocument;
  return info;
}

export interface MainActivityToast {
  type: "message" | "success" | "failure";
  message: string;
}

export interface VideoEmbed {
  provider: "youtube" | "tiktok";
  videoId: string;
  surface: "chat" | "gallery" | "changelog";
  start: number;
  end: number;
}

export const AppService = {
  startVideoEmbed: (account: string, session: string, video: VideoEmbed, signal: AbortSignal) =>
    cancellableCall<string>("AppService", "StartVideoEmbed", signal, account, session, video, paymentSDKDocument ?? ""),
  stopVideoEmbed: (id: string) => call<void>("AppService", "StopVideoEmbed", id, paymentSDKDocument ?? ""),
  layoutVideoEmbed: (id: string, bounds: MainActivityBounds) => call<void>("AppService", "LayoutVideoEmbed", id, bounds, paymentSDKDocument ?? ""),
  pauseVideoEmbed: (id: string) => call<void>("AppService", "PauseVideoEmbed", id, paymentSDKDocument ?? ""),
  nextVideoEmbedEvent: (id: string, signal: AbortSignal) =>
    cancellableCall<"ready" | "playing" | "paused" | "ended">("AppService", "NextVideoEmbedEvent", signal, id, paymentSDKDocument ?? ""),
  startMainActivity: (account: string, session: string, application: string, preferences: MainActivityPreferences, ageConfirmed: boolean,
    link: MainActivityLink, target: ChannelActivityTarget | undefined, signal: AbortSignal) =>
    cancellableCall<string>("AppService", "StartMainActivity", signal, account, session, application, preferences, ageConfirmed, link, target ?? null, paymentSDKDocument ?? ""),
  stopMainActivity: (id: string) => call<void>("AppService", "StopMainActivity", id, paymentSDKDocument ?? ""),
  layoutMainActivity: (id: string, bounds: MainActivityBounds) => call<void>("AppService", "LayoutMainActivity", id, bounds, paymentSDKDocument ?? ""),
  nextMainActivityEvent: (id: string, signal: AbortSignal) =>
    cancellableCall<MainActivityEvent>("AppService", "NextMainActivityEvent", signal, id, paymentSDKDocument ?? ""),
  nextMainActivityToast: (id: string, signal: AbortSignal) =>
    cancellableCall<MainActivityToast>("AppService", "NextMainActivityToast", signal, id, paymentSDKDocument ?? ""),
  completeMainActivityConsent: (id: string, request: string, approved: boolean) =>
    call<void>("AppService", "CompleteMainActivityConsent", id, request, approved, paymentSDKDocument ?? ""),
  completeMainActivityMenu: (id: string, request: string, selection: string) =>
    call<void>("AppService", "CompleteMainActivityMenu", id, request, selection, paymentSDKDocument ?? ""),
  saveMainActivityMenuImage: (id: string, request: string) =>
    call<boolean>("AppService", "SaveMainActivityMenuImage", id, request, paymentSDKDocument ?? ""),
  checkMainActivityPurchase: (id: string, request: string, signal: AbortSignal) =>
    cancellableCall<void>("AppService", "CheckMainActivityPurchase", signal, id, request, paymentSDKDocument ?? ""),
  completeMainActivityPurchase: (id: string, request: string, outcome: "purchased" | "opened" | "subscription" | "canceled" | "failed", ids: string[]) =>
    call<void>("AppService", "CompleteMainActivityPurchase", id, request, outcome, ids, paymentSDKDocument ?? ""),
  uploadMainActivityImage: (id: string, request: string, data: string, signal: AbortSignal) =>
    cancellableCall<void>("AppService", "UploadMainActivityImage", signal, id, request, data, paymentSDKDocument ?? ""),
  previewMainActivityMoment: (id: string, request: string, signal: AbortSignal) =>
    cancellableCall<string>("AppService", "PreviewMainActivityMoment", signal, id, request, paymentSDKDocument ?? ""),
  previewMainActivityAttachment: (id: string, request: string, index: number, signal: AbortSignal) =>
    cancellableCall<string>("AppService", "PreviewMainActivityAttachment", signal, id, request, index, paymentSDKDocument ?? ""),
  mainActivityViewerMounted: (id: string, request: string) =>
    call<void>("AppService", "MainActivityViewerMounted", id, request, paymentSDKDocument ?? ""),
  createActivityRoomLink: (id: string, target: ActivityMenuTarget, options: InviteOptions, signal: AbortSignal) => {
    if (!paymentSDKDocument) return Promise.reject(new Error("Activity links require an initialized native document."));
    return cancellableCall<string>("AppService", "CreateActivityRoomLink", signal, id, target, options, paymentSDKDocument);
  },
  shareActivityRoomLink: (id: string, target: ActivityMenuTarget, signal: AbortSignal) => {
    if (!paymentSDKDocument) return Promise.reject(new Error("Activity links require an initialized native document."));
    return cancellableCall<void>("AppService", "ShareActivityRoomLink", signal, id, target, paymentSDKDocument);
  },
  createMainActivityInvite: (id: string, request: string, options: InviteOptions) =>
    call<string>("AppService", "CreateMainActivityInvite", id, request, options, paymentSDKDocument ?? ""),
  sendMainActivityInvite: (id: string, request: string, channelId: string, audience: NonNullable<GameInviteRequest["audience"]>) =>
    call<APIResponse>("AppService", "SendMainActivityInvite", id, request, channelId, audience, paymentSDKDocument ?? ""),
  sendMainActivityShare: (id: string, request: string, channelId: string, audience: NonNullable<GameInviteRequest["audience"]>, note: string) =>
    call<void>("AppService", "SendMainActivityShare", id, request, channelId, audience, note, paymentSDKDocument ?? ""),
  startProviderConnection: (account: string, sessionID: string, authHash: string, provider: BrowserConnectionProvider, handle: string, signal: AbortSignal) =>
    cancellableCall<void>("AppService", "StartProviderConnection", signal, account, sessionID, authHash, provider, handle, paymentSDKDocument ?? ""),
  gameRPCConsents: (account: string, sessionID: string) => {
    if (!isMock && !paymentSDKDocument) return Promise.reject(new Error("Games require an initialized native document."));
    return call<GameRPCConsent[]>("AppService", "GameRPCConsents", account, sessionID, paymentSDKDocument ?? "");
  },
  completeGameRPCConsent: (account: string, sessionID: string, requestID: string, approved: boolean) => {
    if (!isMock && !paymentSDKDocument) return Promise.reject(new Error("Games require an initialized native document."));
    return call<void>("AppService", "CompleteGameRPCConsent", account, sessionID, requestID, approved, paymentSDKDocument ?? "");
  },
  rpcAuthorizations: (account: string, sessionID: string) =>
    call<RPCAuthorization[]>("AppService", "RPCAuthorizations", account, sessionID, paymentSDKDocument ?? ""),
  completeRPCAuthorization: (account: string, sessionID: string, requestID: string, location: string) =>
    call<void>("AppService", "CompleteRPCAuthorization", account, sessionID, requestID, location, paymentSDKDocument ?? ""),
  readCheckpoint: (account: string, session: string, signal: AbortSignal) =>
    cancellableCall<unknown>("AppService", "ReadCheckpoint", signal, account, session, paymentSDKDocument ?? ""),
  completeCheckpoint: (account: string, session: string, character: Character, signal: AbortSignal) =>
    cancellableCall<void>("AppService", "CompleteCheckpoint", signal, account, session, character, paymentSDKDocument ?? ""),
  saveCheckpointImage: (account: string, session: string, png: string, signal: AbortSignal) =>
    cancellableCall<boolean>("AppService", "SaveCheckpointImage", signal, account, session, png, paymentSDKDocument ?? ""),
  saveCalendarEvent: (account: string, session: string, text: string) =>
    call<boolean>("AppService", "SaveCalendarEvent", account, session, text, paymentSDKDocument ?? ""),
  friendsWidgetOrder: (account: string, sessionID: string) =>
    call<{ friends: Record<string, number>; suggestions: Record<string, number> } | null>(
      "AppService", "FriendsWidgetOrder", account, sessionID, paymentSDKDocument ?? ""),
  hasDMAffinity: (account: string, sessionID: string, recipient: string) =>
    call<boolean>("AppService", "HasDMAffinity", account, sessionID, paymentSDKDocument ?? "", recipient),
  startupFacts: (account: string, sessionID: string) =>
    call<StartupFacts>("AppService", "StartupFacts", account, sessionID, paymentSDKDocument ?? ""),
  statusIncident: () => call<StatusIncident | null>("AppService", "StatusIncident"),
  activityInventory: (account: string, sessionID: string) =>
    call<ActivityInventoryEntry[]>("AppService", "ActivityInventory", account, sessionID, paymentSDKDocument ?? ""),
  memberActivity: (account: string, sessionID: string) =>
    call<MemberActivityEntry[]>("AppService", "MemberActivity", account, sessionID, paymentSDKDocument ?? ""),
  setMemberActivityHidden: (account: string, sessionID: string, hidden: boolean) =>
    call<void>("AppService", "SetMemberActivityHidden", account, sessionID, paymentSDKDocument ?? "", hidden),
  libraryLaunchers: (account: string, sessionID: string) => {
    if (!isMock && !paymentSDKDocument) return Promise.reject(new Error("Games require an initialized native document."));
    return call<Record<string, "registered" | "running">>("AppService", "LibraryLaunchers", account, sessionID, paymentSDKDocument ?? "");
  },
  libraryLocations: (account: string, sessionID: string, signal: AbortSignal, edit?: LocationEdit) => {
    if (!isMock && !paymentSDKDocument) return Promise.resolve(null);
    return cancellableCall<InstallLocations>("AppService", "LibraryLocations", signal, account, sessionID, paymentSDKDocument ?? "", edit ?? null);
  },
  launchableGame: (account: string, sessionID: string, ids: string[]) => {
    if (!isMock && !paymentSDKDocument) return Promise.reject(new Error("Games require an initialized native document."));
    return call<string | null>("AppService", "LaunchableGame", account, sessionID, ids, paymentSDKDocument ?? "");
  },
  gameJoinDestination: (account: string, sessionID: string, applicationId: string) => {
    if (!isMock && !paymentSDKDocument) return Promise.reject(new Error("Games require an initialized native document."));
    return call<string>("AppService", "GameJoinDestination", account, sessionID, applicationId, paymentSDKDocument ?? "");
  },
  joinGame: (account: string, sessionID: string, request: GameJoinRequest) => {
    if (!isMock && !paymentSDKDocument) return Promise.reject(new Error("Games require an initialized native document."));
    return call<APIResponse<null>>("AppService", "JoinGame", account, sessionID, request, paymentSDKDocument ?? "");
  },
  joinGameElsewhere: (account: string, sessionID: string, request: Omit<GameJoinRequest, "destination">) => {
    if (!isMock && !paymentSDKDocument) return Promise.reject(new Error("Games require an initialized native document."));
    return call<APIResponse<null>>("AppService", "JoinGameElsewhere", account, sessionID, request, paymentSDKDocument ?? "");
  },
  prepareActivityJoin: (account: string, sessionID: string, request: Omit<GameJoinRequest, "destination">) => {
    if (!isMock && !paymentSDKDocument) return Promise.reject(new Error("Activities require an initialized native document."));
    return call<APIResponse<null>>("AppService", "PrepareActivityJoin", account, sessionID, request, paymentSDKDocument ?? "");
  },
  askToJoinGame: (account: string, sessionID: string, target: GameJoinTarget) => {
    if (!isMock && !paymentSDKDocument) return Promise.reject(new Error("Games require an initialized native document."));
    return call<APIResponse<Channel>>("AppService", "AskToJoinGame", account, sessionID, target, paymentSDKDocument ?? "");
  },
  sendGameInvite: (account: string, sessionID: string, request: GameInviteRequest) => {
    if (!isMock && !paymentSDKDocument) return Promise.reject(new Error("Games require an initialized native document."));
    return call<APIResponse>("AppService", "SendGameInvite", account, sessionID, request, paymentSDKDocument ?? "");
  },
  sendWatchInvite: (account: string, sessionID: string, request: WatchInviteRequest) => {
    if (!isMock && !paymentSDKDocument) return Promise.reject(new Error("Invitations require an initialized native document."));
    return call<APIResponse>("AppService", "SendWatchInvite", account, sessionID, request, paymentSDKDocument ?? "");
  },
  sendSpotifyInvite: (account: string, sessionID: string, request: SpotifyInviteRequest) => {
    if (!isMock && !paymentSDKDocument) return Promise.reject(new Error("Invitations require an initialized native document."));
    return call<APIResponse>("AppService", "SendSpotifyInvite", account, sessionID, request, paymentSDKDocument ?? "");
  },
  askToStream: (account: string, sessionID: string, callID: string, request: StreamRequest) => {
    if (!isMock && !paymentSDKDocument) return Promise.reject(new Error("Stream requests require an initialized native document."));
    return call<APIResponse<{ id: string } | null>>("AppService", "AskToStream", account, sessionID, callID, request, paymentSDKDocument ?? "");
  },
  connectedGames: (account: string, sessionID: string) => {
    if (!isMock && !paymentSDKDocument) return Promise.reject(new Error("Games require an initialized native document."));
    return call<string[]>("AppService", "ConnectedGames", account, sessionID, paymentSDKDocument ?? "");
  },
  runningGame: (account: string, sessionID: string, application: string) => {
    if (!isMock && !paymentSDKDocument) return Promise.reject(new Error("Games require an initialized native document."));
    return call<boolean>("AppService", "RunningGame", account, sessionID, application, paymentSDKDocument ?? "");
  },
  gameApplication: (account: string, sessionID: string, applicationID: string) => {
    if (!isMock && !paymentSDKDocument) return Promise.reject(new Error("Games require an initialized native document."));
    return call<GameApplicationState>("AppService", "GameApplication", account, sessionID, applicationID, paymentSDKDocument ?? "");
  },
  startGameAuthorization: (account: string, sessionID: string, applicationID: string, flow: "web" | "rpc", confirmedTarget: string) => {
    if (!isMock && !paymentSDKDocument) return Promise.reject(new Error("Games require an initialized native document."));
    return call<"web" | "rpc">("AppService", "StartGameAuthorization", account, sessionID, applicationID, flow, confirmedTarget, paymentSDKDocument ?? "");
  },
  launchGame: (account: string, sessionID: string, applicationID: string, librarySku?: string) => {
    if (!isMock && !paymentSDKDocument) return Promise.reject(new Error("Games require an initialized native document."));
    return call<void>("AppService", "LaunchGame", account, sessionID, applicationID, paymentSDKDocument ?? "", librarySku ?? null);
  },
  startCaptchaHost: async (provider: string, account: string, sessionID: string, prompt: string, ticket: string) => {
    if (!paymentSDKDocument) throw new Error("Verification requires an initialized native document.");
    return call<PaymentSDKHost>("AppService", "StartCaptchaHost", provider, account, sessionID, prompt, ticket, paymentSDKDocument);
  },
  startPaymentSDKHost: async (account: string, sessionID: string, sdk: PaymentSDK) => {
    if (!paymentSDKDocument) throw new Error("Payment SDKs require an initialized native document.");
    return call<PaymentSDKHost>("AppService", "StartPaymentSDKHost", account, sessionID, sdk, paymentSDKDocument);
  },
  stopPaymentSDKHost: (id: string) => call<void>("AppService", "StopPaymentSDKHost", id),
  configurePaymentSDKPopup: (id: string, mode: "venmo-web-login") =>
    call<void>("AppService", "ConfigurePaymentSDKPopup", id, mode),
  spellingSuggestions: (word: string) => call<string[] | null>("AppService", "SpellingSuggestions", word),
  editorClipboardKind: () => call<"" | "image" | "mixed">("AppService", "EditorClipboardKind"),
  boot: () => bootCall("Boot"),
  acknowledgeUpdate: (releaseSince: string, ignore: boolean) => bootCall("AcknowledgeUpdate", releaseSince, ignore),
  checkUpdates: () => call<UpdateStatus>("AppService", "CheckUpdates"),
  loginWithToken: (token: string, prompt = "") => call<LoginResult>("AppService", "LoginWithToken", token, prompt),
  savedAccounts: () => call<SavedAccount[]>("AppService", "SavedAccounts"),
  switchAccount: (currentId: string, targetId: string) => call<void>("AppService", "SwitchAccount", currentId, targetId),
  removeAccount: (currentId: string, targetId: string) => call<void>("AppService", "RemoveAccount", currentId, targetId),
  beginAddAccount: (currentId: string) => call<string>("AppService", "BeginAddAccount", currentId),
  cancelAddAccount: (prompt: string) => call<void>("AppService", "CancelAddAccount", prompt),
  login: (login: string, password: string, captcha: CaptchaSolution | null, prompt = "", undelete = false) =>
    call<LoginResult>("AppService", "Login", login, password, captcha, prompt, undelete),
  suspendedAccount: (request: SuspendedRequest) => call<SuspendedReply>("AppService", "SuspendedAccount", request),
  launchLink: () => call<LaunchLink | null>("AppService", "LaunchLink"),
  forgetLaunchLink: () => call<void>("AppService", "ForgetLaunchLink"),
  loginWithLink: (captcha: CaptchaSolution | null) => call<LoginResult>("AppService", "LoginWithLink", captcha),
  closeSuspendedAccount: () => call<void>("AppService", "CloseSuspendedAccount"),
  registrationOptions: () => call<RegistrationOptions>("AppService", "RegistrationOptions"),
  register: (form: Registration, captcha: CaptchaSolution | null) => call<LoginResult>("AppService", "Register", form, captcha),
  suggestUsername: (globalName: string) => call<string>("AppService", "SuggestUsername", globalName),
  checkUsername: (username: string) => call<UsernameCheck>("AppService", "CheckUsername", username),
  forgotPassword: (login: string, captcha: CaptchaSolution | null, prompt = "") =>
    call<PasswordRecovery>("AppService", "ForgotPassword", login, captcha, prompt),
  verifyLoginPhone: (phone: string, code: string, authorize: boolean, captcha: CaptchaSolution | null, prompt = "") =>
    call<PhoneProof>("AppService", "VerifyLoginPhone", phone, code, authorize, captcha, prompt),
  resendLoginPhone: (phone: string, prompt = "") => call<void>("AppService", "ResendLoginPhone", phone, prompt),
  resetPassword: (reset: PasswordReset, captcha: CaptchaSolution | null, prompt = "") =>
    call<LoginResult>("AppService", "ResetPassword", reset, captcha, prompt),
  cancelMFA: (ticket: string, prompt = "") => call<void>("AppService", "CancelMFA", ticket, prompt),
  submitMFA: (ticket: string, method: string, code: string, prompt = "", captcha: CaptchaSolution | null = null) =>
    call<LoginResult>("AppService", "SubmitMFA", ticket, method, code, prompt, captcha),
  sendMFASMS: (ticket: string, prompt: string, captcha: CaptchaSolution | null, signal: AbortSignal) =>
    cancellableCall<{ phone?: string; captcha?: DiscordError }>("AppService", "SendMFASMS", signal, ticket, prompt, captcha),
  loginWithBrowser: () => call<LoginResult>("AppService", "LoginWithBrowser"),
  cancelBrowserLogin: () => call<void>("AppService", "CancelBrowserLogin"),
  startRemoteAuth: (prompt: string, panel: string) => call<void>("AppService", "StartRemoteAuth", prompt, panel),
  cancelRemoteAuth: (prompt: string, panel: string) => call<void>("AppService", "CancelRemoteAuth", prompt, panel),
  logout: (currentId: string) => call<void>("AppService", "Logout", currentId),
  completeAccountRemoval: (accountId: string, action: "disable" | "delete") =>
    call<void>("AppService", "CompleteAccountRemoval", accountId, action),
  quit: () => call<void>("AppService", "Quit"),
  gameCandidates: (accountId: string) => call<GameCandidate[]>("AppService", "GameCandidates", accountId),
  registeredGames: (accountId: string, edit?: GameEdit) =>
    call<RegisteredGames>("AppService", "RegisteredGames", accountId, edit ?? null),
  preferences: () => call<Preferences>("AppService", "Preferences"),
  setPreferences: (preferences: Preferences) => call<void>("AppService", "SetPreferences", preferences),
  hostStatus: () => call<HostStatus>("AppService", "HostStatus"),
  openNotificationSettings: () => call<void>("AppService", "OpenNotificationSettings"),
  setPushSettings: (settings: PushSettings) => call<void>("AppService", "SetPushSettings", settings),
  allowNotifications: () => call<boolean>("AppService", "AllowNotifications"),
  notifiedChannels: (accountId: string) => call<Record<string, string> | null>("AppService", "NotifiedChannels", accountId),
  clearNotifications: (accountId: string, channelId: string) => call<void>("AppService", "ClearNotifications", accountId, channelId),
  takeNotification: (accountId: string) => call<NotificationTarget | null>("AppService", "TakeNotification", accountId),
  setTrayLabels: (open: string, quit: string) => call<void>("AppService", "SetTrayLabels", open, quit),
  setCallTray: (tray: CallTray | null) => call<void>("AppService", "SetCallTray", tray),
  spotifyState: (account: string) => call<SpotifyPlayerState>("AppService", "SpotifyState", account),
  spotifyCommand: (account: string, sessionID: string, user: string, track: string, listen: boolean) =>
    call<"" | "premium" | "device">("AppService", "SpotifyCommand", account, sessionID, user, track, listen, paymentSDKDocument ?? ""),
  stopSpotify: (account: string, automatic: boolean) => call<void>("AppService", "StopSpotify", account, automatic),
  recognizedGames: (accountId: string) => call<RecognizedGame[]>("AppService", "RecognizedGames", accountId),
  notify: (n: NotificationTarget & NotificationPreview & { flash: boolean; silent?: boolean }) =>
    call<void>("AppService", "Notify", n),
  setReleaseAlerts: (accountId: string, enabled: boolean, flash: boolean) =>
    call<void>("AppService", "SetReleaseAlerts", accountId, enabled, flash),
  setBadge: (count: number) => call<void>("AppService", "SetBadge", count),
  setCallAttention: (accountId: string, channelId: string, messageId: string | null) =>
    call<void>("AppService", "SetCallAttention", accountId, channelId, messageId ?? "0"),
  snapshot: <T = unknown>() => call<T>("AppService", "Snapshot"),
  takeDesktopLink: (accountId: string) => call<string>("AppService", "TakeDesktopLink", accountId),
  setLocation: (path: string) => call<void>("AppService", "SetLocation", path),
  setFocused: (focused: boolean) => call<void>("AppService", "SetFocused", focused),
  recordActivity: () => call<void>("AppService", "RecordActivity"),
  setWindowColor: (color: string) => call<void>("AppService", "SetWindowColor", color),
  setAppIcon: (png: string | null) => call<void>("AppService", "SetAppIcon", png),
  setViewport: (width: number, height: number) => call<void>("AppService", "SetViewport", width, height),
};

type RequestListener = (request: { method: string; path: string }) => void;
const requestListeners = new Set<RequestListener>();

export function onClientRequest(fn: RequestListener): () => void {
  requestListeners.add(fn);
  return () => { requestListeners.delete(fn); };
}

function announceRequest(method: string, path: string): void {
  if (method === "GET") return;
  for (const fn of requestListeners) fn({ method, path });
}

export const DiscordService = {
  setClipCapture: (account: string, session: string, callId: string, share: number, enabled: boolean) =>
    call<void>("DiscordService", "SetClipCapture", account, session, callId, share, enabled),
  saveLocalClip: (account: string, session: string, callId: string, share: number, input: LocalClipInput, signal: AbortSignal) =>
    cancellableCall<LocalClip>("DiscordService", "SaveLocalClip", signal, account, session, callId, share, input),
  localClips: (account: string, session: string, signal: AbortSignal) =>
    cancellableCall<LocalClip[]>("DiscordService", "LocalClips", signal, account, session),
  clipLocation: (account: string, session: string, signal: AbortSignal) =>
    cancellableCall<ClipLocation>("DiscordService", "ClipLocation", signal, account, session),
  chooseClipFolder: (account: string, session: string, signal: AbortSignal) =>
    cancellableCall<ClipLocation | null>("DiscordService", "ChooseClipFolder", signal, account, session),
  resetClipFolder: (account: string, session: string, signal: AbortSignal) =>
    cancellableCall<ClipLocation>("DiscordService", "ResetClipFolder", signal, account, session),
  readLocalClip: (account: string, session: string, id: string, revision: number, signal: AbortSignal) =>
    cancellableCall<string>("DiscordService", "ReadLocalClip", signal, account, session, id, revision),
  readClipSource: (account: string, session: string, id: string, revision: number, signal: AbortSignal) =>
    cancellableCall<ClipSourceData>("DiscordService", "ReadClipSource", signal, account, session, id, revision),
  editLocalClip: (account: string, session: string, id: string, edit: LocalClipEdit, signal: AbortSignal) =>
    cancellableCall<LocalClip>("DiscordService", "EditLocalClip", signal, account, session, id, edit),
  deleteLocalClip: (account: string, session: string, id: string, revision: number, signal: AbortSignal) =>
    cancellableCall<void>("DiscordService", "DeleteLocalClip", signal, account, session, id, revision),
  exportLocalClip: (account: string, session: string, id: string, revision: number, signal: AbortSignal) =>
    cancellableCall<boolean>("DiscordService", "ExportLocalClip", signal, account, session, id, revision),
  copyLocalClip: (account: string, session: string, id: string, revision: number, signal: AbortSignal) =>
    cancellableCall<void>("DiscordService", "CopyLocalClip", signal, account, session, id, revision),
  saveClipAudio: (account: string, session: string, id: string, revision: number, audio: string, signal: AbortSignal) =>
    cancellableCall<boolean>("DiscordService", "SaveClipAudio", signal, account, session, id, revision, audio),
  uploadBoardClip: (account: string, session: string, id: string, revision: number, signal: AbortSignal) =>
    cancellableCall<string>("DiscordService", "UploadBoardClip", signal, account, session, id, revision),
  sendClips: <T>(channelId: string, input: SendMessageInput, signal: AbortSignal) =>
    cancellableCall<APIResponse<T>>("AppService", "SendClips", signal, channelId, input, paymentSDKDocument ?? ""),
  openEmbeddedActivity: (accountId: string, sessionId: string, applicationId: string, instanceId: string) =>
    call<APIResponse<{ lease: string }>>("DiscordService", "OpenEmbeddedActivity", accountId, sessionId, applicationId, instanceId),
  waitEmbeddedActivityEnd: (accountId: string, lease: string, signal: AbortSignal) =>
    cancellableCall<void>("DiscordService", "WaitEmbeddedActivityEnd", signal, accountId, lease),
  closeEmbeddedActivity: (accountId: string, lease: string) =>
    call<APIResponse<null>>("DiscordService", "CloseEmbeddedActivity", accountId, lease),
  verifyEmbeddedActivityToken: (accountId: string, lease: string, accessToken: string, testMode: boolean, signal: AbortSignal) =>
    cancellableCall<APIResponse<EmbeddedActivityAuthorization>>("DiscordService", "VerifyEmbeddedActivityToken", signal, accountId, lease, accessToken, testMode),
  refreshBoardTicket: (account: string, lease: string, signal: AbortSignal) =>
    cancellableCall<APIResponse<{ ticket: string }>>("DiscordService", "RefreshBoardTicket", signal, account, lease),
  subscribeBoardGrants: (account: string, lease: string, event: string, enable: boolean, signal: AbortSignal) =>
    cancellableCall<string>("DiscordService", "SubscribeBoardGrants", signal, account, lease, event, enable),
  nextBoardGrant: (account: string, lease: string, signal: AbortSignal) =>
    cancellableCall<{ name: "ENTITLEMENT_CREATE" | "ENTITLEMENT_DELETE"; subscription: string; entitlement: unknown }>(
      "DiscordService", "NextBoardGrant", signal, account, lease),
  readEmbeddedActivityStore: (account: string, lease: string, skus: boolean, signal: AbortSignal) =>
    cancellableCall<APIResponse<unknown[]>>("DiscordService", "ReadEmbeddedActivityStore", signal, account, lease, skus),
  checkEmbeddedActivityPurchase: (account: string, lease: string, signal: AbortSignal) =>
    cancellableCall<void>("DiscordService", "CheckEmbeddedActivityPurchase", signal, account, lease),
  embeddedActivityReceipt: (account: string, lease: string, sku: string, ids: string[], signal: AbortSignal) =>
    cancellableCall<APIResponse<unknown[]>>("DiscordService", "EmbeddedActivityReceipt", signal, account, lease, sku, ids),
  readEmbeddedActivityQuest: (account: string, lease: string, questId: string | undefined, signal: AbortSignal) =>
    cancellableCall<APIResponse<{ quest_id: string; enrolled_at: string | null } & ({ is_enrolled: boolean } | { completed_at: string | null; external_cta_url: string }) | null>>(
      "DiscordService", "ReadEmbeddedActivityQuest", signal, account, lease, questId ?? "0"),
  uploadEmbeddedActivityImage: (accountId: string, lease: string, channelId: string, file: UploadFile, signal?: AbortSignal) =>
    cancellableCall<APIResponse<{ attachment: { url: string } }>>("DiscordService", "UploadEmbeddedActivityImage", signal, accountId, lease, channelId, file),
  previewEmbeddedActivityMoment: (account: string, lease: string, request: string, mediaUrl: string, signal: AbortSignal) =>
    cancellableCall<string>("DiscordService", "PreviewEmbeddedActivityMoment", signal, account, lease, request, mediaUrl),
  sendEmbeddedActivityMoment: (account: string, lease: string, request: string, channel: string, audience: NonNullable<GameInviteRequest["audience"]>, signal: AbortSignal) =>
    cancellableCall<APIResponse>("DiscordService", "SendEmbeddedActivityMoment", signal, account, lease, request, channel, audience),
  closeEmbeddedActivityMoment: (account: string, lease: string, request: string) =>
    call<void>("DiscordService", "CloseEmbeddedActivityMoment", account, lease, request),
  setEmbeddedActivity: (accountId: string, lease: string, activity: Record<string, unknown> | null, signal?: AbortSignal) =>
    cancellableCall<APIResponse<Record<string, unknown> | null>>("DiscordService", "SetEmbeddedActivity", signal, accountId, lease, activity),
  saveBackupCodes: (accountId: string, text: string, signal: AbortSignal) =>
    cancellableCall<boolean>("DiscordService", "SaveBackupCodes", signal, accountId, text),
  saveSound: (accountId: string, guildId: string, soundId: string) =>
    call<boolean>("DiscordService", "SaveSound", accountId, guildId, soundId),
  saveReceipt: (accountId: string, paymentId: string, address: Record<string, string> | null) =>
    call<APIResponse<boolean>>("DiscordService", "SaveReceipt", accountId, paymentId, address),
  saveAttachment: (accountId: string, channelId: string, messageId: string, attachmentId: string) =>
    call<boolean>("DiscordService", "SaveAttachment", accountId, channelId, messageId, attachmentId),
  saveAttachments: (accountId: string, channelId: string, messageId: string, attachmentIds: string[], ask: boolean) =>
    call<{ folder: string; saved: number; failed: number } | null>("DiscordService", "SaveAttachments", accountId, channelId, messageId, attachmentIds, ask),
  joinVoice: (accountId: string, channelId: string, intent: VoiceIntent, referenceId: string | null, muted: boolean, deafened: boolean) =>
    call<string>("DiscordService", "JoinVoice", accountId, channelId, intent, referenceId ?? "0", muted, deafened),
  exchangeVoice: (id: string, muted: boolean, deafened: boolean, input: VoiceInput, packets: string[], video: VideoInput | null) =>
    call<VoiceUpdate>("DiscordService", "ExchangeVoice", id, muted, deafened, input, packets, video),
  exchangeScreen: (id: string, input: ScreenInput) => call<ScreenUpdate>("DiscordService", "ExchangeScreen", id, input),
  stopSharing: (id: string, share: number) => call<void>("DiscordService", "StopSharing", id, share),
  exchangeStream: (id: string, input: StreamInput) => call<StreamUpdate>("DiscordService", "ExchangeStream", id, input),
  stopWatching: (id: string, watch: number) => call<void>("DiscordService", "StopWatching", id, watch),
  voicePrivacyCode: (id: string, verificationId: string) => call<string>("DiscordService", "VoicePrivacyCode", id, verificationId),
  voicePeers: (id: string) => call<Record<string, VoicePeer>>("DiscordService", "VoicePeers", id),
  voicePeerCode: (id: string, peer: string, key: string) => call<string>("DiscordService", "VoicePeerCode", id, peer, key),
  useVoiceKey: (accountId: string) => call<{ key: string; signature: string }>("DiscordService", "UseVoiceKey", accountId),
  forgetVoiceKey: (accountId: string) => call<void>("DiscordService", "ForgetVoiceKey", accountId),
  streamPrivacyCode: (id: string, owner: string) => call<string>("DiscordService", "StreamPrivacyCode", id, owner),
  sendVoiceSound: (id: string, sound: VoiceSound) => call<void>("DiscordService", "SendVoiceSound", id, sound),
  playEntranceSound: (id: string, source: string, soundId: string) => call<void>("DiscordService", "PlayEntranceSound", id, source, soundId),
  sendSoundboardEcho: (id: string, source: string, soundId: string) => call<void>("DiscordService", "SendSoundboardEcho", id, source, soundId),
  setVoicePriority: (enabled: boolean) => call<void>("DiscordService", "SetVoicePriority", enabled),
  usageShared: (accountId: string) => call<boolean>("DiscordService", "UsageShared", accountId),
  trackSurvey: (accountId: string, event: SurveyEvent) => call<void>("DiscordService", "TrackSurvey", accountId, event),
  leaveVoice: (id: string) => call<void>("DiscordService", "LeaveVoice", id),
  stopRinging: (accountId: string, channelId: string, messageId: string | null) =>
    call<void>("DiscordService", "StopRinging", accountId, channelId, messageId ?? "0"),
  resendVerificationEmail: (accountId: string) =>
    call<APIResponse<DiscordError>>("DiscordService", "ResendVerificationEmail", accountId),
  logoutDevices: (current: string, hashes: string[], proof?: MFAVerification, captcha?: CaptchaSolution) =>
    call<APIResponse<DiscordError>>("DiscordService", "LogoutDevices", current, hashes, proof ?? null, captcha ?? null),
  request: <T = unknown>(method: string, path: string, query?: Record<string, string[]> | null, body?: unknown) => {
    announceRequest(method, path);
    return call<APIResponse<T>>("DiscordService", "Request", method, path, query ?? null, body ?? null);
  },
  requestWithOptions: <T = unknown>(
    method: string,
    path: string,
    query: Record<string, string[]> | null,
    body: unknown,
    options: RequestOptions,
  ) => {
    announceRequest(method, path);
    return call<APIResponse<T>>("DiscordService", "RequestWithOptions", method, path, query, body ?? null, options);
  },
  fetchMessages: <T = unknown>(channelId: string, query: MessageQuery) =>
    call<APIResponse<T>>("DiscordService", "FetchMessages", channelId, query),
  sendMessage: <T = unknown>(channelId: string, input: SendMessageInput) =>
    input.checkpoint_audience ? call<APIResponse<T>>("AppService", "SendCheckpoint", channelId, input, paymentSDKDocument ?? "") :
    input.content_inventory_entry ? call<APIResponse<T>>("AppService", "SendMemberActivity", channelId, input, paymentSDKDocument ?? "") :
      call<APIResponse<T>>("DiscordService", "SendMessage", channelId, input),
  resolveInvite: <T = unknown>(code: string, inputValue: string, eventId?: string) =>
    call<APIResponse<T>>("DiscordService", "ResolveInvite", code, inputValue, eventId ?? null),
  acceptInvite: <T = unknown>(code: string, context: Record<string, unknown>, captcha?: CaptchaSolution) =>
    call<APIResponse<T>>("DiscordService", "AcceptInvite", code, context, captcha ?? null),
  sessionId: () => call<string>("DiscordService", "SessionID"),
  nonce: () => call<string>("DiscordService", "Nonce"),
  startProductFile: (account: string, session: string, guild: string, name: string, mime: string, size: number, signal?: AbortSignal) =>
    cancellableCall<string>("DiscordService", "StartProductFile", signal, account, session, guild, name, mime, size),
  writeProductFile: (id: string, offset: number, data: string, signal?: AbortSignal) =>
    cancellableCall<string>("DiscordService", "WriteProductFile", signal, id, offset, data),
  cancelProductFile: (id: string) => call<void>("DiscordService", "CancelProductFile", id),
  openAttachmentInput: (account: string, session: string, channel: string, size: number, signal: AbortSignal) =>
    cancellableCall<string>("AppService", "OpenAttachmentInput", signal, account, session, channel, size, paymentSDKDocument ?? ""),
  writeAttachmentChunk: (id: string, offset: number, data: string, signal: AbortSignal) =>
    cancellableCall<void>("AppService", "WriteAttachmentChunk", signal, id, offset, data, paymentSDKDocument ?? ""),
  cancelAttachmentInput: (id: string) => call<void>("AppService", "CancelAttachmentInput", id, paymentSDKDocument ?? ""),
  uploadAttachments: (channelId: string, files: AttachmentFile[], scope: ChannelUpload, signal: AbortSignal) =>
    cancellableCall<{ attachments?: UploadedAttachment[]; code?: number }>("AppService", "UploadAttachments", signal, channelId, { ...scope, files }, paymentSDKDocument ?? "")
      .then(({ attachments = [], code }) => {
        if (code) throw new UploadRefused(code);
        return attachments;
      }),
  uploadSticker: (accountId: string, guildId: string, input: UploadStickerInput) =>
    call<APIResponse<Sticker & DiscordError>>("DiscordService", "UploadSticker", accountId, guildId, input),
  gatewaySend: (op: number, d: unknown) => call<void>("DiscordService", "GatewaySend", op, d),
  updateUserSettings: <T = unknown>(accountId: string, patch: unknown) => call<UserSettingsResult<T>>("DiscordService", "UpdateUserSettings", accountId, patch),
  updateFrecencySettings: (accountId: string, patch: unknown) => call<void>("DiscordService", "UpdateFrecencySettings", accountId, patch),
  loadFrecencySettings: <T = unknown>(accountId: string) => call<T>("DiscordService", "LoadFrecencySettings", accountId),
};

export const ExtensionService = {
  openFolder: () => call<void>("ExtensionService", "OpenFolder"),
  list: () => call<ExtensionInfo[]>("ExtensionService", "List"),
  enable: (id: string, withDependencies: boolean) => call<void>("ExtensionService", "Enable", id, withDependencies),
  disable: (id: string) => call<string[]>("ExtensionService", "Disable", id),
  setSetting: (id: string, key: string, value: unknown) => call<void>("ExtensionService", "SetSetting", id, key, value),
  call: <T = unknown>(id: string, method: string, args?: unknown) =>
    call<T>("ExtensionService", "Call", id, method, args ?? null),
  host: <T = unknown>(id: string, method: string, params: unknown) => call<T>("ExtensionService", "Host", id, method, params),
  saveFile: (name: string, data: string) => call<boolean>("ExtensionService", "SaveFile", name, data),
  setClientOptions: (options: ClientOptions) => call<void>("ExtensionService", "SetClientOptions", options),
  endIdle: () => call<void>("ExtensionService", "EndIdle"),
  finishTool: (id: string, result: unknown, problem: string) => call<void>("ExtensionService", "FinishTool", id, result ?? null, problem),
  catalog: (refresh: boolean) => call<ExtensionCatalog>("ExtensionService", "Catalog", refresh),
  featured: () => call<string[]>("ExtensionService", "Featured"),
  flags: () => call<ExtensionFlag[]>("ExtensionService", "Flags"),
  updates: () => call<ExtensionCatalog["entries"]>("ExtensionService", "Updates"),
  install: (repo: string, id: string, acceptedPermissions: string[]) => call<void>("ExtensionService", "Install", repo, id, acceptedPermissions),
  uninstall: (id: string) => call<void>("ExtensionService", "Uninstall", id),
  reload: () => call<void>("ExtensionService", "Reload"),
};

type Unsubscribe = () => void;

export const NativeEvents = {
  onGameRPCConsent: (fn: () => void): Unsubscribe => on("app:game-rpc-consent", fn),
  onCertifiedDevices: (fn: (update: { applicationId: string; devices: CertifiedDevice[] }) => void): Unsubscribe => on("app:certified-devices", fn),
  onMissingEntitlement: (fn: (game: { applicationId: string; name: string }) => void): Unsubscribe => on("app:missing-entitlement", fn),
  onGameApplications: (fn: () => void): Unsubscribe => on("app:game-applications", fn),
  onActivityInventory: (fn: () => void): Unsubscribe => on("app:activity-inventory", fn),
  onStartupFacts: (fn: () => void): Unsubscribe => on("app:startup-facts", fn),
  onCallTray: (fn: (action: "mute" | "deafen" | "settings" | "disconnect") => void): Unsubscribe => on("app:call-tray", fn),
  onSpotify: (fn: () => void): Unsubscribe => on("app:spotify", fn),
  onDispatch: (fn: (d: GatewayDispatch) => void): Unsubscribe => on("discord:dispatch", fn),
  onConnection: (fn: (e: ConnectionEvent) => void): Unsubscribe => on("discord:connection", fn),
  onIdle: (fn: (e: DesktopIdle) => void): Unsubscribe => on("app:idle", fn),
  onStreamTools: (fn: (e: StreamTools) => void): Unsubscribe => on("app:stream-tools", fn),
  onUpdate: (fn: (s: UpdateStatus) => void): Unsubscribe => on("app:update", fn),
  onExtensionEvent: (fn: (e: ExtensionEvent) => void): Unsubscribe => on("ext:event", fn),
  onRemoteAuth: (fn: (e: RemoteAuthEvent) => void): Unsubscribe => on("auth:remote", fn),
  onNavigate: (fn: () => void): Unsubscribe => on("app:navigate", fn),
  onDesktopLink: (fn: () => void): Unsubscribe => on("app:desktop-link", fn),
  onLaunchLink: (fn: () => void): Unsubscribe => on("app:launch-link", fn),
  onOpenSettings: (fn: (e: { section: string; update?: UpdateStatus }) => void): Unsubscribe =>
    on("app:open-settings", fn),
};

export const originalURL = (url: string) => url.replace(/^\/dmedia\//, "https://");

export function proxied(url: string | null | undefined): string | undefined {
  if (url == null || url === "") return undefined;
  if (url.startsWith("/dmedia/")) return url;
  try {
    const u = new URL(url, "https://discord.com");
    if (u.protocol !== "https:") return url;
    return transport.media(u);
  } catch {
    return undefined;
  }
}
