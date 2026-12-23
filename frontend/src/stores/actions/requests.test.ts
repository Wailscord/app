import { beforeEach, expect, test, vi } from "vitest";
import { emit } from "../dispatcher";
import "../index";
import { getChannel, getPrivateChannels, isMessageRequest } from "../channel";
import { resolveMessageRequest } from "./requests";

const request = vi.hoisted(() => vi.fn());
vi.mock("@/platform/native", () => ({
  DiscordService: { request },
  AppService: { setLocation: vi.fn(async () => undefined), notify: vi.fn(), setBadge: vi.fn(async () => undefined) },
  proxied: (url: string) => url,
}));

function ready(id: string) {
  emit("READY", {
    user: { id, username: id, discriminator: "0", global_name: null, avatar: null },
    guilds: [],
    private_channels: [
      { id: "10", type: 1, recipient_ids: ["3"], is_message_request: true },
      { id: "11", type: 1, recipient_ids: ["4"], flags: 34 },
      { id: "12", type: 1, recipient_ids: ["5"], is_spam: true },
    ],
  });
}

beforeEach(() => {
  request.mockReset().mockResolvedValue({ status: 204, body: null });
  ready("1");
});

test("accepting spam keeps the DM and unrelated flags, declining removes only the chosen request", async () => {
  await resolveMessageRequest("11", "accept");
  expect(request).toHaveBeenCalledWith("PUT", "/channels/11/recipients/@me", null, { consent_status: 2 });
  expect(getChannel("11")).toMatchObject({ is_message_request: false, is_spam: false, flags: 2 });
  await resolveMessageRequest("10", "decline");
  expect(request).toHaveBeenCalledWith("DELETE", "/channels/10/recipients/@me", null, undefined);
  expect(getChannel("10")).toBeUndefined();
  expect(getPrivateChannels().filter(isMessageRequest).map((c) => c.id)).toEqual(["12"]);
});

test.each([["GB", false, true], ["GB", true, false], ["NL", false, false]] as const)(
  "acceptance in %s with nsfw_allowed=%s requires confirmation: %s", async (country, allowed, prompt) => {
    emit("READY", { user: { id: "1", username: "Wren", nsfw_allowed: allowed }, country_code: country,
      guilds: [], private_channels: [{ id: "10", type: 1, recipient_ids: ["3"], is_message_request: true, flags: 2 ** 39 }] });
    expect(await resolveMessageRequest("10", "accept")).toBe(!prompt);
    if (prompt) {
      expect(request).not.toHaveBeenCalled();
      expect(getChannel("10")?.is_message_request).toBe(true);
      expect(await resolveMessageRequest("10", "accept", true)).toBe(true);
    }
    expect(request).toHaveBeenCalledExactlyOnceWith("PUT", "/channels/10/recipients/@me", null, { consent_status: 2 });
    expect(getChannel("10")).toMatchObject({ is_message_request: false, flags: 2 ** 39 });
  });

test("a failed decision leaves the request available for retry", async () => {
  request.mockResolvedValueOnce({ status: 403, body: { message: "Denied" } });
  await expect(resolveMessageRequest("10", "decline")).rejects.toThrow("Denied");
  expect(getChannel("10")?.is_message_request).toBe(true);
});

test("a rotated login cannot accept the same account's request", async () => {
  const pending = resolveMessageRequest("10", "accept");
  emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: "rotated" });
  expect(await pending).toBe(false);
  expect(getChannel("10")?.is_message_request).toBe(true);
});

test("an old session cannot accept a request on the next account", async () => {
  const pending = resolveMessageRequest("10", "accept");
  ready("2");
  expect(await pending).toBe(false);
  expect(getChannel("10")?.is_message_request).toBe(true);
});
