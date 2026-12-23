import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, test, vi } from "vitest";
import { ChannelType, type Activity } from "@/discord/types";
import { emit } from "@/stores";
import { isStreaming } from "./activity";
import { ActivityStatus } from "./ActivityStatus";

vi.mock("@/platform/native", () => ({ AppService: {}, DiscordService: {}, proxied: (url: string) => url }));
afterEach(() => emit("LOGOUT", null));

const game = { type: 0, name: "Adventure", application_id: "2" };
const song = { type: 2, name: "Spotify", state: "Alice; Bob" };
const channel = { id: "10", type: ChannelType.GUILD_VOICE, guild_id: "5", name: "Studio" };
const render = (activities: Activity[], streaming = false, grouped = false) => renderToStaticMarkup(
  <ActivityStatus activities={activities} userId="1" voice={{ channel, streaming, grouped }} />,
);

test("streaming takes precedence and removes the broadcast game from the activity count", () => {
  expect(render([game, song, { ...song }, { type: 6, name: "hang" }], true)).toMatch(/Adventure [(]Studio[)].*[+]1/);
  expect(render([game, song, { ...game, name: "different title" }])).toMatch(/Playing Adventure.*[+]2/);
  expect(render([{ ...game, flags: 256 }], true)).toMatch(/Sharing their screen.*[+]1/);
  expect(render([])).toContain("In voice (Studio)");
  const grouped = render([game], true, true);
  expect(grouped).toMatch(/Sharing their screen.*Playing Adventure/);
  expect(grouped).not.toContain("+1");
});

test("custom status leaves the activity icon and counter, not a second title", () => {
  const html = render([game, { type: 4, name: "Custom Status", state: "Reading" }]);
  expect(html).toMatch(/Playing Adventure.*[+]1.*Reading/);
  expect(html).not.toContain(">Adventure<");
  emit("RELATIONSHIP_IGNORE_USER_SUCCESS", { userId: "1" });
  expect(render([game], true)).toBe("");
});

test("private calls don't expose a different conversation's name", () => {
  const html = renderToStaticMarkup(<ActivityStatus activities={[]} userId="1" voice={{
    channel: { id: "20", type: ChannelType.GROUP_DM, name: "Private planning" }, grouped: false, streaming: false,
  }} />);
  expect(html).toContain("In a call");
  expect(html).not.toContain("Private planning");
});

test("only streams on supported video sites get the streaming indicator", () => {
  const stream = (url: string) => isStreaming([{ type: 1, name: "Live", url }]);
  expect(stream("https://twitch.tv/streamer")).toBe(true);
  expect(stream("http://www.youtube.com/watch?v=123")).toBe(true);
  for (const url of ["https://twitch.tv/", "https://twitch.tv.example.org/name", "https://youtube.com/channel/a", "https://youtubeXcom/watch?v=1"]) {
    expect(stream(url)).toBe(false);
  }
});
