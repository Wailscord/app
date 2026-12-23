import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { ReportMenu } from "@/views/chat/message/reportMenu";
import { LinkStatus, LinkType, type FamilyLink } from "@/views/familyCenter/types";
import { useStreamerMode } from "@/views/settings/streamerMode";
import { emit } from "../dispatcher";
import { useFamilyCenter } from "../familyCenter";
import { applicationReport, channelReport, messageReport, profileReport, reportSafetyMessage, safetyMessageReport, type ChannelReportTarget } from "./messageReport";

const native = vi.hoisted(() => ({ request: vi.fn(), requestWithOptions: vi.fn() }));
vi.mock("@/platform/native", () => ({ DiscordService: native, proxied: (url: string) => url }));

const user = (id: string, username: string) => ({ id, username, discriminator: "0", global_name: null, avatar: null });
const me = user("1", "reporter"), parents = [user("2", "Ada"), user("3", "Rin"), user("4", "Sam")];
const message = { id: "9", channel_id: "8", author: user("7", "author"), content: "Not in either request" };
const ok = { status: 204, body: null };
const reportPath = "/reporting/message", menuPath = "/reporting/menu/message", notification = "/family-center/share-iar-with-parents";
const abort = { name: "AbortError" };
function deferred() {
  let resolve!: (response: typeof ok) => void;
  const promise = new Promise<typeof ok>((done) => { resolve = done; });
  return { promise, resolve };
}
function parent(id: string, day = 1): FamilyLink {
  const date = `2026-01-0${day}T08:00:00Z`;
  return { user_id: id, requestor_id: id, link_status: LinkStatus.Active, link_type: LinkType.Parent, created_at: date, updated_at: date };
}
function ready(links: FamilyLink[] | null = [parent("2")], nsfw: boolean | null = false) {
  emit("READY", { user: { ...me, nsfw_allowed: nsfw ?? undefined }, users: parents, linked_users: links ?? undefined,
    guilds: [], session_id: "s", auth_session_id_hash: "hash" });
}
function menu(): ReportMenu {
  return { root_node_id: 0, success_node_id: "accepted", fail_node_id: "failed", version: 7, variant: "full", nodes: {
    0: { id: 0, elements: [{ type: "message_preview" }], children: [["More", 1], ["Spam", 2]] },
    1: { id: 1, elements: [{ type: "checkbox", name: "choices", require_all_options: true, data: [["a", "A", "Details", true], ["b", "B"]] },
      { type: "free_text", name: "more", data: { title: "Context", character_limit: 300 } }], button: { type: "next", target: 3 } },
    2: { id: 2, elements: [{ type: "skip" }], button: { type: "next", target: 3 } },
    3: { id: 3, elements: [{ type: "breadcrumbs" }], report_type: "sub_spam", button: { type: "submit" } },
    accepted: { id: "accepted", elements: [{ type: "success" }, { type: "share_with_parents" }], button: { type: "done" } },
  } };
}
async function open(data = menu(), mounted = () => true) {
  const report = messageReport(message, mounted);
  native.request.mockResolvedValueOnce({ status: 200, body: data });
  await report.load();
  return report;
}
async function submitted(data = menu(), mounted = () => true) {
  const report = await open(data, mounted);
  report.next(1);
  native.request.mockResolvedValueOnce(ok);
  await report.submit();
  return report;
}
async function offer(mounted = () => true) {
  const result = await (await submitted(menu(), mounted)).guardianOffer();
  if (!result) throw new Error("Missing notification option");
  return result;
}
const posts = () => native.request.mock.calls.filter(([method]) => method === "POST");

beforeEach(() => { ready(); });
afterEach(() => { emit("LOGOUT", null); useStreamerMode.setState({ enabled: false }); vi.resetAllMocks(); });

