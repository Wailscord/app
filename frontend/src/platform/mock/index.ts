import type { Transport } from "../native";
import { activeAccount, appCall } from "./app";
import { previewAskToStream, voiceCall } from "./voice";
import { clipCall } from "./clips";
import { on } from "./emitter";
import { extensionCall } from "./extensions";
import { gatewaySend, startSimulation, stopSimulation } from "./gateway";
import { queryOf, sendMessage, updateSettings } from "./discord";
import type { CaptchaSolution, LaunchLink, MessageQuery, MFAVerification, RequestOptions, SendMessageInput } from "../types";
import { messageRoutes } from "./rest/messages";
import { searchRoutes } from "./rest/search";
import { peopleRoutes } from "./rest/people";
import { threadRoutes } from "./rest/threads";
import { activityRoutes } from "./rest/activity";
import { billingRoutes } from "./rest/billing";
import { hostingRoutes } from "./rest/hosting";
import { hostingBillingRoutes } from "./rest/hostingBilling";
import { giftExtraRoutes } from "./rest/giftExtras";
import { profileBadgeRoutes } from "./rest/profileBadges";
import { giftPromotionRoutes } from "./rest/giftPromotions";
import { giftRedemptionRoutes, previewGift } from "./rest/giftRedemption";
import { nitroGiftPurchase } from "./rest/purchasedGifts";
import { reportRoutes } from "./rest/reports";
import { roleSubscriptionRoutes } from "./rest/roleSubscriptions";
import { serverCreatorRoutes } from "./rest/serverCreator";
import { serverCreatorBasicRoutes } from "./rest/serverCreatorBasic";
import { serverCreatorTiersRoutes } from "./rest/serverCreatorTiers";
import { serverCreatorProductsRoutes } from "./rest/serverCreatorProducts";
import { serverCreatorPaymentsRoutes } from "./rest/serverCreatorPayments";
import { guildSpaceRoutes } from "./rest/guildSpace";
import { gameCommunityRoutes } from "./rest/gameCommunities";
import { applicationTestModeRoutes, gameCommerceRoutes } from "./rest/gameCommerce";
import { orbsRoutes } from "./rest/orbs";
import { questRoutes } from "./rest/quests";
import { paymentEnrollmentRoutes } from "./rest/paymentEnrollment";
import { consoleConnectionRoutes } from "./rest/consoleConnections";
import { gameApplicationRoutes } from "./gameApplications";
import { appDirectoryRoutes } from "./rest/appDirectory";
import { oauthRoutes } from "./rest/oauth";
import { webPresenceRoutes } from "./rest/webPresence";
import { storeCardRoutes } from "./rest/storeCards";
import { organizationInviteRoutes } from "./rest/organizationInvites";
import { serverLinkedGameRoutes } from "./rest/serverLinkedGame";
import { serverOnboardingGuideRoutes } from "./rest/serverOnboardingGuide";
import { serverOnboardingRoutes } from "./rest/serverOnboarding";
import { creatorIntegrationRoutes } from "./rest/creatorIntegrations";
import { guildIntegrationRoutes } from "./rest/guildIntegrations";
import { guildWebhookRoutes } from "./rest/guildWebhooks";
import { channelCommerceRoutes } from "./rest/channelCommerce";
import { integrationCommandRoutes } from "./rest/integrationCommands";
import { programRewardsRoutes } from "./rest/programRewards";
import { guildBoostManagementRoutes } from "./rest/guildBoostManagement";
import { guildBoostRoutes } from "./rest/guildBoosts";
import { nitroSubscriptionRoutes } from "./rest/nitroSubscription";
import { guildBoostConfigurationRoutes } from "./rest/guildBoostConfiguration";
import { consoleRoutes } from "./console";
import { connectionRoutes } from "./rest/connections";
import { consentRoutes, mockConsents } from "./rest/consent";
import { emailSettingsRoutes } from "./rest/emailSettings";
import { familyCenterRoutes } from "./rest/familyCenter";
import { currentDeviceHash, deviceMFATicketIssued, deviceRoutes } from "./rest/devices";
import { savedMessageRoutes } from "./rest/savedMessages";
import { scheduledMessageRoutes } from "./rest/scheduledMessages";
import { shopRoutes } from "./rest/shop";
import { expressionRoutes } from "./rest/expression";
import { eventRoutes } from "./rest/events";
import { stageRoutes } from "./rest/stage";
import { livingRoomRoutes } from "./rest/livingRoom";
import { guildRoutes } from "./rest/guilds";
import { studentHubRoutes } from "./rest/studentHubs";
import { mockSoundboard } from "./rest/guildSoundboard";
import { GUILDS } from "./fixtures/guilds";
import { expressionPermissions } from "./permissions";
import { guideRoutes } from "./rest/guide";
import { surveyRoutes } from "./rest/surveys";
import { onboardingRoutes } from "./rest/onboarding";
import { linkedRolesRoutes } from "./rest/linkedRoles";
import { followChannelRoutes } from "./rest/followChannel";
import { screeningRoutes } from "./rest/memberScreening";
import { autoModRoutes } from "./rest/autoMod";
import { channelOrderRoute } from "./rest/channelOrder";
import { generatedInviteRoutes, inviteRoutes } from "./rest/invites";
import { media } from "./media";
import { SESSION_ID } from "./session";
import { type Req, type Route, isRecord, fail, findMessage } from "./rest/core";
import { mockState } from "./state";
import { ME } from "./fixtures/users";
import { createNonce } from "@/utils/snowflake";
import { accountCredentialsUser, accountCredentialsMFATicketIssued, accountCredentialsRoutes } from "./rest/accountCredentials";
import { accountSecurityRoutes } from "./rest/accountSecurity";
import { safetyFlowRoutes } from "./rest/safetyFlow";
import { accountStandingRoutes } from "./rest/accountStanding";
import { getCurrentUserId } from "@/stores/user";
import { mfaSMSRoutes } from "./rest/mfa";

