import type { CurrentUser, Message, User, VoiceState } from "@/discord/types";
import type { CallState } from "@/stores/normalize";
import { expired } from "@/stores/userSettings";
import { channelActivity, liveOrbit, orbitApp } from "./fixtures/channelActivity";
import { GUILDS, officialMessages, seller, stageAgeGates, voiceMode, type GuildFixture } from "./fixtures/guilds";
import { MY_ACTIVITIES, MY_STATUS, PRESENCES, type PresenceFixture } from "./fixtures/presences";
import { ME, projectBots, U } from "./fixtures/users";
import { mockPremiumOffer, mockPremiumState } from "./fixtures/nitroSubscription";
import { squadUser } from "./rest/squad";
import type { MockState } from "./state";
import { mockConsents } from "./rest/consent";
import { projectReadStates } from "./rest/conjureProjects";
import { NOW, clone, hash } from "./util";
import { mockGuildEvents } from "./rest/events";
import { settingsProto } from "../../discord/proto";
import { currentDeviceHash } from "./rest/devices";
import { HUB_EXPERIMENT_HASH, hubGames } from "./fixtures/guildSpace";
import { gameCommerceApplication } from "./fixtures/gameCommerce";
import { murmurhash3 } from "@/utils/murmurhash";
import { mockFamilyCenter } from "./rest/familyCenter";
import { accountAgeFixture, accountCredentialsUser } from "./rest/accountCredentials";
import { accountSecurityUser } from "./rest/accountSecurity";
import { echoRollout } from "@/discord/soundEcho";
import { SESSION_ID } from "./session";

const modernNotifications = new URLSearchParams(globalThis.location?.search).get("notifications") === "modern";
const channelOptions = new URLSearchParams(globalThis.location?.search);
const loungeExperiments: number[] = [];
export const drawingMode = channelOptions.get("drawing");
if (drawingMode) loungeExperiments.push(murmurhash3("2026-11-stream-drawing-guild"));
const roomExperiment = murmurhash3("2026-06_guild_rooms");
const livingRoom = Number(channelOptions.get("livingRoom"));
if ([1, 2, 3, 4, 5].includes(livingRoom)) loungeExperiments.push(roomExperiment);
export const soundboardEchoes = channelOptions.has("echo");
if (soundboardEchoes) loungeExperiments.push(murmurhash3(echoRollout));
if (channelOptions.has("appChannel")) loungeExperiments.push(murmurhash3("2026-07-app-channels"));
if (channelOptions.has("gameInvites")) loungeExperiments.push(murmurhash3("2026-06-game-invites-channel"));
if (channelOptions.has("pinot")) {
  for (const name of ["admin", "channel-discoverable", "summary-management", "member-notice"]) loungeExperiments.push(murmurhash3(`2026-10-pinot-${name}`));
}
if (projectBots.length) loungeExperiments.push(murmurhash3("2026-07-vibegrations-guild"));
if (officialMessages) loungeExperiments.push(murmurhash3("2026-03_guild_official_messages"));

function activityInstances(g: GuildFixture) {
  if (!liveOrbit || g.key !== "lounge") return [];
  const channel = g.ch.general;
  const players = [U.nova, U.ada, U.yuki, U.juno, U.lena, U.milo, U.kai];
  if (channelActivity === "joined") players.push(ME);
  return [{
    application_id: orbitApp.id, launch_id: "810", composite_instance_id: `gc:${channel}:810`,
    location: { id: channel, kind: "gc", channel_id: channel, guild_id: g.id },
    participants: players.map((user) => ({ user_id: user.id, session_id: user.id === ME.id ? SESSION_ID : hash(`orbit:${user.id}`) })),
    content_classification: { loaded: true, data: {} },
  }];
}

