import { renderToStaticMarkup } from "react-dom/server";
import { expect, test, vi } from "vitest";
import { botApplication } from "./BotActions";
import { BotDataAccess, botTabs } from "./BotCommands";

vi.mock("@/platform/native", () => ({ DiscordService: {}, AppService: {}, proxied: (url: string) => url }));

const user = { id: "22", username: "Pingu", avatar: null, discriminator: "4821", global_name: null, bot: true };
const application = { id: "23", bot: { id: user.id }, flags: 565248, popular_application_command_ids: ["24"] };
const data = { user, profile: { user, application }, bio: "A helper" };

test("the bot tab strip has no empty activity or command tabs and distinguishes unknown from zero mutual servers", () => {
  expect(botTabs(false, false).map((tab) => tab.label)).toEqual(["Mutual Servers", "Data Access"]);
  expect(botTabs(true, false, 0).map((tab) => tab.label)).toEqual(["Commands", "No Mutual Servers", "Data Access"]);
  expect(botTabs(true, true, 1).map((tab) => tab.label)).toEqual(["Commands", "Activity", "1 Mutual Server", "Data Access"]);
});

test("bot applications require the matching public profile and bot even when the app has a different ID", () => {
  expect(botApplication(data)).toMatchObject({ name: "Pingu", id: "23", popular_application_command_ids: ["24"] });
  for (const change of [{ private: true }, { user: { ...user, id: "5" } }, { application: { ...application, bot: { id: "8" } } }]) {
    expect(botApplication({ ...data, profile: { ...data.profile, ...change } })).toBeUndefined();
  }
  for (const change of [{ bot: false }, { system: true }, { discriminator: "0000" }]) {
    expect(botApplication({ ...data, user: { ...user, ...change } })).toBeUndefined();
  }
});

test("Data Access follows full and limited intents without mixing the legacy and current masks", () => {
  const render = (flags_new?: string) => renderToStaticMarkup(<BotDataAccess data={{ ...data, profile: { user, application: { ...application, flags_new } } }} />);
  expect(render()).toMatch(/Read Messages.*Presence.*Members/);
  const limited = render(String((1n << 60n) | (1n << 19n) | (1n << 14n)));
  expect(limited).toMatch(/Read Messages.*Members/);
  expect(limited).not.toContain("Presence");
  const baseline = render("0");
  expect(baseline).not.toMatch(/Read Messages|Presence|Members/);
  expect(baseline).toContain("https://support.discord.com/hc/articles/7933951485975");
});