test.each(["app_launcher", "authorized_apps_settings"] as const)("%s reports cannot submit after channel access is lost", async (entrypoint) => {
  const channel = { id: "8", type: 1, recipient_ids: ["2"] };
  emit("CHANNEL_CREATE", channel);
  const report = applicationReport("123", () => true, { entrypoint, channelId: channel.id });
  native.request.mockResolvedValueOnce({ status: 200, body: menu() });
  await report.load();
  report.next(1);
  emit("CHANNEL_DELETE", channel);
  await expect(report.submit()).rejects.toMatchObject(abort);
  expect(posts()).toEqual([]);
});

test("settings reports keep the selected channel without including the grant, message or user", async () => {
  emit("CHANNEL_CREATE", { id: "8", type: 1, recipient_ids: ["2"] });
  const report = applicationReport("123", () => true, { entrypoint: "authorized_apps_settings", channelId: "8" });
  native.request.mockResolvedValueOnce({ status: 200, body: menu() });
  await report.load();
  report.next(1);
  native.request.mockResolvedValueOnce(ok);
  await report.submit();
  expect(posts()).toEqual([["POST", "/reporting/application", null, {
    name: "application", entrypoint: "authorized_apps_settings", application_id: "123", channel_id: "8",
    version: 7, variant: "full", language: "en", breadcrumbs: [0, 3], elements: {},
  }]]);
});

test.each(["app_directory", "authorized_apps_settings"] as const)("%s reports without channel context submit only the app and entry point", async (entrypoint) => {
  const report = applicationReport("123", () => true, { entrypoint });
  native.request.mockResolvedValueOnce({ status: 200, body: menu() });
  await report.load();
  report.next(1);
  expect(native.request.mock.calls[0][1]).toBe("/reporting/menu/application");
  expect(posts()).toEqual([]);
  native.request.mockResolvedValueOnce(ok);
  await report.submit();
  expect(posts()).toEqual([["POST", "/reporting/application", null, {
    name: "application", entrypoint, application_id: "123", version: 7, variant: "full", language: "en",
    breadcrumbs: [0, 3], elements: {},
  }]]);
});

test("a bot's profile and behavior reports carry the server they were opened in", async () => {
  for (const [report, body] of [
    [profileReport("55", "77", () => true), { name: "user", user_id: "55", guild_id: "77" }],
    [applicationReport("123", () => true, { entrypoint: "user_profile", guildId: "77" }), { name: "application", application_id: "123", entrypoint: "user_profile", guild_id: "77" }],
  ] as const) {
    native.request.mockReset().mockResolvedValueOnce({ status: 200, body: menu() });
    await report.load();
    report.next(1);
    native.request.mockResolvedValueOnce(ok);
    await report.submit();
    expect(posts()[0].slice(0, 2)).toEqual(["POST", `/reporting/${body.name}`]);
    expect(posts()[0][3]).toMatchObject(body);
  }
});

const voice = { name: "voice_call", guild_id: "77", channel_id: "78", media_session_id: "voice-media", location: "ChannelListVoiceChannelContextMenu" } as const;
const stage = { name: "stage_channel", guild_id: "77", channel_id: "79", stage_instance_id: "80" } as const;
async function reviewRoom(target: ChannelReportTarget, current = () => true) {
  const report = channelReport(target, () => true, current);
  native.request.mockResolvedValueOnce({ status: 200, body: menu() });
  await report.load();
  report.next(1);
  return report;
}

test.each([voice, stage, { name: "voice_call", guild_id: "77", channel_id: "78" } as const])("$name sends only its reviewed identifiers and fields", async target => {
  const selected = { ...target, session_id: "not the media id", topic: "not submitted" };
  const report = await reviewRoom(selected);
  expect(native.request.mock.calls).toEqual([["GET", `/reporting/menu/${target.name}`, null, undefined]]);
  native.request.mockResolvedValueOnce(ok);
  await report.submit();
  expect(posts()).toEqual([["POST", `/reporting/${target.name}`, null,
    { ...target, version: 7, variant: "full", language: "en", breadcrumbs: [0, 3], elements: {} }]]);
});

test.each([voice, stage])("a replaced $name cannot submit an earlier review", async target => {
  let current = true;
  const report = await reviewRoom(target, () => current);
  current = false;
  await expect(report.submit()).rejects.toMatchObject(abort);
  expect(posts()).toEqual([]);
});