const routes: Route[] = [
  ...nitroSubscriptionRoutes,
  ...applicationTestModeRoutes, ...serverLinkedGameRoutes, ...organizationInviteRoutes, ...storeCardRoutes, ...webPresenceRoutes, ...serverOnboardingGuideRoutes, ...serverOnboardingRoutes, ...oauthRoutes, ...appDirectoryRoutes,
  ...serverCreatorRoutes, ...serverCreatorBasicRoutes, ...serverCreatorTiersRoutes, ...serverCreatorProductsRoutes, ...serverCreatorPaymentsRoutes,
  ...channelCommerceRoutes, ...creatorIntegrationRoutes, ...guildIntegrationRoutes, ...guildWebhookRoutes, ...integrationCommandRoutes,
  ...mfaSMSRoutes(accountCredentialsUser, (state, ticket) => accountCredentialsMFATicketIssued(state, ticket) || deviceMFATicketIssued(state, ticket)),
  ...accountSecurityRoutes, ...accountCredentialsRoutes, ...accountStandingRoutes, ...safetyFlowRoutes,
  ...giftPromotionRoutes, ...profileBadgeRoutes, ...giftExtraRoutes, ...giftRedemptionRoutes,
  ...reportRoutes,
  ...familyCenterRoutes, ...emailSettingsRoutes, ...gameApplicationRoutes, ...consoleConnectionRoutes, ...paymentEnrollmentRoutes, ...programRewardsRoutes, ...orbsRoutes, ...questRoutes, ...gameCommunityRoutes, ...gameCommerceRoutes,
  ...hostingRoutes, ...hostingBillingRoutes,
  ...activityRoutes, ...billingRoutes, ...guildBoostManagementRoutes, ...guildBoostRoutes, ...guildBoostConfigurationRoutes, ...roleSubscriptionRoutes, ...guildSpaceRoutes, ...connectionRoutes, ...consoleRoutes, ...consentRoutes, ...deviceRoutes,
  ...savedMessageRoutes, ...scheduledMessageRoutes, ...shopRoutes, ...expressionRoutes, ...generatedInviteRoutes, ...guideRoutes, ...surveyRoutes, ...onboardingRoutes,
  ...linkedRolesRoutes, ...followChannelRoutes, ...screeningRoutes, ...autoModRoutes, ...studentHubRoutes, ...guildRoutes, channelOrderRoute,
  ...livingRoomRoutes, ...stageRoutes, ...eventRoutes, ...messageRoutes, ...searchRoutes, ...peopleRoutes, ...threadRoutes, ...inviteRoutes,
];

