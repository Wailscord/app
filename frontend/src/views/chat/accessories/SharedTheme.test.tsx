import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, assert, expect, test, vi } from "vitest";
import { Writer } from "@/platform/mock/fixtures/kit";
import { ME, U } from "@/platform/mock/fixtures/users";
import { emit, getChannel } from "@/stores";
import { sharedTheme, themeGradient, themeVariables } from "@/utils/clientTheme";
import { MessageFlags } from "../constants";
import { MessageAccessories, type MessageAccessoriesProps } from "./MessageAccessories";

vi.mock("@/platform/native", () => ({ DiscordService: {}, AppService: {}, NativeEvents: {}, proxied: (s: string) => s }));
const share = { colors: ["FFBB22", "261EF5"], base_theme: 2, base_mix: 100, gradient_angle: 360 };
const message = new Writer("10", null).say(1, "cleo", "", { flags: MessageFlags.SUPPRESS_EMBEDS, shared_client_theme: share });

function render(restricted = false) {
  emit("READY", { user: { ...ME, age_verification_status: 2 }, guilds: [], users: [U.cleo],
    user_settings: { textAndImages: { renderEmbeds: false } }, regional_feature_config: { teen_by_default_settings: 4 },
    private_channels: [{ id: "10", type: 1, recipient_ids: [U.cleo.id], is_message_request: restricted }] });
  const channel = getChannel("10");
  assert(channel);
  return (props: Partial<MessageAccessoriesProps> = {}) => renderToStaticMarkup(<MessageAccessories channel={channel} message={message}
    spoilerEmbeds={false} onStickerMenu={vi.fn()} {...props} />);
}
afterEach(() => emit("LOGOUT", null));

test("theme cards survive link suppression but never give forwarded or preview content an editor", () => {
  const card = render();
  const html = card();
  expect(html).toContain("linear-gradient(360deg, #FFBB22, #261EF5)");
  expect(html).toMatch(/Created by .*Cleo.*Preview/);
  for (const props of [{ forwarded: message }, { preview: true }, { isEditing: true }, { message: { ...message, channel_id: "20" } }]) {
    expect(card(props)).not.toContain("sharedThemeCard");
  }
});

test("restricted Inbox requests hide shared colors and the Preview action", () => {
  expect(render(true)()).not.toMatch(/FFBB22|261EF5|sharedThemeCard|Custom Theme/);
});

test("only complete hex stops and bounded scalar values can reach CSS", () => {
  for (const colors of [null, [], ["#a00000"], ["abcdef", 123456], ["ffffff) , url(https://example.invalid/a"],
    ["ff0000", "dd0000", "cc0000", "bb0000", "aa0000", "000000"], ["face"], ["abcdef00"], ["ABCDEF\n"]]) {
    expect(sharedTheme({ ...share, colors })).toBeUndefined();
  }
  for (const changes of [{ gradient_angle: -1 }, { gradient_angle: 361 }, { base_theme: 5 }, { base_mix: 101 },
    { base_mix: -1 }, { base_mix: 0.1 }, { base_theme: "2" }, { gradient_angle: "360deg" }]) {
    expect(sharedTheme({ ...share, ...changes })).toBeUndefined();
  }
});

test("one stop fills the whole background; light/dark tints are independent of stop order", () => {
  const one = sharedTheme({ ...share, base_theme: 0, colors: ["000000"], gradient_angle: 0, base_mix: 0 });
  assert(one);
  expect(one.theme).toBe("darker");
  expect(themeGradient(one)).toBe("linear-gradient(0deg, #000000, #000000)");
  expect(themeVariables(one, false)["--custom-background-gradient-opacity-mix-amount"]).toBe("1.00");
  const two = sharedTheme({ ...share, colors: ["00ff00", "0000ff"] });
  assert(two);
  expect(two.theme).toBe("light");
  expect(themeVariables(two, true)).toMatchObject({ "--custom-theme-base-color-dark-hsl": "240 100% 5%",
    "--custom-theme-base-color-light-hsl": "120 100% 90%", "--custom-background-gradient-opacity-mix-amount": "0.30" });
});
