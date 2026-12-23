import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { Message } from "@/discord/types";
import * as router from "@/router";
import { useAudio } from "@/views/audio/media";
import { messageSpeechAction } from "@/views/chat/message/actions";
import { useStreamerMode } from "@/views/settings/streamerMode";
import { dispatch, emit, handleMessageCreate, mergeSettingsLocal, select, setNotificationSettings, startNotifications } from "./index";
import { previewSpeech, setSpeechRate, speakMessage, stopPreview, useSpeechStore } from "./speech";
import { setSpoilerAgreement } from "./channelAccess";

vi.mock("@/platform/native", () => ({
  AppService: {
    notify: async () => undefined,
    setReleaseAlerts: async () => undefined,
    allowNotifications: async () => true,
    notifiedChannels: async () => ({}),
    setBadge: async () => undefined,
  },
  DiscordService: { request: async () => ({ status: 200, body: {} }) },
  proxied: (url: string) => url,
}));

const me = user("1", "Me");
const sender = user("2", "Lyn");
const voice = { localService: true, lang: "en-US" };
const remote = { localService: false, lang: "en-US" };
const spoken: SpeechSynthesisUtterance[] = [];
const engine = {
  speaking: false,
  getVoices: () => [remote, voice],
  speak(speech: SpeechSynthesisUtterance) { spoken.push(speech); this.speaking = true; },
  cancel() { this.speaking = false; },
};

function user(id: string, username: string) {
  return { id, username, discriminator: "0", avatar: null, global_name: null };
}

let sequence = 0;
function message(patch: Partial<Message> = {}): Message {
  return {
    id: String(++sequence), channel_id: "101", guild_id: "100", author: sender, content: "hello", type: 0,
    tts: true, mentions: [], mention_roles: [], mention_everyone: false, attachments: [], embeds: [],
    pinned: false, timestamp: "", edited_timestamp: null, ...patch,
  };
}

let stop: () => void;
beforeEach(() => {
  sequence = 1000;
  spoken.length = 0;
  vi.stubGlobal("window", { speechSynthesis: engine });
  vi.stubGlobal("SpeechSynthesisUtterance", class { constructor(public text: string) {} });
  const local = new Map<string, string>();
  vi.stubGlobal("localStorage", { getItem: (key: string) => local.get(key), setItem: (key: string, value: string) => local.set(key, value),
    removeItem: (key: string) => local.delete(key) });
  emit("READY", {
    user: me, users: [sender, user("3", "Max")],
    guilds: [{ id: "100", owner_id: "1", name: "Lounge", roles: [{ id: "10", name: "Mods", permissions: "0" }],
      channels: [{ id: "101", name: "general", type: 0 }, { id: "102", name: "music", type: 0 }, { id: "103", type: 0, nsfw: true }],
      threads: [{ id: "104", type: 11, parent_id: "101" }],
    }],
    private_channels: [{ id: "300", type: 1, recipient_ids: ["2"], is_message_request: true }],
    relationships: [{ id: "4", type: 2 }, { id: "5", type: 0, user_ignored: true }],
  });
  select("100", "101");
  stop = startNotifications();
});

afterEach(() => {
  stop();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  emit("LOGOUT", null);
  useAudio.setState(useAudio.getInitialState());
});

test("selected /tts reads the sender's confirmed message once across optimistic, REST and gateway events", () => {
  const self = message({ author: me });
  emit("MESSAGE_CREATE_OPTIMISTIC", { ...self, id: "999", state: "SENDING" });
  expect(spoken).toEqual([]);
  emit("MESSAGE_CREATE", self);
  dispatch({ t: "MESSAGE_CREATE", s: 1, d: { ...self } });
  handleMessageCreate(message({ channel_id: "102" }));
  handleMessageCreate(message({ tts: false }));
  expect(spoken.map((s) => s.text)).toEqual(["Me said hello"]);
  mergeSettingsLocal({ textAndImages: { enableTtsCommand: { value: false } } });
  handleMessageCreate(message());
  expect(spoken).toHaveLength(1);
});

