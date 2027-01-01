import { ReadStateFlags, type Channel, type Message, type ReadStateEntry, type UserGuildSettings, type VoiceState } from "@/discord/types";
import type { ReviewRequest } from "@/stores/actions/applicationReview";
import type { ScheduledMessage } from "@/stores/scheduledMessages";
import type { PostMessageInput, RegisteredGames } from "../types";
import { applicationFixture, reviewFixture, type ApplicationFixture } from "./fixtures/applications";
import { DMS, RELATIONSHIPS, type RelationshipFixture } from "./fixtures/dms";
import { receivedGifts, type GiftPreview } from "./fixtures/gifts";
import { G, GUILDS, type GuildFixture } from "./fixtures/guilds";
import { accounts, U } from "./fixtures/users";
import { loungeMessages } from "./fixtures/lounge";
import { busyChannelInterval, busyChannelMessages } from "./fixtures/busyChannel";
import { gameServerShareURL } from "@/markdown/gameServers";
import { HUB_FIXTURE } from "./fixtures/guildSpace";
import { otherMessages } from "./fixtures/others";
import { userGuildSettingsFixture, userSettingsFixture } from "./fixtures/settings";
import type { ClipDrive } from "./clips";
import { saveImage } from "./media";
import { recentAvatarFixture, type MockAvatar } from "./recentAvatars";
import { roleSubscriptionMockState, type RoleSubscriptionMockState } from "./fixtures/roleSubscriptions";
import { guildSpaceMockState, type GuildSpaceMockState } from "./fixtures/guildSpace";
import { guildBoostMockState, type GuildBoostMockState } from "./fixtures/guildBoosts";
import { applyNitroScenario, mockPremiumState } from "./fixtures/nitroSubscription";
import { gameCommunityMockState, type GameCommunityMockState } from "./fixtures/gameCommunities";
import { GAME_COMMERCE_FIXTURE, gameCommerceMockState, gameCommerceWalletSource, type GameCommerceMockState } from "./fixtures/gameCommerce";
import { orbsMockState, type OrbsMockState } from "./fixtures/orbs";
import { questsMockState, type QuestsMockState } from "./fixtures/quests";
import { paymentEnrollmentMockState, paymentSourcesFixture, type PaymentEnrollmentMockState } from "./fixtures/paymentEnrollment";
import { programRewardsMockState, type ProgramRewardsMockState } from "./fixtures/programRewards";
import type { PaymentSource } from "@/views/billing/data";
import { compareIds } from "@/utils/snowflake";
import { shopMockState, type ShopMockState, wishlistCollectibles } from "./rest/shop";
import { personalServers } from "./fixtures/hosting";
import { hostingSubscriptions, type HostingSubscription } from "./rest/hostingBilling";
import type { OwnedGameServer } from "@/stores/ownedGameServers";
import { configureAccountStanding, officialInbox } from "./rest/accountStanding";
import { mockConnections } from "./rest/connections";
import { E } from "./fixtures/emoji";
import { file, reaction, Writer } from "./fixtures/kit";
import { MessageFlags } from "@/views/chat/constants";
import { squadFixture } from "./rest/squad";
import { referralFixture } from "./rest/referrals";

const steamFriendsModes = ["matches", "stacked", "inline", "truncated", "empty", "private", "limited", "failed", "reconnect", "unlinked", "saved-error"] as const;
type SteamFriendsMode = typeof steamFriendsModes[number];

export interface MockState {
  clips?: ClipDrive;
  recentAvatars: MockAvatar[];
  messages: Map<string, Message[]>;
  receivedGifts: Map<string, GiftPreview>;
  scheduledMessages: Map<string, ScheduledMessage & { create_args: PostMessageInput }>;
  dismissedMentions: Set<string>;
  channels: Map<string, Channel>;
  threadParticipants: Map<string, Set<string>>;
  refreshMemberLists: Map<string, () => void>;
  guildOf: Map<string, GuildFixture>;
  readStates: Map<string, ReadStateEntry>;
  settings: Record<string, unknown>;
  savedTheme?: { colors: string[]; base_theme: number; base_mix: number; gradient_angle: number };
  registered: RegisteredGames;
  frecency: Record<string, unknown>;
  guildSettings: UserGuildSettings[];
  relationships: RelationshipFixture[];
  steamFriends: SteamFriendsMode | undefined;
  notes: Map<string, string>;
  privateChannels: Channel[];
  privateVoice?: VoiceState;
  callRegions: WeakMap<Message, string>;
  rings: Map<string, "voice" | "video">;
  applications: ApplicationFixture;
  onboardingResponses?: string[];
  roleSubscriptions: RoleSubscriptionMockState;
  guildSpaces: GuildSpaceMockState;
  guildBoosts: GuildBoostMockState;
  squad?: ReturnType<typeof squadFixture>;
  referrals?: ReturnType<typeof referralFixture>;
  gameCommunities: GameCommunityMockState;
  gameCommerce: GameCommerceMockState;
  orbs: OrbsMockState;
  quests: QuestsMockState;
  paymentSources: PaymentSource[];
  paymentEnrollment: PaymentEnrollmentMockState;
  programRewards: ProgramRewardsMockState;
  shop: ShopMockState;
  hosting: { mode: string | null; servers: OwnedGameServer[]; maxServers: number; subscriptions: HostingSubscription[] };
  review: ReviewRequest[] | undefined;
}

