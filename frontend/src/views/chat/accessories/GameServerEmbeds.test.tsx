import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, assert, expect, test, vi } from "vitest";
import { parseMessage } from "@/markdown";
import { gameServerAddress, gameServerShare, gameServerShareURL, withoutGameServerLinks } from "@/markdown/gameServers";
import { emit, getChannel, getMessage, useChannelStore, useGuildStore, useUserStore } from "@/stores";
import { useLurkingStore } from "@/stores/lurking";
import { useMessageStore } from "@/stores/message";
import { select, useSelectedChannelStore } from "@/stores/selected";
import { useUserSettingsStore } from "@/stores/userSettings";
import { base64, unbase64 } from "@/utils/mediaBytes";
import { MessageFlags } from "../constants";
import { messageLinks } from "../message/markup";
import { serverInstructions } from "./GameServerConnect";
import { MessageAccessories, type MessageAccessoriesProps } from "./MessageAccessories";

const service = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock("@/platform/native", () => ({ DiscordService: service, AppService: {}, NativeEvents: {}, proxied: (s: string) => s }));
const server = { game_id: "1400000000000000250", name: "Les îles", region_name: "Montréal", plan_name: "Exploration",
  sku_id: "1400000000000082150", provider: "shockbyte" as const, ip: "192.0.2.21", port: "25565" };
const url = gameServerShareURL(server);
const shares = (text: string) => messageLinks(parseMessage(text), true).gameServers;
const stores = [useUserStore, useGuildStore, useChannelStore, useLurkingStore, useMessageStore, useSelectedChannelStore, useUserSettingsStore];

afterEach(() => {
  emit("LOGOUT", null);
  service.request.mockReset();
  for (const store of stores) Object.assign(store.getInitialState(), store.getState());
});

test("deduplicates UTF-8 desktop shares, preserving ordinary words, masked link labels and explicit non-embeds", () => {
  const content = `Join [our world](${url}) ${url} <${url}> https://example.com/`;
  const nodes = parseMessage(content);
  const cards = messageLinks(nodes, true).gameServers;
  assert(cards);
  expect([...cards.values()]).toEqual([server]);
  const stripped = withoutGameServerLinks(nodes, cards);
  expect(stripped.filter((node) => node.type === "link").map((node) => node.target)).toEqual([url, "https://example.com/"]);
  expect(JSON.stringify(stripped)).toContain("our world");
  expect(shares(url.slice(8))?.size).toBe(1);
  expect(messageLinks(parseMessage(`||${url}||`), true).spoiler).toBe(true);
  expect(shares(`\`${url}\` <${url}>`)).toBeUndefined();
  expect(shares(Array.from({ length: 10 }, (_, i) => `https://discord.gg/example${i}`).join(" ") + ` ${url}`)).toBeUndefined();
});

test("encoded invitations never include the owner's private provider or billing fields", () => {
  const owned = { ...server, id: "12", provider_url: "private", game_config: { key: "private" }, subscription_id: "private", entitlement_id: "private" };
  const payload = gameServerShareURL(owned).split("/").at(-1);
  assert(payload);
  const wire = JSON.parse(new TextDecoder().decode(unbase64(payload.replaceAll("-", "+").replaceAll("_", "/"))));
  expect(wire).toEqual({ ...server, v: 1, generated_at: expect.any(Number) });
});

test("invalid data, unrecognized providers and non-address clipboard text never become interactive shares", () => {
  for (const bad of [url + "/", url.replace("discord.com", "discord.com.example"), url.replace("discord.com", "me@discord.com"),
    url.replace("/share/", "/extra/../share/"), url.replace("/share/", "/share/%2f"), "https://discord.com/game-servers/share/_w"]) {
    expect(gameServerShare(bad)).toBeUndefined();
  }
  for (const override of [{ name: {} }, { name: "bad\u202e" }, { provider: "unlisted" }, { region_name: [] }, { sku_id: "1?item=2" },
    { game_id: "../1" }, { game_id: 1 }, { ip: "0.0.0.0\nopen something" }, { ip: "host;echo" }, { ip: "a@host" }, { port: "12\n" },
    { ip: "999.999.999.999" }, { port: 80 }, { port: "65536" }, { port: "0" }]) {
    const code = base64(new TextEncoder().encode(JSON.stringify({ ...server, ...override }))).replaceAll("/", "_").replaceAll("+", "-").replace(/=+$/, "");
    expect(gameServerShare(`https://discord.com/game-servers/share/${code}`), JSON.stringify(override)).toBeUndefined();
  }
});

