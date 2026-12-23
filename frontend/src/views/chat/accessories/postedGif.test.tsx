import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { Embed } from "@/discord/types";
import { DMS } from "@/platform/mock/fixtures/dms";
import { ME, U } from "@/platform/mock/fixtures/users";
import { file, Writer } from "@/platform/mock/fixtures/kit";
import { emit, getMessage } from "@/stores";
import { HIDE_MEDIA_DOWNLOAD_OPTIONS } from "@/stores/channel";
import { editFavoriteGifs } from "@/views/expression/pickerSettings";
import { toggleGif } from "@/views/expression/gifs";
import { AttachmentFlags } from "../constants";
import { AttachmentMessage } from "./AttachmentActions";
import { Attachments } from "./attachments";
import { MessageEmbed } from "./embeds";
import { animatedImage, currentGifSource, gifVideo } from "./postedGif";

const service = vi.hoisted(() => ({ loadFrecencySettings: vi.fn(), updateFrecencySettings: vi.fn() }));
vi.mock("@/platform/native", () => ({ DiscordService: service, proxied: (s: string) => s }));

const dm = DMS.nova;
const cdn = "https://cdn.discordapp.com/attachments/1/2/cat.gif";
const upload = file("cat.gif", cdn + "?ex=3&is=4&hm=5", 900, "image/gif", {
  width: 240, height: 180, proxy_url: "https://media.discordapp.net/attachments/1/2/cat.gif?ex=3&is=4&hm=5",
});
const video = { url: "https://static.klipy.com/cat.mp4", proxy_url: "https://images-ext-1.discordapp.net/external/xyz/cat.mp4", width: 640, height: 480 };
const thumbnail = { url: "https://static.klipy.com/cat.webp", proxy_url: "https://images-ext-1.discordapp.net/external/xyz/cat.webp" };
const link = "https://klipy.com/gifs/cat";
const clip: Embed = { type: "gifv", url: link, video, thumbnail, provider: { name: "Klipy" } };
const message = new Writer(dm.id, null).say(1, "nova", link, { attachments: [upload], embeds: [clip] });

beforeEach(() => {
  emit("READY", { user: ME, guilds: [], private_channels: [dm], users: [U.nova] });
  emit("LOAD_MESSAGES_SUCCESS", { channelId: dm.id, messages: [message], kind: "initial", limit: 50 });
  service.loadFrecencySettings.mockResolvedValue({});
  service.updateFrecencySettings.mockResolvedValue(undefined);
});
afterEach(() => { emit("LOGOUT", null); vi.resetAllMocks(); });

test("signed attachment and stable send key remain distinct, including animated uploads with still-image extensions", () => {
  const gif = animatedImage(upload);
  if (!gif) throw Error("Missing uploaded GIF");
  expect(toggleGif({}, gif).gifs).toEqual({ [cdn]: expect.objectContaining({
    src: upload.proxy_url + "&format=webp&animated=true", format: "IMAGE",
  }) });
  const photo = { ...upload, proxy_url: "https://media.discordapp.net/attachments/1/2/photo.png" };
  expect(animatedImage(photo)).toBeUndefined();
  expect(animatedImage({ ...photo, flags: AttachmentFlags.IS_ANIMATED })?.src).toBe(photo.proxy_url + "?format=webp&animated=true");
  expect(animatedImage({ ...upload, width: null })).toBeUndefined();
  expect(animatedImage({ ...upload, proxy_url: "https://example.com/cat.gif" })).toBeUndefined();
});

test("only Klipy GIFVs prefer the animation thumbnail over the video proxy", () => {
  const gif = gifVideo(clip);
  if (!gif) throw Error("Missing GIFV");
  expect(toggleGif({}, gif).gifs?.[link]).toMatchObject({ src: thumbnail.proxy_url + "?animated=true", format: "IMAGE", width: 640, height: 480 });
  const other = gifVideo({ ...clip, provider: { name: "Tenor" } });
  if (!other) throw Error("Missing GIFV fallback");
  expect(toggleGif({}, other).gifs?.[link]).toMatchObject({ src: video.proxy_url, format: "VIDEO" });
  expect(gifVideo({ ...clip, type: "video" })).toBeUndefined();
  expect(gifVideo({ ...clip, url: link + " @everyone" })).toBeUndefined();
});

test("concealed and restricted media has no star and rendering a timeline never reads type-2 settings", () => {
  const render = (hidden: boolean) => renderToStaticMarkup(<AttachmentMessage value={{ message, open: vi.fn() }}>
    <Attachments attachments={[hidden ? { ...upload, flags: AttachmentFlags.CONTAINS_EXPLICIT_MEDIA } : upload]} />
    <MessageEmbed embed={clip} channelId={dm.id} spoiler={hidden} edited={null} />
  </AttachmentMessage>);
  expect(render(false).match(/aria-label="Add to Favorites"/g)).toHaveLength(2);
  expect(render(true)).not.toMatch(/gifFavorite|cat\.(?:gif|mp4|webp)/);
  emit("CHANNEL_UPDATE", { id: dm.id, flags: HIDE_MEDIA_DOWNLOAD_OPTIONS });
  expect(render(false)).not.toContain("gifFavorite");
  expect(service.loadFrecencySettings).not.toHaveBeenCalled();
});

test.each(["deleted", "replaced", "restricted", "reacted"])("revalidate a %s message after deferred settings hydration", async (state) => {
  service.loadFrecencySettings.mockImplementationOnce(async () => {
    if (state === "restricted") emit("CHANNEL_UPDATE", { id: dm.id, flags: HIDE_MEDIA_DOWNLOAD_OPTIONS });
    else if (state === "deleted") emit("MESSAGE_DELETE", { id: message.id, channel_id: dm.id });
    else emit("MESSAGE_UPDATE", { id: message.id, channel_id: dm.id, ...(state === "replaced" ? { attachments: [] } : { reactions: [] }) });
    return {};
  });
  const original = getMessage(dm.id, message.id);
  const gif = animatedImage(upload);
  if (!original || !gif) throw Error("Missing posted animation");
  const current = () => currentGifSource(original);
  expect(current()).toBe(true);
  editFavoriteGifs({ kind: "add", gif }, current);
  const other = "https://example.com/test/ordered";
  editFavoriteGifs({ kind: "add", gif: { ...gif, url: other } });
  await vi.waitFor(() => expect(service.updateFrecencySettings.mock.lastCall?.[1].favoriteGifs.gifs[other]).toBeDefined());
  const expected = state === "reacted" ? [cdn, other] : [other];
  expect(Object.keys(service.updateFrecencySettings.mock.lastCall?.[1].favoriteGifs.gifs)).toEqual(expected);
  expect(service.updateFrecencySettings).toHaveBeenCalledTimes(expected.length);
});
