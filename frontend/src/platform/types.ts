import type { MemberActivityEntry } from "@/discord/memberActivity";
import type { MessageReference } from "@/discord/types";

export type BootStage = "update-gate" | "login" | "connecting" | "connected";

export type PaymentSDK = "braintree" | "adyen" | "stripe";

export interface PaymentSDKHost { id: string; url: string; origin: string }

export interface GameRPCConsent {
  id: string;
  accountId: string;
  sessionId: string;
  clientId: string;
  application: { id: string; name: string; icon?: string | null; flags_new?: string; privacy_policy_url?: string | null; terms_of_service_url?: string | null };
  user: { id: string };
  scopes: string[];
  disclosures: number[];
}

export interface RPCAuthorization {
  id: string;
  accountId: string;
  sessionId: string;
  search: string;
  browser: boolean;
  answered: boolean;
}

interface GameParty {
  applicationId: string;
  partyId: string;
  activitySessionId: string;
}

export type GameInviteRequest = GameParty & { channelId: string } & (
  | { messageId: string; audience?: never }
  | { messageId?: never; audience: { type: number; guildId?: string; recipientIds?: readonly string[] } }
);

export interface ActivityMenuTarget {
  applicationId: string;
  sourceChannelId: string;
  sourceInstanceId: string;
  channelId: string;
  instanceId: string;
  audience: NonNullable<GameInviteRequest["audience"]>;
}

export interface WatchInviteRequest extends GameParty {
  channelId: string;
  audience: NonNullable<GameInviteRequest["audience"]>;
  name: string;
}

export interface SpotifyInviteRequest {
  channelId: string;
  audience: NonNullable<GameInviteRequest["audience"]>;
  syncId: string;
  activitySessionId: string;
}

export interface StreamRequest {
  channelId: string;
  userId: string;
  voiceSessionId: string;
  applicationId?: string;
  activitySessionId?: string;
  partyId?: string;
}

export interface GameJoinTarget extends GameParty {
  userId: string;
  remote?: boolean;
}

export interface GameJoinRequest {
  target: GameJoinTarget;
  destination: string;
  channelId?: string;
  messageId?: string;
}

export interface GameApplicationState {
  applicationId: string;
  connectionApplicationId?: string;
  connectionEntrypointUrl?: string;
  isLaunchable: boolean;
  isConnected: boolean;
  canAuthorizeRPC: boolean;
}

export interface InstallLocation {
  path: string;
  label?: string;
  isDefault: boolean;
}

export interface InstallLocations {
  revision: number;
  folders: InstallLocation[];
  space: ({ availableKB: number; totalKB: number } | null)[];
}

export type LocationEdit = { revision: number } & (
  | { kind: "add" }
  | { kind: "update"; index: number; label: string; isDefault: boolean }
  | { kind: "remove"; index: number }
);

export interface GameCandidate {
  id: string;
  name: string;
}

export interface RegisteredGame extends GameCandidate {
  enabled: boolean;
  lastPlayed: number;
}

export interface RegisteredGames {
  games: RegisteredGame[];
  current: string;
}

export interface RecognizedGame { id: string; gameId: string; path?: string }

export type GameEdit =
  | { kind: "add" | "rename"; id: string; name: string }
  | { kind: "detect"; id: string; enabled: boolean }
  | { kind: "remove"; id: string };

export interface BuildInfo {
  appVersion: string;
  hostVersion: string;
  releaseChannel: string;
  electronVersion: string;
  chromeVersion: string;
  clientBuildNumber: number;
  webVersionHash: string;
  nativeBuildNumber?: number;
  osVersion: string;
  osRelease: string;
  arch: string;
  appArch: string;
  extensionsDir: string;
}

export type UpdateLevel = "none" | "host-changed";

export interface AppRelease {
  version: string;
  url: string;
  direct: boolean;
}

interface DesktopModule {
  version: number;
  required: boolean;
  sha256: string;
}