export function request(method: string, path: string, query: Record<string, string[]> | null, body: unknown, options?: RequestOptions) {
  const s = mockState();
  const url = new URL(path, "https://discord.com/api/v9/");
  const pathname = url.pathname.replace(/^\/api\/v\d+/, "");
  const qs = query != null ? structuredClone(query) : {};
  if (/^\/(?:safety-hub|reporting|family-center|age-verification|users\/@me\/(?:age-verification|parental-consent|linked-users))(?:\/|$)/.test(pathname) ||
    pathname.startsWith("/guilds/automations/email-domain-lookup") || pathname === "/hub-waitlist/signup" ||
    pathname.startsWith("/connections/") || pathname.startsWith("/users/@me/mfa/") || pathname === "/auth/verify/view-backup-codes-challenge" ||
    pathname.startsWith("/referrals/") || pathname.startsWith("/users/@me/referrals/") ||
    nitroGiftPurchase.test(pathname) ||
    method === "POST" && (pathname === "/users/@me/billing/subscriptions" || pathname === "/users/@me/billing/subscriptions/preview") ||
    pathname.startsWith("/users/@me/game-server") ||
    pathname.startsWith("/users/@me/premium-group/") || /^\/users\/@me\/billing\/subscriptions\/\d+\/(?:eligible-users|invites|members)(?:\/|$)/.test(pathname) ||
    /^\/users\/[^/]+\/sessions\/[^/]+\/activities\//.test(pathname) ||
    /^(?:\/users\/@me)?\/(?:entitlements\/gift(?:s|-codes)|billing\/gift-card|outbound-promotions)(?:\/|$)/.test(pathname)) {
    if (!activeAccount(getCurrentUserId() ?? ME.id)) return fail(403, 50001, "Missing Access");
  } else {
  }
  for (const [k, v] of url.searchParams) (qs[k] ??= []).push(v);
  for (const route of routes) {
    if (method.toUpperCase() !== route.method) continue;
    const match = route.pattern.exec(pathname);
    if (match == null) continue;
    const req: Req = {
      method, path: pathname, params: match.slice(1), query: qs,
      body: isRecord(body) ? body : {}, items: Array.isArray(body) ? body : undefined,
      auditLogReason: options?.auditLogReason,
      gameInvite: options?.gameInvite,
      context: options?.context,
      captcha: options?.captcha,
      mfa: options?.mfa,
    };
    if (route.matches && !route.matches(req, s)) continue;
    return structuredClone(route.handler(req, s));
  }
  return fail(404, 0, `Mock route not implemented: ${method} ${pathname}`);
}

function logoutDevices([current, hashes, proof, captcha]: unknown[]) {
  if (current !== currentDeviceHash) return fail(400, 50035, "Device list is out of date.");
  return request("POST", "/auth/sessions/logout", null, { session_id_hashes: hashes }, {
    mfa: proof == null ? undefined : proof as MFAVerification,
    captcha: captcha == null ? undefined : captcha as CaptchaSolution,
  });
}

function requestInvite(method: "ResolveInvite" | "AcceptInvite", args: unknown[]) {
  const path = `/invites/${encodeURIComponent(String(args[0]))}`;
  if (method === "ResolveInvite") {
    const query: Record<string, string[]> = {
      inputValue: [String(args[1])], with_counts: ["true"], with_expiration: ["true"],
      with_permissions: ["true"], with_guild_experiments: ["true"],
    };
    if (args[2] != null) {
      const eventId = args[2];
      if (typeof eventId !== "string" || !/^[0-9]+$/.test(eventId) || BigInt(eventId) === 0n || BigInt(eventId) > 18446744073709551615n) {
        throw new Error("invalid scheduled event ID");
      }
      query.guild_scheduled_event_id = [BigInt(eventId).toString()];
    }
    return request("GET", path, query, null);
  }
  return request("POST", path, null, { session_id: SESSION_ID }, {
    context: args[1] as Record<string, unknown>, captcha: args[2] == null ? undefined : args[2] as CaptchaSolution,
  });
}

