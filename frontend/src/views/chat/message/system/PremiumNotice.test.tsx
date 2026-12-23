import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, assert, beforeEach, expect, test, vi } from "vitest";
import { ChannelType, type Channel, type Message } from "@/discord/types";
import { emit } from "@/stores/dispatcher";
import { getChannelMessages, getMessages } from "@/stores/message";
import { select } from "@/stores/selected";
import { useUserStore } from "@/stores/user";
import { mergeSettingsLocal } from "@/stores/userSettings";
import { isHistoryMessage, MessageFlags, MessageType } from "../../constants";
import { anniversaryYears, currentAnniversary, dismissAnniversary, sendCelebration, showAnniversary } from "./anniversary";
import { SystemMessage } from "./SystemMessage";

const service = vi.hoisted(() => ({ request: vi.fn(), hasDMAffinity: vi.fn(), sendMessage: vi.fn() }));
vi.mock("@/platform/native", () => ({ DiscordService: service, AppService: service, NativeEvents: {}, proxied: (s: string) => s }));
const me = { id: "10", username: "Wren", avatar: null, global_name: null, discriminator: "0" };
const friend = { ...me, id: "11", username: "Nova" };
const dm: Channel = { id: "21", type: ChannelType.DM, recipient_ids: [friend.id] };
const now = new Date(2027, 0, 3, 10);
const since = new Date(2023, 11, 29, 10).toISOString();
const consents = { personalization: { consented: true }, usage_statistics: { consented: false } };
const ready = { user: me, users: [friend], session_id: "gateway", auth_session_id_hash: "account", consents, guilds: [],
  private_channels: [dm], relationships: [{ id: friend.id, user: friend, type: 1, since }], cached_messages: { [dm.id]: [] } };
const gif = "https://tenor.com/view/dancing-42";
const present = () => false;
const show = () => showAnniversary(dm, friend.id, present);
const list = () => getMessages(dm.id);
function render(message: Message) {
  Object.assign(useUserStore.getInitialState(), useUserStore.getState());
  return renderToStaticMarkup(<SystemMessage message={message} channel={dm} compact={false} />);
}
beforeEach(() => {
  vi.useFakeTimers({ now, toFake: ["Date"] });
  const storage = new Map<string, string>();
  vi.stubGlobal("localStorage", { getItem: (key: string) => storage.get(key), setItem: (key: string, value: string) => storage.set(key, value), removeItem: (key: string) => storage.delete(key) });
  service.hasDMAffinity.mockReset().mockResolvedValue(true);
  service.request.mockReset().mockResolvedValue({ status: 204 });
  service.sendMessage.mockReset().mockImplementation(async (channel_id: string, body: { content: string; nonce: string }) => ({ status: 200,
    body: { ...body, channel_id, author: me, type: 0, id: body.nonce, timestamp: now.toISOString(), embeds: [], attachments: [], mentions: [], mention_roles: [] } }));
  emit("READY", ready);
  select(null, dm.id);
});
afterEach(() => {
  emit("LOGOUT", null);
  Object.assign(useUserStore.getInitialState(), useUserStore.getState());
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

test("anniversary dates use local days on either side of New Year and roll leap day into March", () => {
  expect(anniversaryYears(since, now)).toBe(3);
  expect(anniversaryYears(new Date(2023, 0, 10, 10).toISOString(), now)).toBe(4);
  expect(anniversaryYears(new Date(2023, 0, 11, 10).toISOString(), now)).toBe(0);
  expect(anniversaryYears(new Date(2024, 1, 29, 10).toISOString(), new Date(2027, 2, 8, 10))).toBe(3);
  expect(anniversaryYears(new Date(2027, 0, 2).toISOString(), now)).toBe(0);
  expect(anniversaryYears("not a date", now)).toBe(0);
});

test("the eligible selected DM gets one local-only card, never a gateway echo, impression post or forged recipient", async () => {
  await show();
  const [message] = list();
  assert(message);
  expect(isHistoryMessage(message)).toBe(false);
  expect(getChannelMessages(dm.id).ephemeral).toEqual([message]);
  expect(render(message)).toContain("3-year anniversary");
  expect(render(message)).toContain("Send GIF");
  expect(render({ ...message })).toBe("");
  expect(service.sendMessage).not.toHaveBeenCalled();
  expect(service.request).not.toHaveBeenCalled();
  dismissAnniversary(message);
  expect(service.request).toHaveBeenCalledWith("POST", "/users/@me/gift-intents/dismiss", null, { intent_type: 1, target_id: friend.id });
  emit("MESSAGE_DELETE", { id: message.id, channel_id: dm.id });
  await show();
  emit("READY", ready);
  select(null, dm.id);
  await show();
  expect(list()).toEqual([]);
  expect(service.hasDMAffinity).toHaveBeenCalledExactlyOnceWith(me.id, "gateway", friend.id);
});

test("remote dismissals reconcile before the card and refresh removes an existing prompt", async () => {
  await show();
  expect(list()).toHaveLength(1);
  const stamp = String(now.getTime() + 1);
  mergeSettingsLocal({ userContent: { lastGiftIntentDismissedAtMs: stamp } });
  service.request.mockResolvedValueOnce({ status: 200, body: { dismissals: [{ target_id: friend.id, dismissed_at_ms: stamp }] } });
  await show();
  await show();
  expect(list()).toHaveLength(0);
  expect(service.request).toHaveBeenCalledExactlyOnceWith("GET", "/users/@me/gift-intent-dismissals", null, undefined);
});

test.each(["unselected", "closed", "ignored", "blocked", "request", "group", "bot", "no consent", "settings off", "hidden recipient"])("does not query private data: %s", async (reason) => {
  switch (reason) {
    case "unselected": select(null, "22"); break;
    case "closed": emit("CONNECTION_CLOSED", null); break;
    case "ignored": emit("RELATIONSHIP_IGNORE_USER_SUCCESS", { userId: friend.id }); break;
    case "blocked": emit("RELATIONSHIP_ADD", { type: 2, id: friend.id }); break;
    case "request": emit("CHANNEL_UPDATE", { ...dm, is_message_request: true }); break;
    case "group": emit("CHANNEL_UPDATE", { ...dm, type: ChannelType.GROUP_DM }); break;
    case "bot": emit("READY", { ...ready, users: [{ ...friend, bot: true }], relationships: [{ id: friend.id, type: 1, since }] }); break;
    case "no consent": emit("UPDATE_CONSENTS", { ...consents, personalization: { consented: false } }); break;
    case "settings off": mergeSettingsLocal({ notifications: { enableFriendAnniversaryNotifications: false } }); break;
    case "hidden recipient": emit("CHANNEL_UPDATE", { ...dm, recipient_ids: ["999"] }); break;
  }
  await show();
  expect(service.hasDMAffinity).not.toHaveBeenCalled();
  expect(list().some((m) => m.type === MessageType.GIFTING_PROMPT)).toBe(false);
});

test.each(["affinity", "dismissals", "navigation", "session"])("ineligible or late results do not insert a card: %s", async (reason) => {
  if (reason === "dismissals") {
    mergeSettingsLocal({ userContent: { lastGiftIntentDismissedAtMs: String(now.getTime()) } });
    service.request.mockResolvedValueOnce({ status: 200, body: { dismissals: [{ target_id: friend.id, dismissed_at_ms: now.getTime() }] } });
  } else service.hasDMAffinity.mockImplementationOnce(async () => {
    if (reason === "session") emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: "other" });
    if (reason === "navigation") select(null, "22");
    return reason !== "affinity";
  });
  await show();
  expect(list()).toHaveLength(0);
  if (reason === "dismissals") expect(service.hasDMAffinity).not.toHaveBeenCalled();
  else expect(service.hasDMAffinity).toHaveBeenCalledOnce();
});

