import type { AccountStanding, AppealSignal, EvidenceAttachment, FlaggedMessage, Violation } from "@/discord/accountStanding";
import { safeURL } from "@/utils/externalURL";
import { compareIds, snowflake, timestampFromId } from "@/utils/snowflake";
import { useLurkingStore } from "../lurking";
import { useUserStore } from "../user";
import { api, DiscordAPIError } from "./messages";
import { suspendedRequest } from "./suspendedAccount";

const appealWindow = 182 * 86_400_000;

export function appealRoute(standing: AccountStanding, violation: Violation, now = Date.now()) {
  const coppa = violation.is_coppa;
  if (coppa && standing.manual_review_decided_underage) return "underage";
  if (coppa && standing.appeal_eligibility.includes(4)) return "age";
  if (violation.appeal_status != null) return "appealed";
  const ageEligible = coppa && standing.appeal_eligibility.includes(3);
  if (!ageEligible && now - timestampFromId(violation.id) > appealWindow) return "expired";
  return standing.is_appeal_eligible || ageEligible ? "appeal" : "external";
}

export function supportsInAppReview(violation: Violation): boolean {
  return !violation.is_coppa && !violation.is_developer_classification &&
    (violation.appeal_ingestion_type == null || violation.appeal_ingestion_type === 2);
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value != null && !Array.isArray(value);
}

function invalid(): never {
  throw new Error("Invalid account standing response.");
}

function flag(value: unknown): boolean {
  if (value == null) return false;
  return typeof value === "boolean" ? value : invalid();
}