interface RuntimeVersions {
  electron?: string;
  chromium?: string;
}

export interface UpdateTarget {
  hostVersion: string;
  hostSHA256?: string;
  runtime?: RuntimeVersions;
  modules?: Record<string, DesktopModule>;
  archives?: Record<string, string>;
  nativeBuildNumber?: number;
}

export interface InstalledOfficial {
  root: string;
  hostVersion: string;
  modules?: Record<string, number>;
  archives?: Record<string, string>;
  latestHostVersion: string;
  nativeBuildNumber: number;
  buildInfoVersion: string;
  releaseChannel: string;
  electronVersion: string;
  chromeVersion: string;
  problems?: string[];
}

export interface UpdateStatus {
  pinned: UpdateTarget;
  latestHost: string;
  latestHostSHA256?: string;
  latestNativeBuild?: number;
  latestModules?: Record<string, DesktopModule>;
  moduleChanges?: string[];
  archiveChanges?: string[];
  runtimeChanges?: RuntimeVersions;
  modulesOutdated: boolean;
  hostRequired: boolean;
  installed: InstalledOfficial | null;
  installedHidden?: boolean;
  checkedAt: string;
  releaseSince: string;
  hostOutdated: boolean;
  hostRepacked: boolean;
  nativeOutdated: boolean;
  localHostAhead?: boolean;
  level: UpdateLevel;
  ignored?: boolean;
  errors?: string[];
}

export interface AccountSummary {
  id: string;
  username: string;
  globalName?: string | null;
  avatar?: string | null;
  discriminator?: string;
}

export interface SavedAccount {
  id: string;
  username: string;
  discriminator: string;
  avatar: string | null;
  invalid: boolean;
}

export interface BootInfo {
  stage: BootStage;
  build: BuildInfo;
  release: AppRelease | null;
  update: UpdateStatus | null;
  account: AccountSummary | null;
  desktopNotifications: boolean;
  streamTools: StreamTools;
}

export type ConnectionState =
  | "disconnected"
  | "connecting"
  | "identifying"
  | "resuming"
  | "ready"
  | "resumed"
  | "reconnecting"
  | "logged-out";

export interface StreamTools {
  count: number;
  revision: number;
}

export interface DesktopIdle {
  idle: boolean;
  revision: number;
}

export type VoiceIntent = "join" | "start" | "startSilent" | "accept" | "stage";
export type VoiceInput = "off" | "activity" | "ptt" | "activityPriority" | "pttPriority";

export interface SurveyEvent { surveyId: string; responseId: string; action: "shown" | "dismissed" | "submitted"; score: number | null; text: string }
export interface VoiceSound {
  sound_id: string;
  source_guild_id?: string;
  emoji_id?: string;
  emoji_name?: string;
}

export interface VoiceAudio {
  userId: string;
  timestamp: number;
  opus: string;
  priority?: boolean;
}

export interface VoiceDetails {
  reset?: boolean;
  pingMs?: number;
  timedOut?: boolean;
  lossPercent?: number;
  verificationId?: string;
}

export interface CameraFrame {
  data: string;
  timestamp: number;
  key: boolean;
}

export interface VideoInput {
  camera: boolean;
  allowDrawing?: boolean;
  frame?: CameraFrame;
  sinks?: Record<string, { id: number; pixels: number }>;
}

export interface ScreenQuality {
  resolution: 720 | 1080 | 1440 | 0;
  fps: 5 | 15 | 30 | 60;
}

export interface LocalClip {
  id: string;
  revision?: number;
  title?: string;
  createdAt: number;
  durationMs: number;
  size: number;
  applicationId?: string;
  applicationName?: string;
}

export interface ClipLocation { folder: string; chosen: boolean; missing: boolean }

export type LocalClipInput = Pick<LocalClip, "durationMs" | "applicationId" | "applicationName"> & { data: string };

