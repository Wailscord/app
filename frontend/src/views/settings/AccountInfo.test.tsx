import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, test, vi } from "vitest";
import type { CurrentUser } from "@/discord/types";
import { AccountInfo } from "./AccountInfo";
import { useStreamerMode } from "./streamerMode";

vi.mock("@/platform/native", () => ({ DiscordService: { request: vi.fn() }, proxied: (url: string) => url }));
const user: CurrentUser = { id: "credential-privacy", username: "private.username", discriminator: "0", global_name: null, avatar: null, email: "private.local@private.invalid", phone: "+12025550199", verified: true };
function render(hidden: boolean) {
  useStreamerMode.setState({ enabled: hidden, hidePersonalInformation: true });
  Object.assign(useStreamerMode.getInitialState(), useStreamerMode.getState());
  return renderToStaticMarkup(<AccountInfo user={user} edit={vi.fn()} />);
}
afterEach(() => {
  useStreamerMode.setState({ enabled: false });
  Object.assign(useStreamerMode.getInitialState(), useStreamerMode.getState());
});

test("account contacts start concealed even outside streamer mode", () => {
  const html = render(false);
  expect(html).toContain("private.username");
  expect(html).toContain("@private.invalid");
  expect(html).toContain("0199");
  expect(html).not.toContain("private.local");
  expect(html).not.toContain("+12025550199");
});

test("streamer mode removes contact and username data from the rendered account panel", () => {
  const html = render(true);
  expect(html).not.toContain("private.username");
  expect(html).not.toContain("private.local");
  expect(html).not.toContain("private.invalid");
  expect(html).not.toContain("0199");
  expect(html).not.toContain("+12025550199");
});