async function launchLink(path: string): Promise<LaunchLink | null> {
  if (path === "/login/one-time") return { kind: "login", code: "" };
  const match = /^\/(invite|gifts)\/([\w-]+)$/.exec(path);
  if (!match) return null;
  const link = { kind: match[1] === "invite" ? "invite" : "gift", code: match[2] } as const;
  const { status, body } = link.kind === "invite" ? await requestInvite("ResolveInvite", [link.code, link.code])
    : previewGift(mockState(), link.code);
  return status < 400 ? { ...link, data: body } : { ...link, refused: status };
}

function downloadAttachment([account, channel, message, id]: unknown[]) {
  const parent = findMessage(mockState(), String(channel), String(message));
  const file = parent?.attachments.find((a) => a.id === id);
  if (account !== ME.id || !file) throw new Error("Attachment no longer available.");
  const link = document.createElement("a");
  link.href = file.url.startsWith("data:") ? file.url : media(new URL(file.url));
  link.download = file.filename;
  link.click();
}

const liveActivityMethods: Record<string, true> = {
  OpenEmbeddedActivity: true, CloseEmbeddedActivity: true, WaitEmbeddedActivityEnd: true,
  VerifyEmbeddedActivityToken: true, UploadEmbeddedActivityImage: true, SetEmbeddedActivity: true,
  RefreshBoardTicket: true, ReadEmbeddedActivityQuest: true, ReadEmbeddedActivityStore: true, EmbeddedActivityReceipt: true,
  PreviewEmbeddedActivityMoment: true, SendEmbeddedActivityMoment: true, CloseEmbeddedActivityMoment: true,
};

const voiceMethods: Record<string, true> = {
  JoinVoice: true, VoicePrivacyCode: true, VoicePeers: true, VoicePeerCode: true, UseVoiceKey: true, ForgetVoiceKey: true, StreamPrivacyCode: true, SendVoiceSound: true, PlayEntranceSound: true, ExchangeVoice: true, LeaveVoice: true, SetVoicePriority: true,
  SendSoundboardEcho: true,
  ExchangeStream: true, StopWatching: true, ExchangeScreen: true, StopSharing: true,
};

function saveBackupCodes([account, text]: unknown[]) {
  if (!activeAccount(account) || typeof text !== "string") throw new Error("Backup codes unavailable.");
  const link = document.createElement("a");
  const url = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }));
  link.href = url;
  link.download = "discord_backup_codes.txt";
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
  return true;
}

function saveSound([account, guildId, id]: unknown[]) {
  const guild = GUILDS.find((g) => g.id === guildId);
  const entry = mockSoundboard(mockState()).get(String(id));
  if (account !== ME.id || !guild || !entry || entry.sound.guild_id !== guildId) throw new Error("Sound no longer available.");
  const { create, manage } = expressionPermissions(guild);
  if (!create && !manage) throw new Error("Missing Permissions");
  const link = document.createElement("a");
  link.href = media(new URL(`https://cdn.discordapp.com/soundboard-sounds/${id}`));
  link.download = `${id}.${entry.audio ? "ogg" : "wav"}`;
  link.click();
  return true;
}

function saveReceipt([account, payment]: unknown[]) {
  if (account !== ME.id) return fail(401, 0, "401: Unauthorized");
  const link = document.createElement("a");
  link.href = "data:application/pdf;base64,JVBERi0xLjcK";
  link.download = `receipt_${payment}.pdf`;
  link.click();
  return { status: 200, body: true };
}

function stopRinging([account, channel, message]: unknown[]) {
  const state = mockState();
  const active = state.messages.get(String(channel))?.findLast((m) => m.call?.ended_timestamp === null);
  if (account !== ME.id || !active || active.id !== message || !state.rings.has(active.channel_id)) {
    throw new Error("Call is no longer ringing.");
  }
  request("POST", `/channels/${active.channel_id}/call/stop-ringing`, null, {});
}