export interface ClipSourceData { data: string; durationMs: number; edits: string }
export interface LocalClipEdit {
  revision: number;
  title: string;
  edits?: string;
  durationMs?: number;
  data?: string;
  reset?: boolean;
}

export interface ClientOptions {
  idleAfter: number;
  stayIdle: boolean;
  accountLimit: number;
  streamUnlocked: boolean;
}

export interface ScreenProfile extends ScreenQuality {
  width: number;
  height: number;
}

export type DrawingEmoji = { unicode: string } | { id: string; animated: boolean };

export interface DrawingPoint {
  kind: 0 | 1 | 2 | 3 | 4;
  strokeId: string;
  sequence: number;
  x: number;
  y: number;
  width: number;
  height: number;
  color: number;
  end: boolean;
  outlineWhite?: boolean;
  stampSize?: number;
  stampElapsed?: number;
  emoji?: DrawingEmoji;
}

export interface DrawingEvent extends DrawingPoint { senderId: string }

export interface DrawingInput {
  epoch?: number;
  points?: DrawingPoint[];
  retry?: boolean;
}

export interface DrawingBatch {
  status: "blocked" | "connecting" | "ready" | "failed";
  epoch?: number;
  events?: DrawingEvent[];
}

export interface ScreenInput {
  share: number;
  drawing?: DrawingInput;
  previews?: boolean;
  thumbnail?: string;
  profile?: ScreenProfile;
  paused: boolean;
  frame?: CameraFrame;
  audio?: boolean;
  packets?: string[];
}

interface StreamStatus {
  details?: VoiceDetails;
  drawing?: DrawingBatch;
  phase: VoiceUpdate["phase"] | "ended" | "unsupported";
  reason?: "full" | "limited" | "failed" | "closed";
  reconnecting?: boolean;
  viewerIds?: string[];
}

export interface ScreenUpdate extends StreamStatus {
  quality: number;
  requestPreview?: boolean;
}

export interface StreamInput {
  watch: number;
  drawing?: DrawingInput;
  ownerId: string;
  sessionId: string;
  sink?: { id: number; pixels: number };
  audio: boolean;
}

export interface StreamUpdate extends StreamStatus {
  paused?: boolean;
  frames?: VoiceAudio[];
  video?: VoiceUpdate["video"];
}

export interface VoicePeer {
  key: string;
  mismatch?: boolean;
}

export interface VoiceUpdate {
  phase: "connecting" | "securing" | "connected";
  step?: "awaiting" | "authenticating" | "media" | "disconnected" | "noRoute";
  mediaSessionId?: string;
  canSpeak: boolean;
  canPriority?: boolean;
  clipsEnabled?: boolean;
  clipsMayRecord?: boolean;
  canHear: boolean;
  canShare?: boolean;
  screenPerks?: number;
  drawingAvailable?: boolean;
  requiresPTT: boolean;
  frames?: VoiceAudio[];
  details?: VoiceDetails;
  video?: {
    available: boolean;
    quality: number;
    frames?: (CameraFrame & { userId: string; sinkId: number })[];
    source?: { height: number; fps: number };
  };
}

export interface ConnectionEvent {
  state: ConnectionState;
  switching?: boolean;
  error?: string;
  fatal?: boolean;
}

export interface GatewayDispatch<T = unknown> {
  t: string;
  s: number;
  d: T;
}

export interface APIResponse<T = unknown> {
  status: number;
  body: T;
  mfaError?: boolean;
}

export interface DiscordError {
  code?: number;
  message?: string;
  errors?: unknown;
  attachments?: unknown;
  retry_after?: number;
  global?: boolean;
  payment_id?: string;
  adyen_redirect_url?: string;
  captcha_key?: string[];
  captcha_sitekey?: string;
  captcha_service?: string;
  captcha_rqdata?: string;
  captcha_rqtoken?: string;
  captcha_session_id?: string;
  should_serve_invisible?: boolean;
  user_flow?: string;
}

export interface CaptchaSolution {
  key: string;
  rqtoken?: string;
  sessionId?: string;
}

