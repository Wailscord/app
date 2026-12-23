import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, test, vi } from "vitest";
import { DiscordService } from "@/platform/native";
import { STICKER_PACKS } from "@/platform/mock/fixtures/expression";
import { Writer } from "@/platform/mock/fixtures/kit";
import { ME } from "@/platform/mock/fixtures/users";
import { fetchStickerPacks } from "@/stores/actions/composer";
import { emit } from "@/stores/dispatcher";
import { EmojiSourceContext } from "../EmojiSourcePopout";
import { MessageAccessories, type MessageAccessoriesProps } from "./MessageAccessories";
import { hasNitroPerk } from "@/discord/nitroPerk";
import { lookupStickerSource } from "./stickerSource";

const pack = STICKER_PACKS[1];
const sticker = pack.stickers[0];
const custom = { id: "301", guild_id: "201", type: 2, format_type: 1, name: "Fish", tags: "fish" };
const lookup = (id: string) => lookupStickerSource(id, new AbortController().signal, () => true);

afterEach(() => {
  vi.restoreAllMocks();
  emit("LOGOUT", null);
});

test("only live matching messages offer a source dialog, without fetching on render", () => {
  const request = vi.spyOn(DiscordService, "request");
  const message = new Writer("10", null).say(1, "cleo", "", { sticker_items: [sticker] });
  const render = (props: Partial<MessageAccessoriesProps> = {}) => renderToStaticMarkup(
    <EmojiSourceContext value={{ account: ME.id, authSession: null, generation: 1, channelId: "10" }}>
      <MessageAccessories message={message} channel={{ id: "10", type: 1 }} spoilerEmbeds={false} onStickerMenu={vi.fn()} {...props} />
    </EmojiSourceContext>);
  expect(render()).toContain('aria-haspopup="dialog"');
  const disabled: Partial<MessageAccessoriesProps>[] = [{ preview: true }, { forwarded: message }, { isEditing: true },
    { channel: { id: "11", type: 1 } }, { channel: { id: "10", type: 1, is_message_request: true } }];
  for (const props of disabled) {
    expect(render(props)).not.toContain('aria-haspopup="dialog"');
  }
  expect(request).not.toHaveBeenCalled();
});

test("only a matching localized catalog entry can supply the picker jump", async () => {
  const request = vi.spyOn(DiscordService, "request")
    .mockResolvedValueOnce({ status: 200, body: sticker })
    .mockResolvedValueOnce({ status: 200, body: { sticker_packs: STICKER_PACKS } });
  expect(await lookup(sticker.id)).toMatchObject({ type: "pack", pack: { id: pack.id }, listed: true });
  expect(request.mock.calls.map(([method, path]) => [method, path])).toEqual([["GET", `/stickers/${sticker.id}`], ["GET", "/sticker-packs"]]);
  expect(request.mock.calls[1][2]).toEqual({ locale: ["en-US"] });
  await fetchStickerPacks();
  expect(request).toHaveBeenCalledTimes(2);
});

test("a previous login cannot replace or clear the current sticker catalog", async () => {
  const request = vi.spyOn(DiscordService, "request").mockResolvedValueOnce({ status: 200, body: { sticker_packs: [] } })
    .mockResolvedValueOnce({ status: 200, body: { sticker_packs: [pack] } });
  const stale = fetchStickerPacks();
  emit("LOGOUT", null);
  const next = fetchStickerPacks();
  await expect(stale).rejects.toMatchObject({ name: "AbortError" });
  const fresh = await next;
  expect(await fetchStickerPacks()).toBe(fresh);
  expect(fresh).toMatchObject([{ id: pack.id }]);
  expect(request).toHaveBeenCalledTimes(2);
});

test("retired packs can be inspected but cannot be opened in the picker", async () => {
  const request = vi.spyOn(DiscordService, "request")
    .mockResolvedValueOnce({ status: 200, body: sticker })
    .mockResolvedValueOnce({ status: 200, body: { sticker_packs: [] } })
    .mockResolvedValueOnce({ status: 200, body: pack });
  expect(await lookup(sticker.id)).toMatchObject({ type: "pack", listed: false, pack: { id: pack.id } });
  expect(request.mock.calls[2][1]).toBe(`/sticker-packs/${pack.id}`);
  expect(await fetchStickerPacks()).toEqual([]);
});

test("private joined sticker sources stay local, and only Basic and Nitro grant stickers everywhere", async () => {
  emit("READY", { user: ME, guilds: [{ id: "201", name: "Local", stickers: [custom] }] });
  const request = vi.spyOn(DiscordService, "request");
  expect(await lookup("301")).toMatchObject({ type: "guild", guild: { name: "Local", stickers: [] } });
  expect(request).not.toHaveBeenCalled();
  expect([0, 1, 2, 3].map((premium_type) => hasNitroPerk({ ...ME, premium_type }, 3))).toEqual([false, false, true, true]);
});

test("only the matching public server supplies previews, excluding the inspected sticker and unsafe assets", async () => {
  const guild = { id: "201", name: "External", features: ["DISCOVERABLE"], stickers: [custom,
    ...["../302", "302", "302"].map((id) => ({ ...custom, id })), { ...custom, id: "303", guild_id: "202" }] };
  const request = vi.spyOn(DiscordService, "request");
  for (const data of [guild, { ...guild, id: "202" }, { ...guild, features: [] }]) {
    request.mockResolvedValueOnce({ status: 200, body: custom }).mockResolvedValueOnce({ status: 200, body: data });
  }
  expect(await lookup("301")).toMatchObject({ type: "guild", guild: { stickers: [{ id: "302" }] } });
  expect(await lookup("301")).toBeNull();
  expect(await lookup("301")).toBeNull();
  expect(request.mock.calls[1][1]).toBe("/stickers/301/guild");
});

test("a forged source or a stale scope cannot issue a follow-on lookup", async () => {
  const request = vi.spyOn(DiscordService, "request").mockResolvedValueOnce({ status: 200, body: { ...sticker, pack_id: "../1" } })
    .mockResolvedValueOnce({ status: 200, body: sticker }).mockResolvedValueOnce({ status: 200, body: custom });
  expect(await lookup("../1")).toBeNull();
  expect(await lookup(sticker.id)).toBeNull();
  expect(await lookup("301")).toBeNull();
  let current = true;
  const pending = lookupStickerSource("301", new AbortController().signal, () => current);
  current = false;
  expect(await pending).toBeNull();
  expect(request.mock.calls.map((call) => call[1])).toEqual([`/stickers/${sticker.id}`, "/stickers/301", "/stickers/301"]);
});