function gatewayGuild(g: GuildFixture): Record<string, unknown> {
  const { roles: _roles, emojis: _emojis, channels: _channels, threads: _threads, experiments, ...properties } = g.properties;
  return {
    id: g.id,
    data_mode: "full",
    experiments: loungeExperiments.length && g.key === "lounge" ? {
      assignments: [...(experiments?.assignments ?? []), ...loungeExperiments.map(id => [id, id === roomExperiment ? livingRoom : 1])],
    } : experiments,
    version: 1765000000000,
    joined_at: g.joinedAt,
    member_count: g.memberCount,
    large: g.memberCount > 250,
    lazy: true,
    premium_subscription_count: g.properties.premium_subscription_count ?? 0,
    has_threads_subscription: true,
    properties,
    channels: g.channels,
    threads: g.threads,
    roles: g.roles,
    emojis: g.emojis,
    stickers: g.stickers,
    guild_scheduled_events: mockGuildEvents(g),
    stage_instances: [...g.stages.values()],
    activity_instances: activityInstances(g),
    voice_states: g.voiceStates,
    application_command_counts: {},
    channel_settings: {},
  };
}

const NAMED_IDS = new Set([...Object.values(U), ...projectBots].map((u) => u.id));

function presencesOf(ids: Iterable<string>): PresenceFixture[] {
  const out: PresenceFixture[] = [];
  for (const id of ids) {
    const p = PRESENCES.get(id);
    if (p != null) out.push(p);
  }
  return out;
}

function cachedMessages(messages: Map<string, Message[]>): Record<string, Message[]> {
  const out: Record<string, Message[]> = {};
  for (const [id, msgs] of messages) out[id] = msgs.slice(-20).reverse();
  return out;
}

const settingsScenarios = new URLSearchParams(globalThis.location?.search).get("settings")?.split(",") ?? [];
function passthrough(ageGates: number, requestPreview: string | null): Record<string, unknown> {
  return {
    session_id: SESSION_ID,
    session_type: "normal",
    static_client_session_id: "6f1c1f9e-3c4b-4b8e-9d7e-0f6a2b1c3d4e",
    auth_session_id_hash: currentDeviceHash,
    country_code: requestPreview === "uk" ? "GB" : seller ? "US" : "NL",
    subdivision_code: requestPreview === "uk" ? "ENG" : "NH",
    api_code_version: 1,
    consents: { personalization: { consented: false } },
    experiments: [],
    guild_experiments: [],
    apex_experiments: {},
    tutorial: null,
    game_relationships: [],
    game_invites: [],
    friend_suggestion_count: 3,
    pending_payments: new URLSearchParams(globalThis.location?.search).has("pending-payment") ?
      [{ id: "1400000000000020005", amount: 999, currency: "usd", description: "Nitro Monthly" }] : null,
    explicit_content_scan_version: 4,
    regional_feature_config: { age_gated_features: stageAgeGates | ageGates,
      ...(requestPreview && requestPreview !== "standard" && { teen_by_default_settings: 4 }) },
    disclose: [],
    user_activities: [],
    presences: [],
    broadcaster_user_ids: [],
    geo_ordered_rtc_regions: ["rotterdam", "frankfurt", "london", "madrid", "milan"],
    ad_personalization_toggles_disabled: false,
    swp_message_promotion_locked: !settingsScenarios.includes("web") && !channelOptions.has("pinot"),
    swp_message_promotion_default_opted_out: true,
    v: 9,
  };
}

export function privateCalls(s: MockState) {
  const self = s.privateVoice;
  const calls: CallState[] = [];
  const voices: VoiceState[] = [];
  for (const { id } of s.privateChannels) {
    const message = s.messages.get(id)?.findLast((m) => m.call?.ended_timestamp === null);
    if (!message?.call) continue;
    const region = s.callRegions.get(message);
    calls.push({ channel_id: id, message_id: message.id, region: region ?? "rotterdam", incoming: s.rings.has(id),
      ...(region && { region_updated: true }) });
    for (const user of message.call.participants) {
      if (user === ME.id) {
        if (self?.channel_id === id) voices.push(self);
        continue;
      }
      voices.push({
        channel_id: id, user_id: user, session_id: hash(`call:${id}:${user}`),
        self_stream: voiceMode === "private-stream" && (user === U.juno.id || user === U.lena.id),
        deaf: false, mute: false, self_deaf: false, self_mute: false, self_video: s.rings.get(id) === "video",
        suppress: false, request_to_speak_timestamp: null,
      });
    }
  }
  return { cached_calls: calls, cached_call_voice_states: voices };
}