function code(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

export function discordURL(value: unknown, media: boolean): string | undefined {
  const url = typeof value === "string" && safeURL(value);
  if (!url || url.protocol !== "https:" || url.username || url.password || url.port) return;
  const trusted = media
    ? url.hostname === "cdn.discordapp.com" || url.hostname === "media.discordapp.net"
    : url.hostname === "discord.com" || url.hostname === "www.discord.com" || url.hostname === "support.discord.com";
  if (trusted) return url.href;
}

const mediaFilename = /\.(?:png|jpe?g|jfif|webp|gif|heic|heif|dng|avif|mp4|webm|mov|qt)$/i;
function firstMessage(content: unknown): FlaggedMessage | undefined {
  const message: unknown = Array.isArray(content) ? content[0] : undefined;
  if (!record(message) || message.type !== "message" || !snowflake(message.id) || typeof message.content !== "string") return;
  const attachments: EvidenceAttachment[] = [];
  if (Array.isArray(message.attachments)) {
    for (const file of message.attachments) {
      if (!record(file) || !snowflake(file.id) || typeof file.filename !== "string" || !mediaFilename.test(file.filename)) continue;
      const url = discordURL(file.url, true);
      if (!url) continue;
      const attachment: EvidenceAttachment = { id: file.id, filename: file.filename, url };
      if (code(file.width) && file.width && code(file.height) && file.height) {
        attachment.width = file.width;
        attachment.height = file.height;
      }
      attachments.push(attachment);
    }
  }
  if (message.content || attachments.length) return { id: message.id, content: message.content, attachments };
}

function readViolation(raw: unknown): Violation {
  if (!record(raw) || !snowflake(raw.id) || typeof raw.description !== "string" || !Array.isArray(raw.actions)) invalid();
  const actions = raw.actions.map((action: unknown) => {
    if (!record(action) || !code(action.action_type) || !Array.isArray(action.descriptions) ||
      !action.descriptions.every((text: unknown) => typeof text === "string")) invalid();
    return { action_type: action.action_type, descriptions: action.descriptions };
  });
  const violation: Violation = { id: raw.id, description: raw.description, actions };
  const { max_expiration_time: expiry, guild_metadata: guild, appeal_status: appeal, appeal_ingestion_type: ingestion } = raw;
  if (expiry != null && (typeof expiry !== "string" || !Number.isFinite(Date.parse(expiry)))) invalid();
  if (expiry !== undefined) violation.max_expiration_time = expiry;
  if (guild != null) {
    if (!record(guild) || typeof guild.name !== "string" || (guild.member_type !== 1 && guild.member_type !== 2)) invalid();
    violation.guild_metadata = { name: guild.name, member_type: guild.member_type };
  }
  if (appeal != null) {
    if (!record(appeal) || !code(appeal.status)) invalid();
    violation.appeal_status = { status: appeal.status };
  }
  if (ingestion != null) violation.appeal_ingestion_type = code(ingestion) ? ingestion : invalid();
  if (flag(raw.is_coppa)) violation.is_coppa = true;
  if (flag(raw.is_developer_classification)) violation.is_developer_classification = true;
  if (flag(raw.has_indefinite_suspension)) violation.has_indefinite_suspension = true;
  const link = discordURL(raw.explainer_link, false);
  if (link) violation.explainer_link = link;
  const message = firstMessage(raw.flagged_content);
  if (message) violation.flagged_content = [message];
  return Object.freeze(violation);
}

function readStanding(raw: unknown): AccountStanding {
  if (!record(raw) || !record(raw.account_standing) || !Array.isArray(raw.classifications)) invalid();
  const { state } = raw.account_standing;
  if (state !== 100 && state !== 200 && state !== 300 && state !== 400 && state !== 500) invalid();
  const guilds = raw.guild_classifications ?? [];
  const eligibility = raw.appeal_eligibility ?? [];
  if (!Array.isArray(guilds) || !Array.isArray(eligibility) || !eligibility.every(code)) invalid();
  const violations = raw.classifications.map(readViolation);
  for (const guild of guilds) violations.push(readViolation(guild));
  violations.sort((a, b) => compareIds(b.id, a.id));
  if (violations.some((v, i) => i > 0 && violations[i - 1].id === v.id)) invalid();
  Object.freeze(violations);
  return Object.freeze({
    state, violations, appeal_eligibility: eligibility,
    is_dsa_eligible: flag(raw.is_dsa_eligible), is_appeal_eligible: flag(raw.is_appeal_eligible),
    manual_review_decided_underage: flag(raw.manual_review_decided_underage),
  });
}

interface Session { currentUserId: string; authSession: { hash: string }; generation: number }
const owners = new WeakMap<AccountStanding, Session>();
const suspended = new WeakSet<AccountStanding>();
const reviews = new WeakMap<Session["authSession"], Set<string>>();

function assertCurrent(session: Session | undefined): asserts session is Session {
  const user = useUserStore.getState();
  const gateway = useLurkingStore.getState();
  if (!session || session.currentUserId !== user.currentUserId || session.authSession !== user.authSession ||
    !gateway.connected || session.generation !== gateway.generation) {
    throw new DOMException("The Discord session changed", "AbortError");
  }
}

async function privateRequest(session: Session, method: string, path: string, body?: unknown, beforeWrite?: () => void) {
  try {
    return await api(method, path, body, undefined, undefined, undefined, () => {
      assertCurrent(session);
      beforeWrite?.();
    });
  } catch (error) {
    assertCurrent(session);
    if (error instanceof DOMException && error.name === "AbortError") throw error;
    if (error instanceof DiscordAPIError && error.code === 522001) throw new DiscordAPIError(error.status, { code: 522001 });
    throw new Error("Account standing request failed.");
  }
}

export async function fetchAccountStanding(): Promise<AccountStanding> {
  const { currentUserId, authSession } = useUserStore.getState();
  if (!currentUserId || !authSession) throw new DOMException("Not signed in", "AbortError");
  const session = { currentUserId, authSession, generation: useLurkingStore.getState().generation };
  const body = await privateRequest(session, "GET", "/safety-hub/@me");
  assertCurrent(session);
  const standing = readStanding(body);
  owners.set(standing, session);
  return standing;
}

export async function fetchSuspendedStanding(): Promise<AccountStanding> {
  const standing = readStanding(await suspendedRequest({ action: "standing" }));
  suspended.add(standing);
  return standing;
}

export const isSuspendedStanding = (standing: AccountStanding) => suspended.has(standing);

export async function requestReview(standing: AccountStanding, id: string, signal: AppealSignal, input: string): Promise<void> {
  const violation = standing.violations.find((v) => v.id === id);
  if (!violation || !supportsInAppReview(violation) || !code(signal) || signal > 3 || typeof input !== "string" ||
    input.length > 1024 || (input && !standing.is_dsa_eligible)) throw new Error("Invalid review request.");
  if (suspended.has(standing)) return suspendedRequest<void>({ action: "review", violationId: id, signal, input });
  const session = owners.get(standing);
  assertCurrent(session);
  let requested = reviews.get(session.authSession);
  if (!requested) reviews.set(session.authSession, requested = new Set());
  if (requested.has(id)) throw new DOMException("Review already requested", "InvalidStateError");
  requested.add(id);
  try {
    await privateRequest(session, "PUT", `/safety-hub/request-review/${id}`, { signal, user_input: input }, () => {
      if (appealRoute(standing, violation) !== "appeal") throw new Error("Review unavailable.");
    });
    assertCurrent(session);
  } catch (error) {
    requested.delete(id);
    throw error;
  }
}
