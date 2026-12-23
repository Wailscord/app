import { decodeFamilySettings, encodeFamilySettings } from "@/views/familyCenter/proto";
import { LinkStatus, LinkType, type FamilyActivity, type FamilyAgeGroup, type FamilyConsents, type FamilyControlledSettings, type FamilyLink, type FamilySchedule } from "@/views/familyCenter/types";
import { birthdayValue } from "@/views/familyCenter/birthday";
import { accounts, U } from "../fixtures/users";
import type { MockState } from "../state";
import { DAY, NOW, sf } from "../util";
import { fail, ok, q1, type Req, type Route } from "./core";

interface FamilyFixture {
  age: FamilyAgeGroup | null;
  links: FamilyLink[];
  activity: Map<string, FamilyActivity>;
  controls: Map<string, { settings: FamilyControlledSettings; consents: FamilyConsents; spent: number }>;
  schedules: Map<string, FamilySchedule>;
  nextRule: number;
  code: string;
  expires: number;
  prerequisites: "ready" | "requires_adult_verification" | "verified_teen_blocked";
  failInitial: boolean;
  failActivityOnce: boolean;
  failMutation: boolean;
  verificationWithdrawn?: boolean;
}
const families = new WeakMap<MockState, FamilyFixture>();
const child = U.nova, guardian = U.ada;
const pendingTeen = { id: sf(NOW - 93 * DAY, 941), username: "wren_offline", global_name: "Wren", discriminator: "0", avatar: null };
const linkedAt = new Date(NOW - DAY).toISOString();
function link(userId: string, type: number, status: number, requestor: string): FamilyLink {
  return { user_id: userId, requestor_id: requestor, link_type: type, link_status: status, created_at: linkedAt, updated_at: linkedAt, teen_requires_parental_consent: true };
}
function activity(teenId: string): FamilyActivity {
  const actions = [U.milo, U.juno, U.kai, U.lena, U.otto, U.rhea].map((user, index) => ({ event_id: sf(NOW - (index + 1) * 3600000, index), display_type: 3 as const, entity_id: user.id }));
  return { teen_user_id: teenId, range_start_id: sf(NOW - 7 * DAY), totals: { 3: 6, 6: 95 }, actions, users: [child, ...[U.milo, U.juno, U.kai, U.lena, U.otto, U.rhea]], guilds: [], top_user_activities: [{ user_id: U.milo.id, dms_sent: 5, call_count: 1 }] };
}
function activityPreview(): FamilyActivity {
  const log = activity(child.id);
  const guilds = [
    { id: sf(NOW - DAY, 501), name: "Moonvale Artists", icon: null, features: ["VERIFIED"], approximate_member_count: 1189 },
    { id: sf(NOW - DAY, 502), name: "Nite Owls", icon: null, features: ["PARTNERED"] },
  ];
  const invoices = [
    { id: sf(NOW - 3000), currency: "usd", total: 999, invoice_items: [{ subscription_plan_id: "511651880837840896", amount: 999 }] },
    { id: sf(NOW - 4000), currency: "usd", total: 599, invoice_items: [{ sku_id: sf(NOW - DAY, 4), amount: 599 }] },
  ];
  const gifts = [
    { entitlement_id: sf(NOW - 5000), sku_id: sf(NOW - DAY, 5), gifter_user_id: U.milo.id, price: { currency: "usd", amount: 399 }, claimed: true, offered_at: linkedAt, claimed_at: new Date(NOW).toISOString() },
    { entitlement_id: sf(NOW - 6000), subscription_plan_id: "590665532894740483", price: { currency: "usd", amount: 499 }, claimed: false, offered_at: linkedAt },
  ];
  log.actions.push(
    ...guilds.map(({ id }) => ({ event_id: id, entity_id: id, display_type: 4 as const })),
    ...invoices.map(({ id }) => ({ event_id: id, entity_id: id, display_type: 7 as const })),
    ...gifts.map(({ entitlement_id }) => ({ event_id: entitlement_id, entity_id: entitlement_id, display_type: 8 as const })),
  );
  return {
    ...log, guilds, invoices, gifts, range_start_id: sf(NOW - 35 * DAY), totals: { ...log.totals, 4: 2, 7: 2, 8: 2 },
    total_spend: { amount: 1598, currency: "usd" },
    top_user_activities: [{ user_id: U.milo.id, dms_sent: 5, call_count: 1 }, { user_id: U.kai.id, dms_sent: 0, call_count: 2 }],
    top_guild_activities: guilds.map(({ id }, index) => ({ guild_id: id, messages_sent: index + 3, call_count: index })),
  };
}
function firstPage(log: FamilyActivity) {
  const counts = new Map<number, number>();
  return { ...log, actions: log.actions.filter(({ display_type }) => {
    const n = (counts.get(display_type) ?? 0) + 1;
    counts.set(display_type, n);
    return n <= 4;
  }) };
}
export function mockFamilyCenter(state: MockState): FamilyFixture {
  const existing = families.get(state);
  if (existing) return existing;
  const mode = new URLSearchParams(globalThis.location?.search).get("familyCenter");
  const incoming = mode === "incoming" || mode === "incoming-error";
  const teen = incoming || mode === "teen" || mode === "teen-us" || mode === "code-error" || mode === "code-expiring";
  const fixture: FamilyFixture = {
    age: mode === "unconfirmed" || mode === "locked" ? "unconfirmed" : mode === "locked-teen" || teen ? "teen" : "adult",
    links: [], activity: new Map(),
    controls: new Map(), schedules: new Map(), nextRule: 1,
    failActivityOnce: mode === "activity-error",
    code: "offline-family-code", expires: Date.now() + 3600000, prerequisites: mode === "verify" ? "requires_adult_verification" : mode === "blocked" ? "verified_teen_blocked" : "ready", failInitial: mode === "error", failMutation: false,
  };
  if (mode === "code-expiring") fixture.expires = Date.now() + 6_000;
  fixture.failMutation = mode === "incoming-error" || mode === "disconnect-error" || mode === "pending-error" || mode === "schedule-error" || mode === "cap-error";
  if (mode === "missing-age" || mode === "birthday-error" || mode === "birthday-username" || mode === "birthday-pending") {
    fixture.age = null;
  } else if (mode === "limit" || mode === "guardian-limit") {
    const parent = mode === "limit";
    fixture.age = parent ? "adult" : "unconfirmed";
    const users = parent ? [U.milo, U.juno, U.kai, U.lena, U.otto, U.rhea, U.sol, U.taro] : [U.ada, U.milo, U.lena];
    fixture.links = users.map((user) => link(user.id, parent ? LinkType.Child : LinkType.Parent, LinkStatus.Active, parent ? accounts.me.id : user.id));
  } else if (accounts.primary && mode && !["error", "empty", "unconfirmed", "verify", "blocked", "code-error", "code-expiring", "missing-identity", "ineligible", "invite-error"].includes(mode)) {
    const pending = incoming || mode === "pending" || mode === "pending-error";
    fixture.links = [link(teen ? guardian.id : child.id, teen ? LinkType.Parent : LinkType.Child, pending ? LinkStatus.Pending : LinkStatus.Active, teen ? guardian.id : accounts.me.id)];
    if (mode === "optional") fixture.links[0].teen_requires_parental_consent = false;
    fixture.activity.set(teen ? accounts.me.id : child.id, activity(teen ? accounts.me.id : child.id));
  }
  if (accounts.primary && (mode === "activity" || mode === "activity-error" || mode === "controls-error" || mode === "missing-selection")) {
    fixture.activity.set(child.id, activityPreview());
    const earlier = new Date(NOW - 2 * DAY).toISOString();
    fixture.links.push({ ...link(U.taro.id, LinkType.Child, LinkStatus.Active, accounts.me.id), created_at: earlier, updated_at: earlier });
    fixture.activity.set(U.taro.id, { teen_user_id: U.taro.id, range_start_id: sf(NOW - DAY), totals: {}, users: [U.taro], guilds: [], actions: [] });
  }
  if (mode === "missing-profile") fixture.links.push(link(pendingTeen.id, LinkType.Child, LinkStatus.Pending, accounts.me.id));
  if (mode === "schedule" || mode === "schedule-error" || mode === "teen") {
    fixture.schedules.set(teen ? accounts.me.id : child.id, { rules: [
      { rule_id: "week", label: "", start_time: { hours: 22, minutes: 0 }, end_time: { hours: 7, minutes: 0 }, days: [1, 2, 3, 4, 5], enabled: true },
      { rule_id: "weekend", label: "", start_time: { hours: 13, minutes: 15 }, end_time: { hours: 14, minutes: 45 }, days: [6, 7], enabled: false },
    ] });
  }
  if (mode === "activity" || mode === "cap-error" || mode === "teen") {
    const controls = teenControls(fixture, teen ? accounts.me.id : child.id);
    controls.settings.safetySettings = { subscriptionPurchasesAllowed: false, spendingLimitSettings: {
      oneTimePurchaseLimit: { amount: teen ? "0" : "1250", currency: "usd" },
    } };
    controls.spent = 750;
  }
  families.set(state, fixture);
  return fixture;
}
function teenControls(fixture: FamilyFixture, teenId: string) {
  let controls = fixture.controls.get(teenId);
  if (!controls) {
    controls = {
      settings: {
        privacy: { friendSourceFlags: 14, defaultGuildsRestrictedV2: false, defaultMessageRequestRestricted: false, dropsOptedOut: false, quests3pDataOptedOut: false },
        textAndImages: { explicitContentFilter: 2, explicitContentSettings: { explicitContentGuilds: 2, explicitContentFriendDm: 2, explicitContentNonFriendDm: 3 }, goreContentSettings: { goreContentGuilds: 2, goreContentFriendDm: 2, goreContentNonFriendDm: 3 } },
        safetySettings: { subscriptionPurchasesAllowed: false },
      },
      consents: { usage_statistics: { consented: false }, personalization: { consented: false } },
      spent: 0,
    };
    fixture.controls.set(teenId, controls);
  }
  return controls;
}
function activityResponse(fixture: FamilyFixture, log: FamilyActivity) {
  const { settings, spent } = teenControls(fixture, log.teen_user_id);
  const limit = settings.safetySettings?.spendingLimitSettings?.oneTimePurchaseLimit;
  return {
    teen_audit_log: firstPage(log), restricted_schedule: fixture.schedules.get(log.teen_user_id) ?? { rules: [] },
    subscription_purchases_allowed: settings.safetySettings?.subscriptionPurchasesAllowed,
    spending_limit: limit ? { amount: Number(limit.amount), currency: limit.currency } : null,
    monthly_purchases: { total_amount: spent, currency: limit?.currency ?? "usd" },
  };
}
function initial(state: MockState) {
  const fixture = mockFamilyCenter(state);
  const teenId = fixture.age === "teen" ? accounts.me.id : fixture.links.find((link) => link.link_type === LinkType.Child && link.link_status === LinkStatus.Active)?.user_id;
  const missing = new URLSearchParams(globalThis.location?.search).get("familyCenter") === "missing-selection";
  const log = teenId && !missing ? fixture.activity.get(teenId) : undefined;
  const users = [child, guardian, accounts.me];
  for (const { user_id } of fixture.links) {
    if (users.some((user) => user.id === user_id)) continue;
    const user = Object.values(U).find((candidate) => candidate.id === user_id);
    if (user) users.push(user);
  }
  return fixture.failInitial ? fail(503, 0, "Family Center is unavailable.") : ok({ age_group: fixture.age, linked_users: fixture.links, users, ...(log ? activityResponse(fixture, log) : {}) });
}
function canView(fixture: FamilyFixture, teenId: string): boolean {
  return fixture.age === "teen" && teenId === accounts.me.id || fixture.age === "adult" && fixture.links.some((link) => link.user_id === teenId && link.link_status === LinkStatus.Active && link.link_type === LinkType.Child);
}
function canManage(fixture: FamilyFixture, teenId: string): boolean {
  return fixture.age === "adult" && fixture.links.some((link) => link.user_id === teenId && link.link_status === LinkStatus.Active && link.link_type === LinkType.Child);
}
function mutateLink(req: Req, state: MockState) {
  const fixture = mockFamilyCenter(state);
  if (fixture.failMutation) return fail(403, 50013, "Family connection cannot be changed.");
  const index = fixture.links.findIndex((link) => link.user_id === req.body.linked_user_id);
  if (index < 0) return fail(404, 10013, "Unknown linked user.");
  const value = fixture.links[index];
  if (req.method === "DELETE") {
    if (value.link_status !== LinkStatus.Pending || value.requestor_id !== accounts.me.id) return fail(403, 50013, "Only an outgoing request can be cancelled.");
    fixture.links.splice(index, 1);
  } else {
    const status = req.body.link_status;
    if (status !== LinkStatus.Active && status !== LinkStatus.Declined && status !== LinkStatus.Inactive) return fail(400, 50035, "Invalid link status.");
    if (status === LinkStatus.Active && fixture.links.filter((link) => link.link_status === LinkStatus.Active).length >= (fixture.age === "adult" ? 8 : 3)) return fail(400, 290002, "Family connection limit reached.");
    if (status === LinkStatus.Inactive ? value.link_status !== LinkStatus.Active : value.link_status !== LinkStatus.Pending || value.requestor_id === accounts.me.id) return fail(403, 50013, "The family request changed.");
    fixture.links[index] = { ...value, link_status: status, updated_at: new Date().toISOString() };
  }
  return ok(fixture.links);
}
function schedule(req: Req, state: MockState) {
  const fixture = mockFamilyCenter(state), teenId = req.params[0];
  if (!canManage(fixture, teenId) || fixture.failMutation) return fail(403, 50013, "A connected guardian is required.");
  const current = fixture.schedules.get(teenId)?.rules ?? [];
  const existing = current.find((rule) => rule.rule_id === req.params[1]);
  if (req.method !== "POST" && !existing) return fail(404, 10003, "Unknown schedule.");
  const store = (rules: FamilySchedule["rules"]) => {
    const result = { rules };
    fixture.schedules.set(teenId, result);
    return ok(result);
  };
  if (req.method === "DELETE") return store(current.filter((rule) => rule !== existing));
  const input = { ...existing, ...req.body };
  const start = input.start_time, end = input.end_time, days = input.days;
  const validTime = (time: unknown): time is { hours: number; minutes: number } => typeof time === "object" && time != null && "hours" in time && "minutes" in time && Number.isInteger(time.hours) && typeof time.hours === "number" && time.hours >= 0 && time.hours < 24 && Number.isInteger(time.minutes) && typeof time.minutes === "number" && time.minutes >= 0 && time.minutes < 60;
  if (!validTime(start) || !validTime(end) || start.hours === end.hours && start.minutes === end.minutes || !Array.isArray(days) || !days.length || days.some((day) => !Number.isInteger(day) || day < 1 || day > 7) || typeof input.enabled !== "boolean") return fail(400, 50035, "Invalid schedule.");
  const id = existing?.rule_id ?? `offline-rule-${fixture.nextRule++}`;
  const rules = current.flatMap((rule) => {
    if (rule.rule_id === id) return [];
    const remaining = rule.days.filter((day) => !days.includes(day));
    return remaining.length ? [{ ...rule, days: remaining }] : [];
  });
  rules.push({ rule_id: id, label: typeof input.label === "string" ? input.label : "", start_time: start, end_time: end, days, enabled: input.enabled });
  return store(rules);
}
export const familyCenterRoutes: Route[] = [
  { method: "GET", pattern: /^\/auth\/location-metadata$/, handler: () => ok({
    country_code: new URLSearchParams(globalThis.location?.search).get("familyCenter") === "teen-us" ? "US" : "NL",
  }) },
  { method: "GET", pattern: /^\/family-center\/@me$/, handler: (_, state) => initial(state) },
  { method: "PATCH", pattern: /^\/users\/@me$/, matches: ({ body }) => "date_of_birth" in body, handler: ({ body }, state) => {
    const fixture = mockFamilyCenter(state);
    const mode = new URLSearchParams(globalThis.location?.search).get("familyCenter");
    if (fixture.age != null || typeof body.date_of_birth !== "string" || Object.keys(body).length !== 1) return fail(400, 50035, "Invalid birthday update.");
    if (mode === "birthday-error") return fail(503, 0, "The offline account service is unavailable.");
    if (mode === "birthday-username") return ok({ username: ["Invalid username."] }, 400);
    const [year, month, day] = body.date_of_birth.split("-");
    const birthday = birthdayValue({ day, month, year });
    if (!birthday || birthday.date !== body.date_of_birth) return fail(400, 50035, "Invalid date.");
    if (birthday.age < 13) return ok({ date_of_birth: ["You must be at least 13 years old to use Discord."] }, 400);
    if (mode !== "birthday-pending") fixture.age = birthday.age < 18 ? "teen" : "adult";
    return ok({ ...accounts.me });
  } },
  { method: "GET", pattern: /^\/users\/@me\/linked-users$/, handler: (_, state) => {
    const { links } = mockFamilyCenter(state);
    const users = [child, guardian, pendingTeen].filter((user) => links.some((link) => link.user_id === user.id));
    return ok({ linked_users: links, users });
  } },
  { method: "GET", pattern: /^\/family-center\/@me\/link-code$/, handler: (_, state) => {
    const fixture = mockFamilyCenter(state);
    if (fixture.age !== "teen" && fixture.age !== "unconfirmed") return fail(403, 290000, "Only teens may share a connection code.");
    if (new URLSearchParams(globalThis.location?.search).get("familyCenter") === "code-error") return fail(503, 0, "Unavailable");
    if (fixture.expires <= Date.now()) {
      fixture.code = `offline-family-${Date.now()}`;
      fixture.expires = Date.now() + 3600000;
    }
    return ok({ link_code: fixture.code, expires_at: fixture.expires });
  } },
  { method: "GET", pattern: /^\/family-center\/connection-prerequisites$/, handler: (req, state) => {
    const fixture = mockFamilyCenter(state), teenId = q1(req, "teen_id");
    if (q1(req, "link_code") !== fixture.code || fixture.expires <= Date.now() || teenId !== child.id) return ok({ invalid_link_code: {} });
    if (fixture.links.some((link) => link.user_id === teenId && link.link_status === LinkStatus.Active)) return ok({ already_connected: {} });
    if (fixture.links.filter((link) => link.link_status === LinkStatus.Active).length >= (fixture.age === "adult" ? 8 : 3)) return fail(400, 290002, "Family connection limit reached.");
    const mode = new URLSearchParams(globalThis.location?.search).get("familyCenter");
    if (mode === "ineligible") return fail(403, 290000, "Guardian prerequisites are not satisfied.");
    if (mode === "invite-error") return fail(503, 0, "Connection information unavailable.");
    return ok({ [fixture.prerequisites]: {}, ...(mode === "missing-identity" ? {} : { teen_identity: child }) });
  } },
  { method: "POST", pattern: /^\/users\/@me\/linked-users$/, handler: (req, state) => {
    const fixture = mockFamilyCenter(state);
    if (fixture.failMutation || fixture.prerequisites !== "ready") return fail(403, 290000, "Guardian prerequisites are not satisfied.");
    if (req.body.recipient_id !== child.id || req.body.code !== fixture.code || fixture.expires <= Date.now()) return fail(400, 290007, "Invalid connection code.");
    if (fixture.links.some((link) => link.user_id === child.id)) return fail(400, 290005, "A connection request already exists.");
    const now = new Date().toISOString();
    fixture.links.push({ ...link(child.id, LinkType.Child, LinkStatus.Pending, accounts.me.id), created_at: now, updated_at: now });
    return ok({ linked_users: fixture.links, users: [child, guardian] });
  } },
  { method: "PATCH", pattern: /^\/users\/@me\/linked-users$/, handler: mutateLink },
  { method: "DELETE", pattern: /^\/users\/@me\/linked-users$/, handler: mutateLink },
  { method: "GET", pattern: /^\/family-center\/(\d+)\/activity$/, handler: (req, state) => {
    const fixture = mockFamilyCenter(state), log = fixture.activity.get(req.params[0]);
    if (req.params[0] === U.taro.id && fixture.failActivityOnce) {
      fixture.failActivityOnce = false;
      return fail(503, 0, "Activity unavailable.");
    }
    return canView(fixture, req.params[0]) && log ? ok(activityResponse(fixture, log)) : fail(403, 50001, "No active family connection.");
  } },
  { method: "GET", pattern: /^\/family-center\/more-activity\/(\d+)\/(\d+)\/(\d+)\/(\d+)$/, handler: (req, state) => {
    const fixture = mockFamilyCenter(state), [teenId, type, range, last] = req.params, log = fixture.activity.get(teenId);
    if (!canView(fixture, teenId) || !log || range !== log.range_start_id) return fail(403, 50001, "No active family activity range.");
    const actions = log.actions.filter((action) => action.display_type === Number(type));
    const cursor = actions.findIndex((action) => action.event_id === last);
    if (cursor < 0) return fail(400, 50035, "Invalid activity cursor.");
    return ok({ teen_audit_log: { ...log, actions: actions.slice(cursor + 1, cursor + 5) } });
  } },
  { method: "GET", pattern: /^\/family-center\/(\d+)\/settings-and-consents$/, handler: (req, state) => {
    const fixture = mockFamilyCenter(state);
    if (!canManage(fixture, req.params[0])) return fail(403, 50001, "No active guardian connection.");
    if (req.params[0] === U.taro.id && new URLSearchParams(globalThis.location?.search).get("familyCenter") === "controls-error") return fail(503, 0, "Settings unavailable.");
    const { settings, consents } = teenControls(fixture, req.params[0]);
    return ok({ settings: encodeFamilySettings(settings), consents });
  } },
  { method: "PATCH", pattern: /^\/family-center\/(\d+)\/settings-proto$/, handler: (req, state) => {
    const fixture = mockFamilyCenter(state);
    if (!canManage(fixture, req.params[0]) || fixture.failMutation) return fail(403, 50013, "A connected guardian is required.");
    if (typeof req.body.settings !== "string") return fail(400, 50035, "Settings must be a protobuf payload.");
    const controls = teenControls(fixture, req.params[0]);
    try {
      const patch = decodeFamilySettings(req.body.settings);
      controls.settings = { ...controls.settings, ...patch };
      return ok({ settings: encodeFamilySettings(patch) });
    }
    catch { return fail(400, 50035, "Invalid settings protobuf."); }
  } },
  { method: "PATCH", pattern: /^\/family-center\/(\d+)\/consents$/, handler: (req, state) => {
    const fixture = mockFamilyCenter(state);
    if (!canManage(fixture, req.params[0]) || fixture.failMutation) return fail(403, 50013, "A connected guardian is required.");
    const grant = req.body.grant, revoke = req.body.revoke;
    if (!Array.isArray(grant) || !Array.isArray(revoke) || [...grant, ...revoke].some((value) => value !== "usage_statistics" && value !== "personalization")) return fail(400, 50035, "Invalid consent.");
    const { consents } = teenControls(fixture, req.params[0]);
    for (const name of ["usage_statistics", "personalization"] as const) {
      if (grant.includes(name)) consents[name] = { consented: true };
      if (revoke.includes(name)) consents[name] = { consented: false };
    }
    return ok(consents);
  } },
  { method: "POST", pattern: /^\/family-center\/(\d+)\/restricted-schedule\/rule$/, handler: schedule },
  { method: "PATCH", pattern: /^\/family-center\/(\d+)\/restricted-schedule\/rules\/([^/]+)$/, handler: schedule },
  { method: "DELETE", pattern: /^\/family-center\/(\d+)\/restricted-schedule\/rules\/([^/]+)$/, handler: schedule },
  { method: "GET", pattern: /^\/users\/@me\/parental-consent\/warning$/, handler: () => {
    const query = new URLSearchParams(globalThis.location?.search);
    const days = query.get("familyWarning");
    const surface = query.get("familyWarningSurface");
    return days === null ? ok({ in_grace: false, days_remaining: null, surfaces: [] })
      : ok({ in_grace: true, days_remaining: Number(days), surfaces: surface === "modal" ? ["modal"] : surface === "both" ? ["banner", "modal"] : ["banner"] });
  } },
  { method: "GET", pattern: /^\/age-verification\/methods\/v2$/, handler: (_, state) => {
    const mode = new URLSearchParams(globalThis.location?.search).get("ageGate");
    if (mode === "failed" || mode === "review-failed") return fail(503, 0, "Offline methods unavailable");
    if (mode === "review-outage") return ok({ methods: [], outage_banner_message: "Methods temporarily unavailable." });
    if (mode === "cooldown" || mode === "cooldown-control") return ok({ methods: [{
      method: 3, vendor: "offline", title: "Video selfie (offline demo)", description: "Simulate a rate limit without opening a camera or sending data.",
    }] });
    const methods = [];
    if (mode === "incode") methods.push({
      method: 3, vendor: 3, title: "Video selfie", description: "Check your age with a video selfie.", provided_by: "Provided by Incode",
    });
    if ((mode === "stale" || mode === "incode") && !mockFamilyCenter(state).verificationWithdrawn) methods.push({
      method: 3, vendor: "offline", title: "Video selfie (offline demo)", description: "This method is no longer available. No camera access or data collection.",
    });
    return ok({ methods, footer_message: null, outage_banner_message: null });
  } },
  { method: "POST", pattern: /^\/age-verification\/verify\/v2$/, handler: (_, state) => {
    const mode = new URLSearchParams(globalThis.location?.search).get("ageGate");
    if (mode === "cooldown" || mode === "cooldown-control") return { status: 429, body: { message: "Too many attempts.", retry_after: 8 } };
    mockFamilyCenter(state).verificationWithdrawn = true;
    return fail(400, 50603, "Verification method unavailable");
  } },
  { method: "POST", pattern: /^\/age-verification\/manual-review$/, handler: () => {
    const mode = new URLSearchParams(globalThis.location?.search).get("ageGate");
    if (mode === "review-pending") return ok({ status: "submitted" });
    if (mode === "review-teen") return ok({ status: "decided_teen", decided_passed: true, teen_age_range: "14-17" });
    if (mode === "review-undetermined") return ok({ status: "decided_teen", decided_passed: false });
    return fail(503, 0, "Manual review unavailable.");
  } },
];