function discordCall(method: string, args: unknown[]) {
  if (Object.hasOwn(liveActivityMethods, method)) return fail(403, 50013, "Embedded activities require a live authorized session.");
  if (method === "CheckEmbeddedActivityPurchase" || method === "SubscribeBoardGrants" || method === "NextBoardGrant")
    throw new Error("Embedded activities require a live authorized session.");
  if (Object.hasOwn(voiceMethods, method)) return voiceCall(method, args);
  switch (method) {
    case "SaveBackupCodes": return saveBackupCodes(args);
    case "SaveSound": return saveSound(args);
    case "UsageShared": return mockConsents(mockState()).usage_statistics.consented;
    case "TrackSurvey": return;
    case "SaveReceipt": return saveReceipt(args);
    case "SaveAttachment": return downloadAttachment(args);
    case "ClipLocation": case "ChooseClipFolder": case "ResetClipFolder":
    case "SetClipCapture": case "SaveLocalClip": case "LocalClips": case "ReadLocalClip": case "ReadClipSource": case "EditLocalClip":
    case "ExportLocalClip": case "DeleteLocalClip": case "UploadBoardClip": return clipCall(method, args);
    case "SaveAttachments": {
      const [account, channel, message, ids] = args;
      if (!Array.isArray(ids)) throw new Error("Attachments missing.");
      for (const id of ids) downloadAttachment([account, channel, message, id]);
      return { folder: "Downloads", saved: ids.length, failed: 0 };
    }
    case "StopRinging": return stopRinging(args);
    case "ResendVerificationEmail":
      if (!activeAccount(args[0])) return fail(403, 50001, "The current account changed.");
      return request("POST", "/auth/verify/resend", null, null);
    case "LogoutDevices": return logoutDevices(args);
    case "Request":
    case "RequestWithOptions": return request(String(args[0]), String(args[1]), args[2] as Record<string, string[]> | null, args[3], args[4] as RequestOptions | undefined);
    case "FetchMessages": return request("GET", `/channels/${String(args[0])}/messages`, queryOf(args[1] as MessageQuery), null);
    case "SendMessage": return sendMessage(String(args[0]), args[1] as SendMessageInput);
    case "UploadSticker":
      if (args[0] !== ME.id) return fail(403, 50001, "Missing Access");
      return request("POST", `/guilds/${String(args[1])}/stickers`, null, args[2]);
    case "UpdateUserSettings":
    case "UpdateFrecencySettings":
    case "LoadFrecencySettings":
      if (args[0] !== ME.id) throw new Error("The current account changed.");
      if (method === "LoadFrecencySettings") return structuredClone(mockState().frecency);
      updateSettings(args[1] as Record<string, unknown>, method === "UpdateUserSettings" ? 1 : 2);
      return method === "UpdateUserSettings" ? { settings: structuredClone(mockState().settings) } : undefined;
    case "GatewaySend": gatewaySend(Number(args[0]), args[1]); return undefined;
    case "Nonce": return createNonce();
    case "SessionID": return SESSION_ID;
    case "ResolveInvite":
    case "AcceptInvite": return requestInvite(method, args);
    default: throw new Error(`Unknown mock DiscordService method: ${method}`);
  }
}

export const mockTransport: Transport = {
  async call(service, method, args) {
    if (service === "AppService") {
      if (method === "Boot" || method === "Login" || method === "LoginWithToken" || method === "SubmitMFA") startSimulation();
      if (method === "LaunchLink") return launchLink(String(appCall(method, args)));
      const result = method === "AskToStream" ? previewAskToStream(args) : appCall(method, args);
      if (method === "Logout" || method === "Quit" || method === "CompleteAccountRemoval" || (method === "RemoveAccount" && args[0] === args[1])) stopSimulation();
      return result;
    }
    if (service === "ExtensionService") return extensionCall(method, args, request);
    if (service === "DiscordService") return discordCall(method, args);
    throw new Error(`Unknown mock service: ${service}`);
  },
  on,
  media,
};