test("one receipt suppresses parallel and reopened call reports for that media session only for 24 hours", async () => {
  vi.useFakeTimers();
  try {
    const first = await reviewRoom(voice), second = await reviewRoom(voice);
    native.request.mockResolvedValueOnce({ status: 200, body: { report_id: "91" } });
    await first.submit();
    expect((await second.submit()).accepted).toBe(true);
    expect(posts()).toHaveLength(1);
    vi.advanceTimersByTime(86_399_999);
    const again = await channelReport(voice, () => true, () => true).load();
    expect(again.accepted).toBe(true);
    expect(again.node.elements.map(e => e.type)).toEqual(["success", "leave_voice_call", "leave_guild"]);
    expect(native.request).toHaveBeenCalledTimes(3);
    await reviewRoom({ ...voice, media_session_id: "new" });
    vi.advanceTimersByTime(1);
    await reviewRoom(voice);
    expect(native.request).toHaveBeenCalledTimes(5);
  } finally { vi.useRealTimers(); }
});

test("no receipt, missing media identity and another sign-in never suppress a report", async () => {
  const anonymous = { ...voice, media_session_id: undefined };
  for (const [target, response] of [[anonymous, { status: 200, body: { report_id: "91" } }], [voice, ok]] as const) {
    const report = await reviewRoom(target);
    native.request.mockResolvedValueOnce(response);
    await report.submit();
    await reviewRoom(target);
  }
  const report = await reviewRoom(voice);
  native.request.mockResolvedValueOnce({ status: 200, body: { report_id: "92" } });
  await report.submit();
  ready();
  await reviewRoom(voice);
  expect(posts()).toHaveLength(3);
});

test("a reported call stays reported after a restart until the account signs out", async () => {
  const data = new Map<string, string>();
  vi.stubGlobal("localStorage", { getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => data.set(key, value),
    removeItem: (key: string) => data.delete(key) });
  try {
    const report = await reviewRoom(voice);
    native.request.mockResolvedValueOnce({ status: 200, body: { report_id: "91" } });
    await report.submit();
    ready();
    expect((await channelReport(voice, () => true, () => true).load()).accepted).toBe(true);
    emit("LOGOUT", null);
    ready();
    await reviewRoom(voice);
    expect(native.request.mock.calls.at(-1)?.[1]).toBe("/reporting/menu/voice_call");
  } finally { vi.unstubAllGlobals(); }
});

const safetyMenu = { ...menu(), variant: "safety_alerts_v1" };
const headlessMenu = { variant: "safety_alerts_headless_v1", version: 5, language: "fr", root_node_id: "start", success_node_id: 0 };
function safetyDM() {
  emit("CHANNEL_CREATE", { id: message.channel_id, type: 1, recipient_ids: [message.author.id] });
  return { ...message, type: 0, timestamp: "2026-01-01T00:00:00Z", edited_timestamp: null, tts: false, pinned: false,
    mention_everyone: false, mentions: [], mention_roles: [], attachments: [], embeds: [] };
}

test("safety tools require an interactive choice and submit only its message and path", async () => {
  const report = safetyMessageReport(safetyDM(), () => true);
  native.request.mockResolvedValueOnce({ status: 200, body: safetyMenu }).mockResolvedValueOnce(ok);
  await report.load();
  await expect(report.submit()).rejects.toThrow("Incomplete report");
  report.next(1);
  expect(native.request.mock.calls).toEqual([["GET", menuPath, { variant: ["safety_alerts_v1"] }, undefined]]);
  await report.submit();
  expect(posts()).toEqual([["POST", reportPath, null, { name: "message", channel_id: "8", message_id: "9",
    variant: "safety_alerts_v1", version: 7, language: "en", breadcrumbs: [0, 3], elements: {} }]]);
  await expect(report.closeSpam()).rejects.toMatchObject(abort);
});