test("speak-all includes the split thread and excludes ordinary messages from self", () => {
  vi.spyOn(router, "getRoute").mockReturnValue({ name: "channel", guildId: "100", channelId: "101", threadId: "104", messageId: null });
  setNotificationSettings({ ttsType: "SELECTED_CHANNEL", desktopType: "NEVER" });
  handleMessageCreate(message({ channel_id: "104", tts: false, content: "thread" }));
  handleMessageCreate(message({ tts: false, author: me }));
  handleMessageCreate(message({ channel_id: "102", tts: false }));
  mergeSettingsLocal({ textAndImages: { enableTtsCommand: false } });
  handleMessageCreate(message({ tts: false, content: "selected" }));
  setNotificationSettings({ ttsType: "ALL_CHANNELS" });
  handleMessageCreate(message({ channel_id: "102", tts: false, content: "other" }));
  expect(spoken.map((s) => s.text)).toEqual(["Lyn said thread", "Lyn said selected", "Lyn said other"]);
});

test("hidden, blocked, muted, restricted, silent and streamer-suppressed messages stay private", () => {
  setNotificationSettings({ ttsType: "ALL_CHANNELS" });
  for (const id of ["4", "5"]) handleMessageCreate(message({ author: user(id, "Hidden") }));
  handleMessageCreate(message({ channel_id: "300", guild_id: undefined }));
  handleMessageCreate(message({ channel_id: "103" }));
  handleMessageCreate(message({ flags: 4096 }));
  handleMessageCreate(message({ flags: 64 }));
  emit("USER_GUILD_SETTINGS_UPDATE", { guild_id: "100", channel_overrides: [{ channel_id: "102", muted: true }] });
  handleMessageCreate(message({ channel_id: "102" }));
  useStreamerMode.setState({ enabled: true, disableSounds: false, disableNotifications: true, hidePersonalInformation: false });
  handleMessageCreate(message());
  useStreamerMode.setState({ disableSounds: true, disableNotifications: false });
  handleMessageCreate(message());
  useStreamerMode.setState({ enabled: false });
  setNotificationSettings({ disableAllSounds: true });
  handleMessageCreate(message());
  expect(spoken).toEqual([]);
  setNotificationSettings({ disableAllSounds: false });
  handleMessageCreate(message());
  expect(spoken.map((s) => s.text)).toEqual(["Lyn said hello"]);
});

test("manual and automatic playback share local voices, names, spoiler and URL privacy, and the device rate", () => {
  setSpeechRate(1.75);
  const reply = message({ type: 19, referenced_message: message({ author: me }),
    content: "<@3> <@&10> <#102> <:wave:123> ||secret|| https://www.example.org/private?token=hidden" });
  handleMessageCreate(reply);
  expect(spoken[0]).toMatchObject({ text: "Lyn replied to Me Max Mods music Emoji wave Spoiler example.org", voice, rate: 1.75 });
  messageSpeechAction(reply)?.();
  expect(engine.speaking).toBe(false);
  messageSpeechAction(reply)?.();
  expect(spoken[1]).toMatchObject({ text: spoken[0].text, voice, rate: 1.75 });
  vi.spyOn(engine, "getVoices").mockReturnValue([remote]);
  handleMessageCreate(message());
  expect(spoken).toHaveLength(2);
});

test("only automatic reading limits long messages at word boundaries", () => {
  const long = message({ content: "word ".repeat(75) + "last" });
  handleMessageCreate(long);
  expect(spoken[0].text.length).toBeLessThanOrEqual(200);
  expect(spoken[0].text).toMatch(/word$/);
  emit("MESSAGE_DELETE", { id: long.id, channel_id: long.channel_id });
  expect(engine.speaking).toBe(false);
  messageSpeechAction(long)?.();
  expect(spoken[1].text).toBe(`Lyn said ${long.content}`);
});