export interface RegistrationOptions {
  location: {
    consent_required?: boolean;
    country_code?: string | null;
    minimum_age?: number | null;
    promotional_email_opt_in?: { required: boolean; pre_checked: boolean } | null;
  } | null;
  experiments?: { assignments?: readonly (readonly [hash: number, variant: number | null, ...unknown[]])[] };
}

export interface LaunchLink {
  kind: "invite" | "gift" | "login";
  code: string;
  data?: unknown;
  refused?: number;
}

export interface Registration {
  email: string;
  globalName: string;
  username: string;
  password: string;
  birthday: string;
  consent: boolean;
  promotionalEmail?: boolean;
  invite?: string;
  gift?: string;
}

export interface UsernameCheck {
  taken: boolean;
  error?: string;
  retryAfter?: number;
}

export interface PasswordRecovery {
  oneTimeLogin?: boolean;
  phone?: boolean;
  captcha?: DiscordError | null;
  fieldErrors?: Record<string, string>;
  error?: string;
}

export interface PhoneProof {
  token?: string;
  captcha?: DiscordError | null;
  error?: string;
}

export interface PasswordReset {
  token: string;
  password: string;
  ticket?: string;
  method?: string;
  code?: string;
}

export interface LoginResult {
  done: boolean;
  mfa?: { ticket: string; methods: string[] } | null;
  captcha?: DiscordError | null;
  error?: string;
  fieldErrors?: Record<string, string>;
  status?: "disabled" | "deletion" | "phone" | "suspended" | "login";
  retryAfter?: number;
  userId?: string;
  requiredActions?: string[];
}

export type SuspendedRequest =
  | { action: "standing" | "methods" | "manual" }
  | { action: "review"; violationId: string; signal: number; input: string }
  | { action: "verify"; method: number; vendor: string | number }
  | { action: "check"; requestedAt: number };

export interface SuspendedReply { status: number; body?: unknown }

export interface MessageQuery {
  before?: string;
  after?: string;
  around?: string;
  limit?: number;
}

export interface UploadStickerInput {
  name: string;
  tags: string;
  description: string;
  file: { name: string; contentType: string; data: string };
  originalMD5?: string;
}

export interface UploadFile {
  name: string;
  path?: string;
  data?: string;
  contentType?: string;
  spoiler?: boolean;
  description?: string;
}

export interface AttachmentFile extends Omit<UploadFile, "path"> {
  size?: number;
}

export interface ChannelUpload {
  account_id: string;
  session_id: string;
  audience: NonNullable<GameInviteRequest["audience"]>;
  kind: "message" | "voice" | "command" | "forum";
  input?: string;
}

export interface UploadedAttachment {
  id: string;
  filename: string;
  uploaded_filename: string;
  description?: string;
  is_spoiler?: boolean;
  is_thumbnail?: boolean;
  original_content_type?: string;
  duration_secs?: number;
  waveform?: string;
}

export interface ClipDraft {
  slots: { index: number; spoiler: boolean }[];
  files: AttachmentFile[];
  input?: string;
  reply_id?: string;
  mention_reply?: boolean;
  tts?: boolean;
  scheduled_timestamp?: string;
  sticker_ids?: string[];
}

export interface SendMessageInput {
  content: string;
  nonce?: string;
  tts?: boolean;
  flags?: number;
  message_reference?: MessageReference & { message_id: string };
  allowed_mentions?: { parse?: string[]; users?: string[]; roles?: string[]; replied_user?: boolean };
  sticker_ids?: string[];
  attachments?: UploadedAttachment[];
  account_id?: string;
  session_id?: string;
  source_channel_id?: string;
  content_inventory_entry?: { unverified_content: MemberActivityEntry };
  clip_audience?: NonNullable<GameInviteRequest["audience"]>;
  local_clips?: { id: string; revision: number; title: string }[];
  checkpoint_card_type?: 0 | 1 | 2;
  checkpoint_audience?: NonNullable<GameInviteRequest["audience"]>;
  shared_client_theme?: { colors: string[]; gradient_angle: number; base_mix: number; base_theme: number };
  location?: string;
}