test("tier one sends a single root breadcrumb and retires the previous guardian offer", async () => {
  const previous = await offer();
  native.request.mockResolvedValueOnce({ status: 200, body: headlessMenu }).mockResolvedValueOnce(ok);
  await reportSafetyMessage(safetyDM(), () => true);
  expect(native.request.mock.calls.slice(2)).toEqual([
    ["GET", menuPath, { variant: ["safety_alerts_headless_v1"] }, undefined],
    ["POST", reportPath, null, { name: "message", channel_id: "8", message_id: "9", variant: "safety_alerts_headless_v1",
      version: 5, language: "fr", breadcrumbs: ["start"], elements: {} }],
  ]);
  await expect(previous.share()).rejects.toMatchObject(abort);
});

test.each([menu(), safetyMenu, { ...headlessMenu, version: null }, { ...headlessMenu, success_node_id: "start" },
  { ...headlessMenu, root_node_id: "0" }, { ...headlessMenu, root_node_id: [] }])("tier one refuses incompatible menus: %j", async (body) => {
  native.request.mockResolvedValueOnce({ status: 200, body });
  await expect(reportSafetyMessage(safetyDM(), () => true)).rejects.toMatchObject(abort);
  expect(native.request).toHaveBeenCalledExactlyOnceWith("GET", menuPath, { variant: [headlessMenu.variant] }, undefined);
});

test("safety, headless and ordinary message menus are not interchangeable", async () => {
  const target = safetyDM();
  for (const body of [menu(), { ...menu(), variant: headlessMenu.variant }]) {
    native.request.mockResolvedValueOnce({ status: 200, body });
    await expect(safetyMessageReport(target, () => true).load()).rejects.toThrow("Invalid report menu");
  }
  for (const variant of [safetyMenu.variant, headlessMenu.variant]) {
    native.request.mockResolvedValueOnce({ status: 200, body: { ...menu(), variant } });
    await expect(messageReport(target, () => true).load()).rejects.toThrow("Invalid report menu");
  }
  expect(posts()).toEqual([]);
});

test.each(["selection", "recipient", "channel", "session", "message"])("a stale %s during safety menu load prevents submission", async (change) => {
  const target = safetyDM();
  let active = true;
  native.request.mockImplementationOnce(() => {
    if (change === "selection") active = false;
    if (change === "recipient") emit("CHANNEL_UPDATE", { id: "8", recipient_ids: ["3"] });
    if (change === "channel") emit("CHANNEL_DELETE", { id: "8", type: 1 });
    if (change === "session") emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: "hash" });
    if (change === "message") target.id = "10";
    return { status: 200, body: headlessMenu };
  });
  await expect(reportSafetyMessage(target, () => active)).rejects.toMatchObject(abort);
  expect(native.request).toHaveBeenCalledExactlyOnceWith("GET", menuPath, { variant: [headlessMenu.variant] }, undefined);
});

test("safety tools recheck selection after choosing a reason", async () => {
  let active = true;
  const report = safetyMessageReport(safetyDM(), () => active);
  native.request.mockResolvedValueOnce({ status: 200, body: safetyMenu });
  await report.load();
  report.next(1);
  active = false;
  await expect(report.submit()).rejects.toMatchObject(abort);
  expect(posts()).toEqual([]);
});

test("a stale safety report cannot signal success after the POST", async () => {
  let active = true;
  native.request.mockResolvedValueOnce({ status: 200, body: headlessMenu }).mockImplementationOnce(() => {
    active = false;
    return ok;
  });
  await expect(reportSafetyMessage(safetyDM(), () => active)).rejects.toMatchObject(abort);
  expect(posts()).toHaveLength(1);
});

test("safety reports reject own, foreign and guild messages before loading any menu", async () => {
  const target = safetyDM();
  for (const invalid of [{ ...target, author: me }, { ...target, author: parents[0] }, { ...target, guild_id: "3" }]) {
    await expect(reportSafetyMessage(invalid, () => true)).rejects.toMatchObject(abort);
    await expect(safetyMessageReport(invalid, () => true).load()).rejects.toMatchObject(abort);
  }
  expect(native.request).not.toHaveBeenCalled();
});
function firstDM() {
  emit("CHANNEL_CREATE", { id: "8", type: 1, recipient_ids: [message.author.id], flags: 32, last_message_id: message.id });
  emit("LOAD_MESSAGES_SUCCESS", { channelId: "8", kind: "initial", limit: 50, messages: [message] });
  return messageReport(message, () => true, true);
}

