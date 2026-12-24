import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { ChannelType } from "@/discord/types";
import { ME, U } from "@/platform/mock/fixtures/users";
import { emit, getDraft, setDraft } from "@/stores";
import { setDraftTime } from "@/stores/scheduledMessages";
import { gifMediaURL } from "@/utils/gif";
import { submitDraft } from "./submit";

const service = vi.hoisted(() => ({ sendMessage: vi.fn(), request: vi.fn() }));
vi.mock("@/platform/native", () => ({ DiscordService: service, proxied: (s: string) => s }));
const dm = { id: "301", type: ChannelType.DM, recipient_ids: [U.ada.id] };
const pick = { gif: "https://klipy.com/gifs/cats", selection: { id: "7789", query: "cat" } };

beforeEach(() => {
  emit("READY", { user: ME, guilds: [], users: [U.ada], private_channels: [dm] });
  setDraft(dm.id, "still editing");
  service.request.mockResolvedValue({ status: 204, body: null });
  service.sendMessage.mockResolvedValue({ status: 200, body: { id: "907", channel_id: dm.id, author: ME, content: pick.gif, mentions: [] } });
});
afterEach(() => { emit("LOGOUT", null); vi.resetAllMocks(); });

test("only an accepted search send reports its selection and leaves the draft in place", async () => {
  const sending = submitDraft(dm, pick);
  expect(service.sendMessage).toHaveBeenCalledExactlyOnceWith(dm.id, expect.objectContaining({ content: pick.gif }));
  expect(service.request).not.toHaveBeenCalled();
  await sending;
  expect(service.request).toHaveBeenCalledExactlyOnceWith("POST", "/gifs/select", null, { id: "7789", q: "cat" });
  expect(getDraft(dm.id)).toBe("still editing");
});

test.each(["rejected", "replaced"])("a %s GIF send cannot report a selection", async (state) => {
  if (state === "rejected") service.sendMessage.mockResolvedValueOnce({ status: 403, body: { code: 50013 } });
  const sending = submitDraft(dm, pick);
  if (state === "replaced") emit("AUTH_SESSION_CHANGE", {});
  await expect(sending).resolves.toBe(state === "rejected" ? undefined : false);
  expect(service.request).not.toHaveBeenCalled();
});

test.each([false, true])("message text and revoked channels cannot be submitted as GIFs (scheduled %s)", async (scheduled) => {
  if (scheduled) setDraftTime(dm.id, new Date(Date.now() + 3600000).toISOString());
  for (const gif of ["file:///secret", "https://user@klipy.com/cat", pick.gif + "\n@everyone", pick.gif + "<@77>"]) {
    await expect(submitDraft(dm, { gif })).resolves.toBe(false);
  }
  emit("RELATIONSHIP_ADD", { id: U.ada.id, user: U.ada, type: 2 });
  await expect(submitDraft(dm, pick)).resolves.toBe(false);
  expect(service.sendMessage).not.toHaveBeenCalled();
  expect(service.request).not.toHaveBeenCalled();
  expect(getDraft(dm.id)).toBe("still editing");
});

test("public previews require a recognized media host and asset extension", () => {
  expect(gifMediaURL("//static.klipy.com/a.webm")).toBe("https://static.klipy.com/a.webm");
  expect(gifMediaURL("https://media.tenor.co/a.gif?x=5")).toBe("https://media.tenor.co/a.gif?x=5");
  for (const url of ["file:///cat.gif", "//user@media.tenor.com/a.mp4", "https://static.klipy.com:123/a.webm",
    "//media.tenor.com.example/a.webp", "//media.giphy.com/page.html?q=.gif", "//discord.com/api/v9/users/@me"]) {
    expect(gifMediaURL(url)).toBeUndefined();
  }
});