export function desktopSession(s: MockState) {
  const prefs = s.settings.status as { status?: string; showCurrentGame?: boolean; statusExpiresAtMs?: string } | undefined;
  const status = expired(prefs?.statusExpiresAtMs) ? "online" : prefs?.status ?? MY_STATUS;
  let activities = MY_ACTIVITIES;
  if (prefs?.showCurrentGame === true && ["online", "idle", "dnd"].includes(status)) {
    const game = s.registered.games.find((g) => g.id === s.registered.current && g.enabled);
    if (voiceMode === "clips") {
      activities = [...activities, { type: 0, name: hubGames[0].name, application_id: hubGames[0].id, timestamps: { start: NOW } }];
    } else if (new URLSearchParams(globalThis.location?.search).get("profileContent") === "board-playing") {
      activities = [...activities, { type: 0, name: gameCommerceApplication.name, application_id: gameCommerceApplication.id, timestamps: { start: NOW } }];
    } else if (game) activities = [...activities, { type: 0, name: game.name, timestamps: { start: game.lastPlayed } }];
  }
  return {
    session_id: SESSION_ID,
    status,
    activities,
    hidden_activities: [],
    client_info: { client: "desktop", os: "osx", version: 0 },
    processed_at_timestamp: String(NOW),
    active: true,
  };
}

function composerAssignments(assignments: number[][], query: URLSearchParams) {
  if (query.get("chatBar") === "custom") assignments.push([murmurhash3("2026-06-chat-bar-customization"), 1, 0]);
  if (query.has("emojiPacks")) assignments.push([murmurhash3("2026-09-default-emojis"), 1, 0]);
  const pickerRedesign = query.get("pickerRedesign");
  if (pickerRedesign === "1" || pickerRedesign === "2") assignments.push([murmurhash3("2026-11-reaction-menu-redesign"), Number(pickerRedesign), 0]);
  const nitroSounds = query.get("nitroSounds");
  if (nitroSounds && /^[123]$/.test(nitroSounds)) assignments.push([murmurhash3("2026-11-nitro-default-sounds"), Number(nitroSounds), 0]);
  if (query.has("gifCategories")) assignments.push([murmurhash3("2026-10-favorite-gif-categories"), 1, 0]);
  if (query.has("soundmoji")) {
    if (query.get("soundmoji") !== "send") assignments.push([murmurhash3("2026-03-soundmoji-rendering"), 1, 0]);
    if (query.get("soundmoji") !== "view") assignments.push([murmurhash3("2026-03-soundmoji-sending"), 1, 0]);
  }
  const typing = query.get("typingStyle");
  if (typing === "editor" || typing === "new" || typing === "viewer") {
    assignments.push([murmurhash3("2026-12-custom-typing-indicator-desktop"), typing === "viewer" ? 2 : 1, 0]);
    if (typing === "new") assignments.push([murmurhash3("2026-11-cti-new-presets"), 1, 0]);
  }
  const composer = query.get("composerLength");
  if (composer === "overflow") assignments.push([murmurhash3("2026-10-composer-character-limit-overflow"), 1, 0]);
  if (composer === "refresh") assignments.push([murmurhash3("2026-12-word-count-upsell-brand-refresh"), 1, 0]);
  return composer;
}

