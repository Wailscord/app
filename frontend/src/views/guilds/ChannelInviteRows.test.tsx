import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, test, vi } from "vitest";
import { ChannelType } from "@/discord/types";
import type { GuildInvite } from "@/stores/actions/invites";
import { useStreamerMode } from "@/views/settings/streamerMode";
import { ChannelInviteRows } from "./ChannelInviteRows";

vi.mock("@/platform/native", () => ({ DiscordService: { request: vi.fn() }, proxied: (url: string) => url }));
const channel = { id: "22", name: "logs", type: ChannelType.GUILD_TEXT, guild_id: "11" };
const now = Date.UTC(2026, 10, 4, 12);
const invite = {
  code: "sample_code", channel, temporary: false, uses: 3, max_uses: 5, max_age: 0, created_at: new Date(now).toISOString(),
  inviter: { id: "12", username: "Zed", discriminator: "0123", global_name: null, avatar: null },
} satisfies GuildInvite;
const before = { ...useStreamerMode.getInitialState() };
afterEach(() => {
  Object.assign(useStreamerMode.getInitialState(), before);
  vi.useRealTimers();
});
function render(invites: GuildInvite[], loading = false) {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(now);
  return renderToStaticMarkup(<ChannelInviteRows guildId="11" linked={[channel]} invites={invites}
    paused={false} loading={loading} busy={false} onBusy={vi.fn()} revoke={vi.fn()} />);
}

test("streamer mode removes the invite code and bypass hint, including from accessible names", () => {
  const row = { ...invite, flags: 8 };
  expect(render([row])).toContain("Bypass Join Applications");
  Object.assign(useStreamerMode.getInitialState(), { enabled: true, hideInstantInvites: true, hidePersonalInformation: true });
  const hidden = renderToStaticMarkup(<ChannelInviteRows guildId="11" linked={[channel]} invites={[row]}
    paused={false} loading={false} busy={false} onBusy={vi.fn()} revoke={vi.fn()} />);
  expect(hidden).not.toContain(row.code);
  expect(hidden).not.toContain("Bypass Join Applications");
  expect(hidden).not.toContain("#0123");
  expect(hidden).toContain("Revoke");
});

test("active links sort by case-insensitive inviter, count down to the second and omit expired or fully used links", () => {
  const html = render([invite, { ...invite, code: "short", inviter: { ...invite.inviter, username: "abby" }, temporary: true, max_age: 90061 },
    { ...invite, code: "used_up", uses: 5 }, { ...invite, code: "expired_code", expires_at: invite.created_at }]);
  expect(html).toMatch(/abby.*short.*Temporary Membership.*01:01:01:01.*Zed.*sample_code/);
  expect(html).toContain("3/5");
  expect(html).toContain('aria-label="Never"');
  expect(html).not.toContain("expired_code");
  expect(html).not.toContain("used_up");
});

test("refreshing keeps the table headings but never renders stale codes or actions", () => {
  const html = render([invite], true);
  expect(html).toContain("Invite Code");
  expect(html).not.toContain(invite.code);
  expect(html).not.toContain("<button");
});