test("a first DM report requires explicit submission and closes only the reported spam channel", async () => {
  const report = firstDM();
  native.request.mockResolvedValueOnce({ status: 200, body: menu() }).mockResolvedValue(ok);
  await report.load();
  await expect(report.closeSpam()).rejects.toMatchObject(abort);
  expect(native.request.mock.calls).toEqual([["GET", "/reporting/menu/first_dm", null, undefined]]);
  report.next(1);
  await report.submit();
  expect(posts()).toEqual([["POST", "/reporting/first_dm", null, {
    name: "first_dm", channel_id: "8", message_id: "9", version: 7, variant: "full", language: "en", breadcrumbs: [0, 3], elements: {},
  }]]);
  await report.closeSpam();
  expect(native.request.mock.calls[2]).toEqual(["DELETE", "/channels/8", { silent: ["false"] }, undefined]);
});

test.each([{ flags: 0 }, { last_message_id: "10" }, { recipient_ids: ["3"] }])("a changed request cannot be reported: %j", async (patch) => {
  const report = firstDM();
  native.request.mockResolvedValueOnce({ status: 200, body: menu() });
  await report.load();
  report.next(1);
  emit("CHANNEL_UPDATE", { id: "8", ...patch });
  await expect(report.submit()).rejects.toMatchObject(abort);
  expect(posts()).toEqual([]);
});

test("a pending spam report cannot close a conversation accepted elsewhere", async () => {
  const report = firstDM();
  native.request.mockResolvedValueOnce({ status: 200, body: menu() }).mockResolvedValueOnce(ok);
  await report.load();
  report.next(1);
  await report.submit();
  emit("CHANNEL_UPDATE", { id: "8", flags: 0 });
  await expect(report.closeSpam()).rejects.toMatchObject(abort);
  expect(native.request).toHaveBeenCalledTimes(2);
});

test("rejects own and unsent messages and a menu response from a replaced session", async () => {
  expect(() => messageReport({ ...message, author: me }, () => true)).toThrow();
  expect(() => messageReport({ ...message, state: "SEND_FAILED" }, () => true)).toThrow();
  const report = messageReport(message, () => true);
  native.request.mockResolvedValueOnce({ status: 200, body: menu() });
  const result = report.load();
  ready();
  await expect(result).rejects.toMatchObject(abort);
  await expect(report.submit()).rejects.toMatchObject(abort);
  expect(native.request.mock.calls).toEqual([["GET", menuPath, null, undefined]]);
});

test("a missing success page cannot induce submission, and reloading can recover", async () => {
  const report = messageReport(message, () => true);
  const broken = menu();
  delete broken.nodes.accepted;
  native.request.mockResolvedValueOnce({ status: 200, body: broken }).mockResolvedValueOnce({ status: 200, body: menu() });
  await expect(report.load()).rejects.toThrow("Invalid report menu");
  await expect(report.submit()).rejects.toMatchObject(abort);
  expect((await report.load()).node.id).toBe(0);
  expect(posts()).toEqual([]);
});