function gameAssignments(assignments: number[][], query: URLSearchParams, hosting: string | null) {
  if (query.has("gameDiscovery")) assignments.push([murmurhash3("2026-10-game-discovery"), 1, 0]);
  if (query.get("gameInvites") === "list") assignments.push([murmurhash3("2026-12-game-invites-channels-list-view"), 1, 0]);
  if (query.has("orgInvites")) assignments.push([murmurhash3("2026-09-linked-game-org-invites-dev"), 1, 0]);
  if (query.has("mediaPip")) assignments.push([murmurhash3("2026-11-media-picture-in-picture"), 1, 0]);
  if (query.has("playbackSpeed")) assignments.push([murmurhash3("2026-10-video-player-playback-speed"), 1, 0]);
  if (query.get("gameShopEmbeds") === "on") assignments.push([murmurhash3("2026-09-multi-sku-embed-rendering"), 1, 0]);
  if (hosting) assignments.push([murmurhash3("2026-06-game-server-hosting-in-shop"), hosting === "second" ? 2 : 1, 0]);
  if (hosting === "payments" || hosting === "scheduled") assignments.push([murmurhash3("2026-10-gsh-change-payment-method"), 1, 0]);
}

function snapshotUser(s: MockState, user: CurrentUser, gifts: string | null, requestPreview: string | null) {
  if (requestPreview) return { ...user, nsfw_allowed: requestPreview === "adult", age_verification_status: requestPreview === "adult" ? 3 : 2 };
  if (gifts === "extras" || gifts === "cards" || gifts === "card-eu") {
    return { ...user, store_country: { country: gifts === "card-eu" ? "NL" : "US", set_at: "2025-01-01T00:00:00Z" } };
  }
  return s.squad ? squadUser(s.squad) : s.referrals?.user ?? user;
}

function desktopAssignments(assignments: number[][], query: URLSearchParams) {
  const recap = query.get("checkpoint");
  if (recap) {
    if (recap !== "intro") assignments.push([murmurhash3("2026-09-build-a-bear"), 1, 0]);
    if (recap === "intro" || recap === "rail") assignments.push([murmurhash3("2026-11-checkpoint-intro"), 1, 0]);
    if (recap === "images") assignments.push([murmurhash3("2026-11-build-a-bear-images"), 1, 0]);
    if (recap !== "no-cards") assignments.push([murmurhash3("2026-09-build-a-bear-cards"), 1, 0]);
  }
  if (query.get("friendsList") === "1") assignments.push([murmurhash3("2026-02-friends-list"), 1, 0]);
  if (query.has("serverMenu")) for (const name of ["2026-11-iar-guild-reporting-desktop", "2026-01-friends-in-server"]) assignments.push([murmurhash3(name), 1, 0]);
  const cleanup = query.get("accountCleanup");
  if (cleanup === "1" || cleanup === "2") assignments.push([murmurhash3("2026-12-account-popout-cleanup"), Number(cleanup), 0]);
  if (query.has("badges")) assignments.push([murmurhash3("2026-10-badges-unread-state"), 1, 0]);
  if (query.has("void")) assignments.push([murmurhash3("2026-10-orb-void"), 1, 0]);
  if (query.has("hideBadgesMenu")) assignments.push([murmurhash3("2026-12-account-popout-hide-badges-menu-item"), 1, 0]);
  const friendsSidebar = query.get("friendsSidebar");
  if (friendsSidebar === "1" || friendsSidebar === "2") assignments.push([murmurhash3("2026-09-friends-sidebar"), Number(friendsSidebar), 0]);
  if (query.has("gameMode")) assignments.push([murmurhash3("2026-08-game-mode"), 1, 0]);
  const settingsGates: Record<string, readonly [string, number]> = {
    refresh: ["2026-11-subscription-management-settings-brand-refresh", 1], clips: ["2026-09-autoclips", 1], web: ["2026-10-pinot-member", 1],
    xbox: ["2026-03-croissant", 1], topics: ["2026-08-ad-topic-opt-out-client", 2],
  };
  for (const name of settingsScenarios) {
    const gate = settingsGates[name];
    if (gate) assignments.push([murmurhash3(gate[0]), gate[1], 0]);
  }
  if (query.get("survey") === "card") assignments.push([murmurhash3("2026-11-cuj-survey-card"), 1, 0]);
  if (query.has("pinot")) assignments.push([murmurhash3("2026-10-pinot-member"), 1, 0]);
  if (query.has("discordLabs")) assignments.push([murmurhash3("2026-11-discord-labs"), 1, 0]);
  if (query.has("customCursors")) assignments.push([murmurhash3("2025-10-collectibles-custom-cursors"), 1, 0]);
  if (query.has("hdr")) assignments.push([murmurhash3("2025-12-hdr-accessibility-setting"), 1, 0]);
  if (query.has("soundWheel")) assignments.push([murmurhash3("2026-05-global-soundboard-wheel-popout"), 1, 0]);
  const notificationCenter = query.get("notificationCenter");
  if (notificationCenter && /^[123]$/.test(notificationCenter)) assignments.push([murmurhash3("2026-04-desktop-notification-center"), Number(notificationCenter), 0]);
  const tabs = query.get("tabs");
  if (tabs === "picker" || tabs === "friends") assignments.push([murmurhash3("2026-12-desktop-channel-tabs"), tabs === "picker" ? 1 : 2, 0]);
}

