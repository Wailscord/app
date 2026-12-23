import { renderToStaticMarkup } from "react-dom/server";
import { expect, test, vi } from "vitest";
import { ChannelType, type Channel } from "@/discord/types";
import { ME } from "@/platform/mock/fixtures/users";
import { emit, mergeSettingsLocal } from "@/stores";
import { Permissions } from "@/utils/permissions";
import { Suggestions, useAutocomplete } from "../MessageInput";
import { ExpressionResults } from "./ExpressionResults";

vi.mock("@/platform/native", () => ({ DiscordService: {}, AppService: {}, proxied: (url: string) => url }));

const home = { id: "101", type: ChannelType.GUILD_TEXT, guild_id: "100" };
const other = { id: "201", type: ChannelType.GUILD_TEXT, guild_id: "200" };
const heart = { id: "301", guild_id: home.guild_id, name: "Heart", type: 2, format_type: 1, description: null, tags: "love", available: true };

function Menu({ channel }: { channel: Channel }) {
  const { ac } = useAutocomplete(channel, ":heart", 6, true, "compose");
  return <Suggestions ac={ac} pick={vi.fn()} />;
}

test("autocomplete and /sticker interleave sources by score and respect the active channel and autocomplete preference", ({ onTestFinished }) => {
  onTestFinished(() => emit("LOGOUT", null));
  const user = { ...ME, premium_type: 2, perks: { active_perks_bitmask: ["8"] } };
  const write = Permissions.VIEW_CHANNEL | Permissions.SEND_MESSAGES;
  emit("READY", { user, guilds: [home, other].map((channel) => ({
    id: channel.guild_id, name: channel.guild_id, channels: [channel], members: [{ user, roles: [] }],
    roles: [{ id: channel.guild_id, permissions: String(write | Permissions.USE_EXTERNAL_STICKERS) }],
    stickers: channel === home ? [{ ...heart, id: "302", name: "GoldenHeart" }, heart]
      : [{ ...heart, id: "303", guild_id: other.guild_id, name: "Heartland" }],
  })) });
  const slash = () => renderToStaticMarkup(<ExpressionResults channel={home} kind="sticker" query="heart" sending={false}
    onSelect={vi.fn()} onInsertGif={vi.fn()} onClose={vi.fn()} />);
  const ranked = />Heart<.*>Heartland<.*>GoldenHeart</s;
  expect(renderToStaticMarkup(<Menu channel={home} />)).toMatch(ranked);
  expect(slash()).toMatch(ranked);
  emit("USER_UPDATE", { id: user.id, perks: { active_perks_bitmask: ["0"] } });
  expect(slash()).not.toContain("Heartland");
  const local = renderToStaticMarkup(<Menu channel={other} />);
  expect(local).toContain("Heartland");
  expect(local).not.toContain("GoldenHeart");
  mergeSettingsLocal({ textAndImages: { includeStickersInAutocomplete: false } });
  const emojiOnly = renderToStaticMarkup(<Menu channel={home} />);
  expect(emojiOnly).not.toContain("GoldenHeart");
  expect(emojiOnly).toMatch(/:\w*heart\w*:/);
  expect(slash()).toContain("GoldenHeart");
});