test("concurrent presentation reads once, never auto-submits, and sends only the active branch after Back", async () => {
  const data = menu();
  data.nodes[3].is_auto_submit = true;
  delete data.nodes[3].button;
  const report = messageReport(message, () => true);
  native.request.mockResolvedValueOnce({ status: 200, body: data });
  await Promise.all([report.load(), report.load()]);
  await expect(report.submit()).rejects.toThrow();
  expect(report.next(0).values).toEqual({ choices: ["a"] });
  expect(() => report.next()).toThrow();
  report.change("choices", ["a", "b"]);
  report.change("more", "private detail");
  report.next();
  expect(report.back().values).toEqual({ choices: ["a", "b"], more: "private detail" });
  report.back();
  expect(report.next(1).node.id).toBe(3);
  expect(await report.guardianOffer()).toBeUndefined();
  expect(native.request.mock.calls).toEqual([["GET", menuPath, null, undefined]]);
  native.request.mockResolvedValueOnce({ status: 200, body: { report_id: "not-for-the-notification" } });
  const pending = report.submit();
  await expect(report.submit()).rejects.toMatchObject(abort);
  expect(await pending).toMatchObject({ node: { id: "accepted" }, history: [], accepted: true, subtype: "sub_spam" });
  expect(() => report.back()).toThrow();
  await expect(report.submit()).rejects.toMatchObject(abort);
  expect(posts()).toEqual([["POST", reportPath, null, { name: "message", version: 7, variant: "full", language: "en",
    channel_id: "8", message_id: "9", breadcrumbs: [0, 3], elements: {} }]]);
});

test("serializes validated text and selected keys on visited nodes with their original ID types", async () => {
  const data = menu();
  data.language = "nl";
  const report = await open(data);
  report.next(0);
  report.change("choices", ["b", "a"]);
  report.change("more", "my explanation");
  expect(() => report.change("foreign", "stale")).toThrow();
  report.next();
  native.request.mockResolvedValueOnce(ok);
  await report.submit();
  expect(posts()[0][3]).toMatchObject({ language: "nl", breadcrumbs: [0, 1, 3], elements: { choices: ["b", "a"], more: "my explanation" } });
});

test.each([0, 2, "accepted", "failed", "missing", "constructor"])("a skipped node cannot navigate to %s", async (target) => {
  const data = menu();
  data.nodes[2].button = { type: "next", target };
  const report = await open(data);
  expect(() => report.next(1)).toThrow();
  expect(await report.guardianOffer()).toBeUndefined();
  expect(posts()).toEqual([]);
});

test("redacts rejected report bodies, offers no follow-ups and requires a deliberate retry", async () => {
  const report = await open();
  report.next(1);
  native.request.mockResolvedValueOnce({ status: 400, body: { message: "private", code: 50035 } });
  await expect(report.submit()).rejects.toMatchObject({ code: 50035, message: "HTTP 400", body: { code: 50035 } });
  expect(await report.guardianOffer()).toBeUndefined();
  expect(posts()).toHaveLength(1);
  native.request.mockResolvedValueOnce(ok);
  expect((await report.submit()).accepted).toBe(true);
  expect(posts().map((call) => call[1])).toEqual([reportPath, reportPath]);
});

test.each([1, 2, 3])("explicit notification of %i chronological guardians is bodyless and cannot replay", async (count) => {
  ready([parent("4", 3), parent("2", 1), parent("3", 2)].filter((link) => Number(link.user_id) <= count + 1));
  const choice = await offer();
  expect(choice.names).toEqual({ count, parent1: "Ada", parent2: count > 1 ? "Rin" : undefined, parent3: count > 2 ? "Sam" : undefined });
  expect(posts().map((call) => call[1])).toEqual([reportPath]);
  native.request.mockResolvedValueOnce(ok);
  const pending = choice.share();
  await expect(choice.share()).rejects.toMatchObject(abort);
  await pending;
  await expect(choice.share()).rejects.toMatchObject(abort);
  expect(choice.shared).toBe(true);
  expect(posts().slice(1)).toEqual([["POST", notification, null, undefined]]);
});

test("a failed share is not marked sent and retries only the notification", async () => {
  const choice = await offer();
  native.request.mockResolvedValueOnce({ status: 503 }).mockResolvedValueOnce(ok);
  await expect(choice.share()).rejects.toMatchObject({ status: 503 });
  expect(choice.shared).toBe(false);
  await choice.share();
  expect(posts().map((call) => call[1])).toEqual([reportPath, notification, notification]);
});

