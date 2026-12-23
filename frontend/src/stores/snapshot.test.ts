import { afterEach, expect, test, vi } from "vitest";
import { emit, getCurrentUserId, getUser, getVoiceState, useVoiceStateStore } from "./index";
import { createSnapshotStream } from "./snapshot";

vi.mock("@/platform/native", () => ({ AppService: {}, DiscordService: {}, proxied: (url: string) => url }));

const user = (id: string) => ({ id, username: id, discriminator: "0", avatar: null, global_name: null });
const call = (id: string) => useVoiceStateStore.getState().calls.get(id);

afterEach(() => emit("LOGOUT", null));

test("the snapshot supersedes older calls but not events sent while the reply was in flight", () => {
  const stream = createSnapshotStream();
  const pending = stream.begin();
  const stale = { t: "CALL_DELETE", s: 7, d: { channel_id: "10" } };
  stream.receive(stale);
  stream.receive({ t: "CALL_UPDATE", s: 8, d: { channel_id: "10", ringing: ["1"] } });
  stream.receive({ t: "VOICE_STATE_UPDATE", s: 9, d: { channel_id: "10", user_id: "2" } });
  stream.receive({ t: "CALL_DELETE", s: 10, d: { channel_id: "20" } });
  stream.receive({ t: "USER_UPDATE", s: 0, d: { id: "1", username: "local" } });
  pending.apply({
    user: user("1"), guilds: [], gateway_seq: 7,
    cached_calls: [{ channel_id: "10", message_id: "50", incoming: false }, { channel_id: "20", incoming: true }],
  });
  stream.receive(stale);
  expect(call("10")).toMatchObject({ message_id: "50", incoming: true });
  expect(getVoiceState(null, "2")?.channel_id).toBe("10");
  expect(call("20")).toBeUndefined();
  expect(getUser("1")?.username).toBe("local");
  stream.receive({ t: "CALL_DELETE", s: 11, d: { channel_id: "10" } });
  expect(call("10")).toBeUndefined();
  expect(getVoiceState(null, "2")).toBeUndefined();
});

test("a previous connection's snapshot cannot cancel or overwrite the next account", () => {
  const stream = createSnapshotStream();
  const first = stream.begin();
  stream.receive({ t: "CALL_CREATE", s: 90, d: { channel_id: "30" } });
  stream.reset();
  const second = stream.begin();
  first.cancel();
  stream.receive({ t: "CALL_CREATE", s: 2, d: { channel_id: "20", ringing: ["2"] } });
  second.apply({ user: user("2"), guilds: [], gateway_seq: 1 });
  first.apply({ user: user("1"), guilds: [], gateway_seq: 89 });
  expect(getCurrentUserId()).toBe("2");
  expect(call("20")?.incoming).toBe(true);
  expect(call("30")).toBeUndefined();
  stream.reset();
  stream.receive({ t: "READY", s: 1, d: { user: user("3"), guilds: [] } });
  expect(getCurrentUserId()).toBe("3");
});