const UNREAD: [() => string, number, number, number?][] = [
  [() => G.lounge.ch.general, 7, 1],
  [() => G.lounge.ch.announcements, 2, 1],
  [() => G.pixel.ch.wip, 3, 2, ReadStateFlags.LOW_IMPORTANCE],
  [() => G.rust.ch.help, 3, 2],
  [() => G.lofi.ch.general, 2, 0],
  [() => DMS.otto.id, 3, 2],
  [() => DMS.weekend.id, 2, 1],
];

function readStates(messages: Map<string, Message[]>, channels: Map<string, Channel>): Map<string, ReadStateEntry> {
  const out = new Map<string, ReadStateEntry>();
  const unread = new Map(UNREAD.map(([id, back, mentions, flags]) => [id(), { back, mentions, flags }]));
  for (const [id, msgs] of messages) {
    const c = channels.get(id);
    if (c == null || ((c.type === 11 || c.type === 12) && c.member == null)) continue;
    const u = unread.get(id);
    const ack = u != null ? msgs[msgs.length - u.back] : msgs.at(-1);
    out.set(id, {
      id,
      last_message_id: ack?.id ?? null,
      mention_count: u?.mentions ?? 0,
      last_pin_timestamp: c.last_pin_timestamp ?? "1970-01-01T00:00:00+00:00",
      flags: u?.flags ?? 0,
      last_viewed: 4073,
    });
  }
  return out;
}

function chatMessages(embeds: string | null) {
  const messages = new Map([...loungeMessages(), ...otherMessages(), ...(busyChannelInterval ? busyChannelMessages() : [])]);
  if (accounts.primary && embeds === "themes") {
    const dm = new Writer(DMS.pingu.id, null);
    dm.say(2, "pingu", "", { shared_client_theme: { colors: ["FFDB9A"], base_theme: 2, base_mix: 52, gradient_angle: 0 } });
    dm.say(1, "pingu", "", { shared_client_theme: { colors: ["5348CA", "CA48C8", "EFB4AA"], base_theme: 3, base_mix: 74, gradient_angle: 135 } });
    messages.get(dm.channelId)?.push(...dm.out);
  }
  if (accounts.primary && embeds === "servers") {
    const dm = new Writer(DMS.nova.id, null);
    const game_id = HUB_FIXTURE.gameOne;
    const server = { game_id, name: "Nova's co-op", plan_name: "Scout", sku_id: "1400000000000082150", region_name: "Frankfurt",
      ip: "192.0.2.14", port: "25565" };
    const link = gameServerShareURL(server);
    dm.say(4, "nova", gameServerShareURL({ game_id, name: "Weekend world" }));
    dm.say(3, "nova", `||${gameServerShareURL({ ...server, name: "Secret island", sku_id: "1400000000000082151" })}||`);
    dm.say(2, "nova", gameServerShareURL({ ...server, name: "Local game", ip: "world.example.org", port: null, sku_id: null }));
    dm.say(1, "nova", `Join us tonight! ${link}`);
    messages.get(dm.channelId)?.push(...dm.out);
  }
  if (accounts.primary && embeds === "collectibles") {
    const dm = new Writer(DMS.nova.id, null), room = new Writer(G.lounge.ch.general, G.lounge);
    const item = (name: string) => wishlistCollectibles.find((sku) => sku.name === name)?.id;
    const link = `https://discord.com/shop?tab=avatar-decorations#itemSkuId=${item("Amber")}`;
    messages.get(room.channelId)?.push(room.say(1, "nova", link));
    messages.get(dm.channelId)?.push(dm.say(3, "nova", `||https://discord.com/shop#itemSkuId=${item("Meteor Shower")}||`),
      dm.say(2, "nova", `https://discord.com/shop?tab=orbs#itemSkuId=${item("Dusk")}`), dm.say(1, "nova", link));
  }
  if (!accounts.primary || (embeds !== "on" && embeds !== "off")) return messages;
  const { applicationId, skuId, bundleId } = GAME_COMMERCE_FIXTURE;
  const single = `https://discord.com/shop?tab=game-shops&applicationId=${applicationId}&skuIds=${skuId}`;
  const multi = `https://discord.com/game-shop/${G.lounge.id}?skuIds=${skuId}%2C${bundleId}`;
  for (const id of [G.lounge.ch.general, G.lounge.ch.botspam]) {
    const channel = new Writer(id, G.lounge);
    channel.say(2, "nova", single);
    channel.say(1, "lena", multi);
    messages.get(id)?.push(...channel.out);
  }
  const dm = new Writer(DMS.nova.id, null);
  messages.get(dm.channelId)?.push(dm.say(1, "nova", single));
  return messages;
}