test("reads only linkage when the accepted menu offers notification and READY had no family snapshot", async () => {
  ready(null);
  const report = await submitted();
  native.request.mockResolvedValueOnce({ status: 200, body: { linked_users: [parent("2")], users: parents } });
  expect((await report.guardianOffer())?.names.parent1).toBe("Ada");
  expect(native.request.mock.calls.map((call) => call[1])).toEqual([menuPath, reportPath, "/users/@me/linked-users"]);
  const data = menu();
  data.nodes.accepted.elements = [{ type: "success" }];
  ready(null);
  expect(await (await submitted(data)).guardianOffer()).toBeUndefined();
  expect(native.request.mock.calls.slice(3).map((call) => call[1])).toEqual([menuPath, reportPath]);
});

test.each([
  ["adult", [parent("2")], true], ["unknown age", [parent("2")], null], ["no links", [], false],
  ["pending", [{ ...parent("2"), link_status: LinkStatus.Pending }], false], ["child", [{ ...parent("2"), link_type: LinkType.Child }], false],
  ["unnamed guardian", [parent("2"), parent("99")], false], ["duplicate", [parent("2"), parent("2")], false],
  ["more than three", [parent("2"), parent("3"), parent("4"), parent("5")], false],
] as const)("withholds family information for %s", async (_, links, nsfw) => {
  ready([...links], nsfw);
  expect(await (await submitted()).guardianOffer()).toBeUndefined();
  expect(native.request.mock.calls.map((call) => call[1])).toEqual([menuPath, reportPath]);
});

test.each(["replaced", "new link", "unlinked", "age", "reauth", "signout", "streaming", "unmounted"])("stale %s consent cannot notify anyone", async (reason) => {
  let live = true;
  const choice = await offer(() => live);
  if (reason === "replaced") emit("USER_UPDATE", { id: me.id, linked_users: [parent("3")] });
  if (reason === "new link") emit("USER_UPDATE", { id: me.id, linked_users: [parent("2"), parent("3")] });
  if (reason === "unlinked") emit("USER_UPDATE", { id: me.id, linked_users: [] });
  if (reason === "age") emit("USER_UPDATE", { id: me.id, nsfw_allowed: true });
  if (reason === "reauth") emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: "hash" });
  if (reason === "signout") emit("LOGOUT", null);
  if (reason === "streaming") useStreamerMode.setState({ enabled: true, hidePersonalInformation: true });
  if (reason === "unmounted") live = false;
  await expect(choice.share()).rejects.toMatchObject(abort);
  expect(posts().map((call) => call[1])).toEqual([reportPath]);
});

test("a new submission retires an earlier offer and cannot race another account-scoped write", async () => {
  const previous = await offer();
  const first = await open(), second = await open();
  first.next(1);
  second.next(1);
  const response = deferred();
  native.request.mockReturnValueOnce(response.promise);
  const submitting = first.submit();
  await expect(second.submit()).rejects.toMatchObject(abort);
  await expect(previous.share()).rejects.toMatchObject(abort);
  response.resolve(ok);
  await submitting;
  expect(previous.current()).toBe(false);
  await expect(previous.share()).rejects.toMatchObject(abort);
  expect(posts().map((call) => call[1])).toEqual([reportPath, reportPath]);
});

test("a late success after auth replacement cannot disclose report actions or initiate a family read", async () => {
  const report = await open();
  report.next(1);
  const response = deferred();
  native.request.mockReturnValueOnce(response.promise);
  const pending = report.submit();
  emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: "hash" });
  response.resolve(ok);
  await expect(pending).rejects.toMatchObject(abort);
  await expect(report.guardianOffer()).rejects.toMatchObject(abort);
  expect(native.request.mock.calls.map((call) => call[1])).toEqual([menuPath, reportPath]);
});

test("withdrawal while sharing suppresses late success", async () => {
  const choice = await offer();
  const response = deferred();
  native.request.mockReturnValueOnce(response.promise);
  const pending = choice.share();
  useFamilyCenter.setState({ links: [] });
  response.resolve(ok);
  await expect(pending).rejects.toMatchObject(abort);
  expect(choice.shared).toBe(false);
  expect(choice.current()).toBe(false);
});
