import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { ME } from "@/platform/mock/fixtures/users";
import { idFromTimestamp } from "@/utils/snowflake";
import { emit } from "../dispatcher";
import { watchLinkedEvent } from "./linkedEvents";

const service = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock("@/platform/native", () => ({ DiscordService: service, proxied: (url: string) => url }));

const guildId = "1300000000000000000";
const open = (eventId: string, visible = () => true) => watchLinkedEvent(guildId, eventId, visible);
const recent = (age: number) => idFromTimestamp(Date.now() - age);

beforeEach(() => {
  vi.useFakeTimers();
  emit("READY", { user: ME, guilds: [], session_id: "local", auth_session_id_hash: "original" });
});
afterEach(() => { emit("LOGOUT", null); vi.useRealTimers(); vi.resetAllMocks(); });

test("several messages with one link send a single request, and a missing event is not asked for again", async () => {
  service.request.mockResolvedValue({ status: 404, body: { code: 10070, message: "Unknown Guild Scheduled Event" } });
  const id = recent(60_000);
  open(id);
  open(id);
  await vi.advanceTimersByTimeAsync(0);
  open(id);
  await vi.advanceTimersByTimeAsync(1_200_000);
  expect(service.request).toHaveBeenCalledTimes(1);
  expect(service.request.mock.calls[0].slice(0, 2)).toEqual(["GET", `/guilds/${guildId}/scheduled-events/${id}`]);
});

test("a server error is retried only while a message shows the link", async () => {
  service.request.mockResolvedValue({ status: 500, body: {} });
  const id = recent(120_000);
  const close = open(id);
  await vi.advanceTimersByTimeAsync(0);
  await vi.advanceTimersByTimeAsync(31_000);
  expect(service.request).toHaveBeenCalledTimes(2);
  close();
  await vi.advanceTimersByTimeAsync(3_600_000);
  expect(service.request).toHaveBeenCalledTimes(2);
});

test("hidden messages and made-up ids send nothing", async () => {
  open(recent(180_000), () => false);
  open("123");
  open(idFromTimestamp(Date.now() + 86_400_000));
  await vi.advanceTimersByTimeAsync(0);
  expect(service.request).not.toHaveBeenCalled();
});