function anniversary(messages: Map<string, Message[]>, relationships: RelationshipFixture[]) {
  const dm = new Writer(DMS.nova.id, null), date = new Date();
  date.setFullYear(date.getFullYear() - 3);
  const friend = relationships.find((row) => row.user_id === DMS.nova.recipient_ids?.[0]);
  if (friend) friend.since = date.toISOString();
  messages.get(dm.channelId)?.push(dm.say(1, { id: "1", username: "Nitro Notification", bot: true, global_name: null, discriminator: "0000", avatar: "nitro" },
    "Send longer messages and upload bigger files with Nitro.", { type: 48, flags: 64 }));
}

function conversations(params: URLSearchParams, primary: boolean) {
  const guildBoosts = guildBoostMockState();
  if (primary) applyNitroScenario({ guildBoosts }, params.get("nitro"));
  const messages = chatMessages(params.get("gameShopEmbeds"));
  if (primary && params.has("officialMessages") && params.get("officialMessages") !== "empty") {
    const flags = MessageFlags.IS_GUILD_OFFICIAL;
    const news = new Writer(G.lounge.ch.announcements, G.lounge);
    const cover = "https://cdn.discordapp.com/attachments/42/43/sunset.png?width=256&height=256";
    news.say(9, "nova", "The summer gallery is here. Congratulations to everyone who finished the challenge!", {
      flags, attachments: [file("sunset.png", cover, 85482, "image/png", { width: 256, height: 256, description: "Mountain sunset" })],
    });
    news.say(19, "ada", "", { flags, poll: {
      question: { text: "Which workshop should we run next?" }, expiry: null, layout_type: 1, allow_multiselect: false,
      answers: [{ answer_id: 1, poll_media: { text: "Pixel art" } }, { answer_id: 2, poll_media: { text: "Game design" } }],
      results: { is_finalized: true, answer_counts: [{ id: 1, count: 16, me_voted: false }, { id: 2, count: 9, me_voted: false }] },
    } });
    news.say(36, "nova", "", { flags, attachments: [file("workshop-schedule.pdf", "https://cdn.discordapp.com/attachments/42/43/workshop-schedule.pdf", 60231, "application/pdf")] });
    news.say(70, "iris", "The ignored author's update", { flags });
    news.say(75, "dax", "The blocked author's update", { flags });
    news.say(90, "nova", "", { flags: flags | MessageFlags.IS_COMPONENTS_V2, components: [{ type: 17, components: [
      { type: 10, content: "**Community showcase** opens tomorrow." }, { type: 17, spoiler: true, components: [{ type: 10, content: "Not yet public" }] },
    ] }] });
    news.say(100, "ada", "New moderation guidelines\n1. Keep feedback specific.\n2. Report problems privately.\n3. Ask before posting someone else's work.", { flags });
    news.say(1500, "nova", "Last night's maintenance is complete.", { flags });
    const history = messages.get(news.channelId);
    if (history) history.push(...news.out);
    else messages.set(news.channelId, news.out);
    const room = new Writer(G.lounge.ch.general, G.lounge);
    room.say(3, "nova", "## Patch notes\nThe next update goes live this Friday.", { flags, reactions: [reaction(E.moon, 9), reaction(E.tada, 3)] });
    room.say(2, "nova", "I'll be around after the update to answer questions.");
    room.say(1, "lena", "Thanks for the heads up!");
    messages.get(room.channelId)?.push(...room.out);
  }
  const relationships = primary ? RELATIONSHIPS.map((r) => ({ ...r })) : [];
  const mode = primary ? params.get("gifts") : null;
  if (mode === "anniversary") anniversary(messages, relationships);
  const squad = squadFixture(mode, messages, guildBoosts);
  const referrals = referralFixture(mode, messages, guildBoosts);
  return { messages, relationships, guildBoosts, squad, referrals, gifts: receivedGifts(mode, messages, relationships) };
}
function savedPaymentSources(hosting: string | null) {
  const sources = paymentSourcesFixture();
  if (hosting === "payments" || hosting === "scheduled") {
    sources.push({ id: "1400000000000082230", type: 1, payment_gateway: 1, brand: "Mock Mastercard", last_4: "4444", default: false });
  }
  if (accounts.primary) sources.push(structuredClone(gameCommerceWalletSource));
  return sources;
}
function privateInboxes(params: URLSearchParams, messages: Map<string, Message[]>): Channel[] {
  if (!accounts.primary) return [];
  const inboxes = Object.values(DMS);
  if (params.has("moreRequests")) {
    const id = "1094048966246400050";
    inboxes.push({ id, type: 1, recipient_ids: [U.gus.id], is_message_request: true });
    const gus = new Writer(id, null);
    gus.say(9, "gus", "Is there still a seat at your table?");
    messages.set(id, gus.out);
  }
  const safety = params.has("safetyNotices"), family = params.get("familyNotice");
  const urgent = params.has("urgent") && params.get("urgent") !== "missing";
  if (safety || family || urgent) inboxes.push(officialInbox(messages, { safety, family, urgent }));
  return inboxes;
}