test("channel changes, deafen, privacy changes and logout cancel playback", async () => {
  handleMessageCreate(message());
  select("100", "102");
  expect(engine.speaking).toBe(false);
  select("100", "101");
  handleMessageCreate(message());
  useAudio.setState({ deafened: true });
  handleMessageCreate(message());
  expect(engine.speaking).toBe(false);
  useAudio.setState({ deafened: false });
  handleMessageCreate(message());
  emit("RELATIONSHIP_ADD", { id: sender.id, type: 2 });
  await Promise.resolve();
  expect(engine.speaking).toBe(false);
  handleMessageCreate(message({ author: me }));
  expect(spoken).toHaveLength(4);
  emit("LOGOUT", null);
  expect(engine.speaking).toBe(false);
});

test.each([true, false])("rehiding a background channel stops its queued speech (automatic: %s)", (automatic) => {
  emit("CHANNEL_UPDATE", { id: "102", flags: 2097152 });
  setSpoilerAgreement("102", true);
  setNotificationSettings({ ttsType: "ALL_CHANNELS" });
  const first = message({ channel_id: "102" });
  const second = message({ channel_id: "102", content: "queued" });
  if (automatic) {
    handleMessageCreate(first);
    handleMessageCreate(second);
  } else speakMessage(first, false);
  expect(engine.speaking).toBe(true);
  setSpoilerAgreement("102", false);
  expect(engine.speaking).toBe(false);
  handleMessageCreate(message({ channel_id: "102", content: "still hidden" }));
  expect(engine.speaking).toBe(false);
  setSpoilerAgreement("102", true);
  handleMessageCreate(message({ channel_id: "102", content: "new after consent" }));
  expect(engine.speaking).toBe(true);
  expect(spoken.at(-1)?.text).toBe("Lyn said new after consent");
});

test("inherited thread consent stops speech, but a separately agreed thread keeps reading", () => {
  select("100", "102");
  setNotificationSettings({ ttsType: "ALL_CHANNELS" });
  emit("CHANNEL_UPDATE", { id: "101", flags: 2097152 });
  setSpoilerAgreement("101", true);
  handleMessageCreate(message({ channel_id: "104", content: "inherited" }));
  expect(engine.speaking).toBe(true);
  setSpoilerAgreement("101", false);
  expect(engine.speaking).toBe(false);
  emit("THREAD_UPDATE", { id: "104", flags: 2097152 });
  setSpoilerAgreement("104", true);
  setSpoilerAgreement("101", true);
  handleMessageCreate(message({ channel_id: "104", content: "separate choice" }));
  expect(engine.speaking).toBe(true);
  setSpoilerAgreement("101", false);
  expect(engine.speaking).toBe(true);
  setSpoilerAgreement("104", false);
  expect(engine.speaking).toBe(false);
});

test("rehiding an unrelated channel does not interrupt message speech or the voice sample", () => {
  emit("CHANNEL_UPDATE", { id: "102", flags: 2097152 });
  setSpoilerAgreement("102", true);
  handleMessageCreate(message());
  setSpoilerAgreement("102", false);
  expect(engine.speaking).toBe(true);
  previewSpeech();
  setSpoilerAgreement("102", true);
  setSpoilerAgreement("102", false);
  expect(engine.speaking).toBe(true);
  expect(useSpeechStore.getState().previewing).toBe(true);
});

test("preview cancellation cannot end a newer preview or stop subsequent message playback", () => {
  setSpeechRate(0.75);
  previewSpeech();
  expect(spoken[0]).toMatchObject({ text: "This is what text-to-speech sounds like at the current speed.", rate: 0.75 });
  stopPreview();
  previewSpeech();
  spoken[0].onend?.(new Event("end") as SpeechSynthesisEvent);
  expect(useSpeechStore.getState().previewing).toBe(true);
  spoken[1].onerror?.(new Event("error") as SpeechSynthesisErrorEvent);
  expect(useSpeechStore.getState().previewing).toBe(false);
  handleMessageCreate(message());
  stopPreview();
  expect(engine.speaking).toBe(true);
});