export interface ClipSubmission extends SendMessageInput {
  account_id: string;
  session_id: string;
  nonce: string;
  clip_audience: NonNullable<SendMessageInput["clip_audience"]>;
  local_clips: NonNullable<SendMessageInput["local_clips"]>;
  clip_draft: ClipDraft;
}

export interface PostMessageInput extends SendMessageInput {
  poll?: {
    question: { text: string };
    answers: { poll_media: { text: string; emoji?: { id?: string; name: string } } }[];
    duration: number;
    allow_multiselect: boolean;
    layout_type: number;
  };
}

export type MFAVerificationType = "totp" | "sms" | "backup" | "password" | "webauthn";

export interface MFAVerification {
  ticket: string;
  mfa_type: MFAVerificationType;
  data: string;
  captcha?: CaptchaSolution;
}

export interface MFAStepUpMethod {
  type: MFAVerificationType;
  challenge?: string;
}

export interface MFAStepUpChallenge {
  ticket: string;
  methods: MFAStepUpMethod[];
}

export interface RequestOptions {
  gameInvite?: GameParty & { account: string; session: string; guild: string; channel: string; game: string };
  creator?: { account: string; session: string; guild: string };
  context?: Record<string, unknown>;
  auditLogReason?: string;
  captcha?: CaptchaSolution;
  mfa?: MFAVerification;
}

export interface RemoteAuthUser {
  id: string;
  discriminator: string;
  avatar: string | null;
  username: string;
}

export interface RemoteAuthEvent {
  prompt?: string;
  panel: string;
  stage: "qr" | "scanned" | "done" | "cancelled" | "error";
  url?: string;
  user?: RemoteAuthUser;
}

export type ExtensionStatus = "disabled" | "stopped" | "running" | "failed" | "blocked" | "unsupported";

export interface ExtensionDependency {
  id: string;
  version?: string;
  optional?: boolean;
}

export interface ExtensionDependencyState extends ExtensionDependency {
  installed: boolean;
  enabled: boolean;
  running: boolean;
  versionMatches: boolean;
  reason?: string;
}

export type ExtensionSettingType = "bool" | "string" | "number" | "select" | "secret";

export interface ExtensionSetting {
  key: string;
  label: string;
  description?: string;
  type: ExtensionSettingType;
  default?: unknown;
  options?: { value: string; label: string }[];
  requires?: string;
}

export interface ExtensionManifest {
  api: number;
  id: string;
  name: string;
  version: string;
  description?: string;
  author?: string;
  requires?: ExtensionDependency[];
  provides?: string[];
  permissions?: string[];
  settings?: ExtensionSetting[];
  platforms?: string[];
  frontend?: string;
  styles?: string[];
  backend?: { wasm?: string; native?: string };
}

export interface ExtensionInfo {
  manifest: ExtensionManifest;
  enabled: boolean;
  status: ExtensionStatus;
  error?: string;
  dependencies: ExtensionDependencyState[];
  dependents: string[];
  settings: Record<string, unknown>;
  frontendUrl?: string;
  styleUrls?: string[];
  repo?: string;
  size: number;
}

export interface ExtensionFlag {
  repo: string;
  id?: string;
  level: "potentially-malicious" | "malicious";
  reason: string;
}

export interface CatalogEntry {
  repo: string;
  path?: string;
  description?: string;
  stars: number;
  featured: boolean;
  manifest: ExtensionManifest;
  size?: number;
  problem?: string;
}

export interface ExtensionCatalog {
  entries: CatalogEntry[];
  flags: ExtensionFlag[];
  fetchedAt: string;
  error?: string;
}

export interface ExtensionEvent<T = unknown> {
  ext: string;
  event: string;
  payload: T;
}