test("text is sent before the GIF; a failed second send does not repeat the delivered note on retry", async () => {
  await show();
  const [message] = list();
  assert(message);
  let draft = "Good times";
  const send = () => sendCelebration(message, draft, gif, () => { draft = ""; }, present);
  service.sendMessage.mockResolvedValueOnce({ status: 200, body: { ...message, id: "301", type: 0, flags: 0, author: me } })
    .mockResolvedValueOnce({ status: 403, body: { message: "Denied" } });
  expect(await send()).toBe(false);
  expect(draft).toBe("");
  expect(await send()).toBe(true);
  expect(service.sendMessage.mock.calls.map(([id, body]) => [id, body.content, body.location])).toEqual([
    [dm.id, "Good times", "gifting"], [dm.id, gif, "gifting"], [dm.id, gif, "gifting"],
  ]);
});

test("invalid GIF, changed DM or removed consent cannot trigger a second send", async () => {
  await show();
  const [message] = list();
  assert(message);
  for (const bad of ["", "file:///x", "https://tenor.com/gif\n@everyone", "https://name@tenor.com/"]) {
    expect(await sendCelebration(message, "hello", bad, vi.fn(), present)).toBe(false);
  }
  expect(service.sendMessage).not.toHaveBeenCalled();
  const revoke = () => emit("UPDATE_CONSENTS", { ...consents, personalization: { consented: false } });
  expect(await sendCelebration(message, "hello", gif, revoke, present)).toBe(false);
  expect(currentAnniversary(message)).toBeUndefined();
  expect(service.sendMessage).toHaveBeenCalledOnce();
});

test("Nitro notices treat content literally and require the desktop ephemeral system author", () => {
  const message: Message = { type: MessageType.NITRO_NOTIFICATION, flags: MessageFlags.EPHEMERAL, id: "90", channel_id: dm.id,
    author: { ...me, id: "1", bot: true }, content: "<strong>Upgrade</strong>", timestamp: now.toISOString(), edited_timestamp: null,
    mentions: [], mention_roles: [], attachments: [], embeds: [], mention_everyone: false, pinned: false, tts: false };
  expect(render(message)).toContain("Powered by Nitro");
  expect(render(message)).toContain("&lt;strong&gt;Upgrade&lt;/strong&gt;");
  expect(render({ ...message, author: friend })).toBe("");
  expect(render({ ...message, flags: 0 })).toBe("");
});
