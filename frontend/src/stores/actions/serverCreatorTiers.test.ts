import { afterEach, assert, beforeEach, expect, test, vi } from "vitest";
import { ChannelType, type Role } from "@/discord/types";
import { Permissions as P } from "@/utils/permissions";
import type { ListingGroup, RoleListing, RoleTrial } from "@/views/roleSubscriptions/data";
import { emit } from "../dispatcher";
import { getGuild } from "../guild";
import { privatePanelSession } from "./privatePanelSession";
import type { CreatorData } from "./serverCreator";
import { submitTier } from "./serverCreatorTiers";
import { grantsChannel, listingPatch, templatePrices, tierDraft, trialPatch, type TierDraft } from "./serverCreatorTiersPolicy";

const service = vi.hoisted(() => ({ request: vi.fn(), requestWithOptions: vi.fn() }));
const prompt = vi.hoisted(() => vi.fn());
vi.mock("@/platform/native", () => ({ DiscordService: service, proxied: (s: string) => s }));
vi.mock("@/views/authentication/MFAPrompt", () => ({ promptForMFA: prompt }));

const id = "716803198156800000";
const application = { id: "10", type: 4, guild_id: id };
const role: Role = { id: "21", name: "Patron", managed: true, position: 1, color: 0, permissions: "0", hoist: false, mentionable: false,
  tags: { subscription_listing_id: "31" } };
const everyone = { ...role, id, name: "@everyone", position: 0, managed: false, permissions: String(P.VIEW_CHANNEL | P.CONNECT), tags: {} };
const listing: RoleListing = { id: "31", application_id: application.id, role_id: role.id, name: role.name, description: "Studio updates",
  image_asset: { id: "51" }, published: false, subscription_plans: [{ id: "61", sku_id: "71", currency: "usd", price: 499, interval: 1, interval_count: 1 }],
  role_benefits: { benefits: [] } };
const group: ListingGroup = { id: "41", subscription_listings: [listing] };
const prices = [499, 999, 1499, 1999, 2499];
const trial: RoleTrial = { id: listing.id, active_trial: { id: "81", interval: 3, interval_count: 7 }, max_num_active_trial_users: 50 };
const base = `/guilds/${id}/role-subscriptions`;

beforeEach(() => {
  emit("READY", { user: { id: "1", nsfw_allowed: true }, session_id: "desktop", auth_session_id_hash: "account",
    guilds: [{ id, owner_id: "1", name: "Studio", features: ["ROLE_SUBSCRIPTIONS_ENABLED"], roles: [everyone, role], emojis: [],
      members: [{ user_id: "1", roles: [], joined_at: "2026-01-01" }] }],
  });
});
afterEach(() => { vi.resetAllMocks(); emit("LOGOUT", {}); });

function panel() {
  const guild = getGuild(id);
  assert(guild);
  return { guild, application, readOnly: false, busy: false, session: privatePanelSession(() => true),
    groups: [group], trials: [] as RoleTrial[], update: vi.fn<(patch: Partial<CreatorData>) => void>() };
}

test("template collisions account for draft prices and never offer more than three replacements", () => {
  expect(templatePrices(prices, new Set([499, 999]), 499)).toEqual([1499, 1999, 2499]);
  expect(templatePrices(prices, new Set([2499]), 2499)).toEqual([499, 999, 1499]);
  expect(templatePrices(prices, new Set([499]), 999)).toEqual([]);
});

test("voice role import requires both view and connect and keeps local role metadata off the wire", () => {
  const voice = { id: "121", type: ChannelType.GUILD_VOICE, permission_overwrites: [
    { id, type: 0 as const, deny: String(P.CONNECT), allow: "0" }, { id: role.id, type: 0 as const, deny: "0", allow: String(P.VIEW_CHANNEL) },
  ] };
  expect(grantsChannel(voice, everyone, role)).toBe(false);
  voice.permission_overwrites[1].allow = String(P.CONNECT);
  expect(grantsChannel(voice, everyone, role)).toBe(true);
  const draft = tierDraft(listing, role);
  draft.channels.push({ ref_type: 1, ref_id: voice.id, name: "", description: "", sourceRole: role.id });
  expect(listingPatch(draft, false)).toEqual({ benefits: [{ ref_type: 1, ref_id: voice.id }] });
});

test("unrelated edits preserve the existing trial and unlimited is distinct from disabling", () => {
  const draft = tierDraft(listing, role, trial);
  draft.description = "Early access";
  expect(trialPatch(draft, trial)).toBeUndefined();
  expect(trialPatch({ ...draft, trialLimit: null }, trial)).toEqual({ trial: { interval: 3, interval_count: 7 }, max_num_active_trial_users: null });
  expect(trialPatch({ ...draft, trialDays: null }, trial)?.trial).toBeNull();
});

test("a newly elevated tier role blocks replay of a pending publish after MFA", async () => {
  const ticket = "offline-prompt";
  service.request.mockResolvedValueOnce({ status: 401, body: { code: 60003, mfa: { ticket, methods: [{ type: "totp" }] } } });
  prompt.mockImplementationOnce(async (_challenge, verify) => {
    emit("GUILD_ROLE_UPDATE", { guild_id: id, role: { ...role, permissions: String(P.ADMINISTRATOR) } });
    return verify({ ticket, mfa_type: "totp", data: "offline" });
  });
  const props = panel();
  await expect(submitTier(props, tierDraft(listing, role), prices, "publish", vi.fn())).rejects.toThrow();
  expect(service.request).toHaveBeenCalledWith("PATCH", `${base}/group-listings/41/subscription-listings/31`, null, { published: true });
  expect(service.requestWithOptions).not.toHaveBeenCalled();
  expect(props.update).not.toHaveBeenCalled();
});

test("a failed trial patch after tier creation resumes without a second create or re-upload", async () => {
  const props = panel();
  props.groups = [{ ...group, subscription_listings: [] }];
  props.update.mockImplementation((patch) => Object.assign(props, patch));
  let draft: TierDraft = { ...tierDraft(), name: listing.name, description: listing.description, price: 499, trialDays: 7, trialLimit: 50,
    image: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=" };
  const checkpoint = (next: TierDraft) => { draft = next; };
  service.request.mockResolvedValueOnce({ status: 201, body: listing }).mockResolvedValueOnce({ status: 200, body: group })
    .mockResolvedValueOnce({ status: 400, body: { code: 50035 } });
  await expect(submitTier(props, draft, prices, "save", checkpoint)).rejects.toThrow();
  expect(draft.listing?.id).toBe(listing.id);
  expect(draft.image).toBeUndefined();
  service.request.mockClear().mockResolvedValueOnce({ status: 200, body: trial });
  await submitTier(props, draft, prices, "save", checkpoint);
  expect(service.request.mock.calls).toEqual([["PATCH", `${base}/subscription-listings/31/trial`, null,
    { trial: { interval: 3, interval_count: 7 }, max_num_active_trial_users: 50 }]]);
  expect(props.trials).toEqual([trial]);
});

test("an archived tier with a new subscriber cannot be permanently removed", async () => {
  const props = panel();
  const archived = { ...listing, archived: true, soft_deleted: true };
  props.groups = [{ ...group, subscription_listings: [archived] }];
  service.request.mockResolvedValueOnce({ status: 200, body: { [role.id]: 1 } });
  await expect(submitTier(props, tierDraft(archived, role), prices, "delete", vi.fn())).rejects.toThrow();
  expect(service.request.mock.calls.map(([method]) => method)).toEqual(["GET"]);
  expect(props.update).not.toHaveBeenCalled();
});