test.each([["2001:db8::1", "443", "[2001:db8::1]:443"], ["world.example.org", "", "world.example.org"], ["", "", undefined]])(
  "keeps a single unambiguous clipboard value for %s", (ip, port, expected) => {
    const decoded = gameServerShare(gameServerShareURL({ ...server, ip, port }));
    assert(decoded);
    expect(gameServerAddress(decoded.server)).toBe(expected);
  });

function ready(flags = 0, accepted = false) {
  const author = { id: "2", username: "nova", global_name: "Nova", discriminator: "0", avatar: null };
  const message = { id: "900", type: 0, content: url, channel_id: "21", author, edited_timestamp: null, timestamp: "2026-03-04T20:00:00Z",
    mentions: [], embeds: [], attachments: [], flags };
  emit("READY", { user: { ...author, id: "1" }, users: [author], auth_session_id_hash: "account", session_id: "gateway",
    user_settings: accepted ? { userContent: { dismissedContents: btoa("\x00".repeat(76) + "\x40") } } : {},
    guilds: [], cached_messages: { "21": [message] }, private_channels: [{ id: "21", type: 1, recipient_ids: ["2"] }] });
  select(null, "21");
}
function render(props: Partial<MessageAccessoriesProps> = {}) {
  const channel = getChannel("21"), message = getMessage("21", "900");
  assert(channel && message);
  for (const store of stores) Object.assign(store.getInitialState(), store.getState());
  return renderToStaticMarkup(<MessageAccessories channel={channel} message={message} gameServers={shares(url)}
    spoilerEmbeds={false} onStickerMenu={vi.fn()} {...props} />);
}

test("the initial card shows location but no address, URL or ability to launch a game", () => {
  ready();
  const card = render();
  expect(card).toContain("Montréal");
  expect(card).toContain("View connection details");
  expect(card).toContain("Join Game Server");
  expect(card).not.toContain(server.ip);
  expect(card).not.toContain(url);
  expect(card).not.toContain("href=");
  const noPlan = render({ gameServers: shares(gameServerShareURL({ ...server, sku_id: null, ip: null })) });
  expect(noPlan).not.toContain("View connection details");
  expect(noPlan).not.toContain("Join Game Server");
  expect(service.request).not.toHaveBeenCalled();
});

test("even after consent, stale, unselected, restricted and obscured messages cannot disclose the endpoint", () => {
  ready(0, true);
  expect(render()).toContain("192.0.2.21:25565");
  const original = getMessage("21", "900");
  assert(original);
  for (const override of [{ spoilerEmbeds: true }, { isEditing: true }, { preview: true }, { forwarded: original }]) {
    expect(render(override)).not.toContain(server.ip);
  }
  expect(render({ spoilerEmbeds: true })).toContain("spoilerWarning");
  select(null, "22");
  expect(render()).not.toContain(server.ip);
  select(null, "21");
  emit("MESSAGE_UPDATE", { channel_id: "21", id: "900", content: "gone", edited_timestamp: "2026-03-04T20:05:00Z" });
  expect(render({ message: original })).not.toContain(server.ip);
  emit("RELATIONSHIP_ADD", { type: 2, id: "2", user: original.author });
  expect(render()).not.toContain(server.ip);
});

test.each([MessageFlags.SUPPRESS_EMBEDS, MessageFlags.EPHEMERAL, MessageFlags.IS_COMPONENTS_V2])("no server card with flag %i", (flags) => {
  ready(flags, true);
  expect(render()).not.toContain(server.ip);
});

test("explicit instruction lookup uses only the plan SKU and locale, not the share or a connection endpoint", async () => {
  ready();
  const signal = new AbortController().signal;
  const product = (pc: unknown) => ({ status: 200, body: { tenant_metadata: { guild_monetization: { game_server: { instructions: { pc } } } } } });
  service.request.mockResolvedValueOnce(product(["Click **Play**.", "Join"]));
  const data = await serverInstructions(server.sku_id, "fr", signal);
  expect(data[0]).toContainEqual({ type: "strong", content: [{ type: "text", content: "Play" }] });
  expect(service.request.mock.calls[0].slice(0, 4)).toEqual(["GET", `/storefront/products/sku/${server.sku_id}`, { locale: ["fr"] }, undefined]);
  service.request.mockResolvedValueOnce(product(["First", false]));
  await expect(serverInstructions(server.sku_id, "fr", signal)).rejects.toThrow("Missing desktop");
});