function ageAssignments(assignments: number[][], query: URLSearchParams, rollout: boolean) {
  const appeal = query.get("ageGate") === "server-appeal";
  if (rollout || appeal) assignments.push([murmurhash3("2026-08-tiny-bronco"), 1, 0]);
  if (appeal) assignments.push([murmurhash3("2025-09-server-nsfw-level"), 1, 0]);
  const mode = query.get("ageGate");
  if (mode?.startsWith("review-")) assignments.push([murmurhash3("2026-07-manual-age-assurance-fallback"), 1, 0]);
  if (mode === "cooldown") assignments.push([murmurhash3("2026-12-age-verification-rate-limit-ux"), 1, 0]);
  if (mode === "incode") assignments.push([murmurhash3("2026-06-age-verification-incode"), 1, 0]);
}

export function buildSnapshot(s: MockState): Record<string, unknown> {
  const users: User[] = Object.values(U).filter((u) => u.id !== ME.id);
  users.push(...projectBots);
  const friendIds = s.relationships.filter((r) => r.type === 1).map((r) => r.user_id);
  const assignments = [
    [HUB_EXPERIMENT_HASH, 0, 8],
    [murmurhash3("2026-09-game-profiles-v3-communities-tab"), 1, 0],
    [murmurhash3("2026-07-orbchievements"), 1, 0],
    [murmurhash3("2026-02-gift-cards"), 1, 0],
  ];
  for (const id of loungeExperiments) assignments.push([id, 0, 8]);
  if (s.programRewards.marketingEnabled) assignments.push([murmurhash3("2026-04-quests-premium-orb-multiplier-marketing"), 1, 0]);
  if (s.steamFriends) assignments.push([murmurhash3("2026-12-steam-friend-matching-desktop"), s.steamFriends === "stacked" ? 2 : s.steamFriends === "inline" ? 3 : 1, 0]);
  const age = accountAgeFixture();
  const query = new URLSearchParams(globalThis.location?.search);
  const ageGates = age ? 64 | (age.rollout ? 512 : 0) : query.has("ageGate") ? 6 : 0;
  ageAssignments(assignments, query, !!age?.rollout);
  const gifts = query.get("gifts");
  if (query.get("familyCenter") === "activity") assignments.push([murmurhash3("2026-12-family-center-subscription-parental-consent"), 1, 0]);
  if (query.get("familyCenter")?.startsWith("locked")) assignments.push([murmurhash3("2026-11-family-center-parent-age-assurance"), 1, 0]);
  if (query.has("familyWarning")) assignments.push([murmurhash3("2026-07-parental-consent-warning-fetch"), 1, 0]);
  desktopAssignments(assignments, query);
  if (query.has("autoClips")) assignments.push([murmurhash3("2026-09-autoclips"), 2, 0]);
  if (voiceMode === "clips") assignments.push([murmurhash3("2026-07-clips-on-profile-setter"), 1, 0]);
  gameAssignments(assignments, query, s.hosting.mode);
  if (query.has("bulkActions")) assignments.push([murmurhash3("2026-10-guild-bulk-role-actions"), 1, 1]);
  if (query.get("linkedGame")) assignments.push([murmurhash3("2026-09-linked-guilds"), 0, 8]);
  if (query.get("serverOnboarding") === "connections") assignments.push([murmurhash3("2026-12-community-account-link-onboarding"), 0, 8]);
  const composer = composerAssignments(assignments, query);
  const content = query.get("profileContent");
  if (content === "board-clips") assignments.push([murmurhash3("2026-07-clips-on-profile-viewer"), 1, 0]);
  if (content && content !== "no-experiment") {
    const bucket = content === "control" ? 0 : 1;
    assignments.push([murmurhash3("2026-12-profile-widget-read-state"), bucket, 0],
      [murmurhash3("2026-10-profile-read-state"), bucket, 0], [murmurhash3("2026-11-wishlist-countdown"), 2, 0]);
  }
  const security = accountSecurityUser(s);
  const requestPreview = query.get("requestPreview");
  const user = security ?? (age ? accountCredentialsUser(s) : composer === "free" || composer === "refresh" || composer === "overflow" || query.get("credits") === "only" || mockPremiumOffer()
    ? { ...ME, premium: false, premium_type: 0 } : { ...ME, premium_state: mockPremiumState() ?? ME.premium_state });
  const banner = query.get("nitroBanner");
  if (banner === "1" || banner === "2") assignments.push([murmurhash3("2026-12-mana-global-banner-promotion"), Number(banner), 0]);
  if (query.get("nitro") === "giftending") assignments.push([murmurhash3("2026-12-gift-nitro-expiration-winback"), 1, 0]);
  if (gifts === "chat-gift-back") assignments.push([murmurhash3("2026-10-dm-gift-back-button"), 1, 0]);
  if (gifts === "extras") assignments.push([murmurhash3("2026-10-gift-cards-in-app-marketing"), 1, 0]);
  if (gifts === "blocked") assignments.push([murmurhash3("2026-03-block-purchases"), 1, 0]);
  if (gifts === "trial-remind" || gifts === "trial-discount") assignments.push([murmurhash3("2026-10-nitro-settings-marketing-page-refresh"), 1, 0]);
  if (gifts === "trial-orbs" || gifts === "trial-spend" || gifts === "trial-discount") {
    assignments.push([murmurhash3("2026-07-premium-referral-incentives"), gifts === "trial-discount" ? 4 : gifts === "trial-orbs" ? 3 : 1, 0]);
  }
  return clone({
    ...passthrough(ageGates, requestPreview),
    ...((query.has("gameDiscovery") || gifts === "anniversary") && { consents: mockConsents(s) }),
    auth: { authenticator_types: security?.authenticator_types ?? [2] },
    required_action: query.get("requiredAction"),
    ...(query.has("tutorial") && { tutorial: { indicators_suppressed: false, indicators_confirmed: [] } }),
    linked_users: mockFamilyCenter(s).links,
    user: snapshotUser(s, user, gifts, requestPreview),
    users,
    apex_experiments: { assignments: { 1: { [ME.id]: { assignments } } } },
    guilds: GUILDS.map(gatewayGuild),
    guild_join_requests: [...s.applications.requests.values()],
    merged_members: GUILDS.map((g) => g.members.filter((m) => m.user_id != null && NAMED_IDS.has(m.user_id))),
    merged_presences: {
      friends: presencesOf(friendIds),
      guilds: GUILDS.map((g) => presencesOf(g.members.flatMap((m) => (m.user_id != null && NAMED_IDS.has(m.user_id) && !friendIds.includes(m.user_id) ? [m.user_id] : [])))),
    },
    private_channels: s.privateChannels,
    relationships: s.relationships,
    read_state: { entries: [...s.readStates.values(), ...projectReadStates(s)], partial: false, version: 53 },
    user_guild_settings: { entries: s.guildSettings, partial: false, version: 3 },
    user_settings: s.settings,
    user_settings_proto: settingsProto(s.settings),
    frecency_settings: null,
    notification_settings: { flags: modernNotifications ? 48 : 32 },
    sessions: [desktopSession(s)],
    cached_messages: cachedMessages(s.messages),
    ...privateCalls(s),
  });
}