function incomingRings(mode: string | null) {
  const rings = new Map<string, "voice" | "video">();
  if (mode === "voice" || mode === "video") rings.set(DMS.lena.id, mode);
  if (mode === "all") rings.set(DMS.lena.id, "video");
  if (mode === "group" || mode === "all") rings.set(DMS.weekend.id, "voice");
  return rings;
}

export function createState(): MockState {
  for (let i = GUILDS.length - 1; i >= 0; i--) {
    const guild = GUILDS[i];
    if (!guild.key.startsWith("created-")) continue;
    saveImage(`/icons/${guild.id}/`, guild.properties.icon, null);
    GUILDS.splice(i, 1);
  }
  const params = new URLSearchParams(globalThis.location?.search);
  const mode = accounts.primary ? params.get("hosting") : null;
  const servers = personalServers(mode);
  const steamFriends = accounts.primary ? params.get("steamFriends") : null;
  const applications = applicationFixture(params);
  const guildSpaces = guildSpaceMockState();
  const { messages, relationships, guildBoosts, squad, referrals, gifts } = conversations(params, accounts.primary);
  const orbs = orbsMockState();
  const channels = new Map<string, Channel>();
  const guildOf = new Map<string, GuildFixture>();
  for (const g of GUILDS) {
    for (const c of [...g.channels, ...g.threads]) {
      channels.set(c.id, c);
      guildOf.set(c.id, g);
    }
  }
  const privateChannels = privateInboxes(params, messages);
  for (const c of privateChannels) channels.set(c.id, c);
  for (const [id, msgs] of messages) {
    msgs.sort((a, b) => compareIds(a.id, b.id));
    const c = channels.get(id);
    if (c == null) continue;
    c.last_message_id = msgs.at(-1)?.id ?? null;
    const pinned = msgs.findLast((m) => m.pinned);
    if (pinned != null && c.type !== 1 && c.type !== 3) c.last_pin_timestamp = pinned.timestamp;
  }
  const state: MockState = {
    messages,
    receivedGifts: gifts,
    recentAvatars: params.has("recentAvatars") ? recentAvatarFixture() : [],
    scheduledMessages: new Map(),
    dismissedMentions: new Set(),
    applications,
    roleSubscriptions: roleSubscriptionMockState(),
    guildSpaces,
    guildBoosts,
    squad,
    referrals,
    gameCommunities: gameCommunityMockState(),
    gameCommerce: gameCommerceMockState(orbs),
    orbs,
    quests: questsMockState(orbs, params.get("quest-hero")),
    paymentSources: params.get("credits") === "only" || mockPremiumState() ? [] : savedPaymentSources(mode),
    paymentEnrollment: paymentEnrollmentMockState(),
    programRewards: programRewardsMockState(params.get("orbs-marketing") === "1"),
    shop: shopMockState(),
    hosting: { mode, servers, maxServers: mode === "full" ? 1 : 5, subscriptions: hostingSubscriptions(servers, mode) },
    review: reviewFixture(),
    rings: incomingRings(accounts.primary ? params.get("ring") : null),
    callRegions: new WeakMap(),
    channels,
    threadParticipants: new Map(),
    refreshMemberLists: new Map(),
    guildOf,
    readStates: readStates(messages, channels),
    settings: userSettingsFixture(accounts.me.nsfw_allowed !== false),
    registered: { games: [], current: "" },
    frecency: { versions: { clientVersion: 1, dataVersion: 88 }, favoriteGifs: { gifs: {}, hideTooltip: true }, emojiFrecency: { emojis: {} } },
    guildSettings: userGuildSettingsFixture(),
    relationships,
    steamFriends: steamFriendsModes.find((mode) => mode === steamFriends),
    notes: new Map(),
    privateChannels,
  };
  mockConnections(state, params);
  const standing = accounts.primary ? params.get("standing") : null;
  if (standing) configureAccountStanding(state, accounts.me.id, standing);
  return state;
}

let current: MockState | null = null;

export function mockState(): MockState {
  current ??= createState();
  return current;
}
