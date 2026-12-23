import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { G } from "@/platform/mock/fixtures/guilds";
import { buildSnapshot } from "@/platform/mock/snapshot";
import { createState } from "@/platform/mock/state";
import { emit } from "@/stores/dispatcher";
import ServerEngagement from "./ServerEngagement";
import { ServerEngagementWidget } from "./ServerEngagementWidget";

vi.mock("@/platform/native", () => ({ proxied: (s: string) => s }));
beforeEach(() => emit("READY", buildSnapshot(createState())));
afterEach(() => emit("LOGOUT", {}));

test("read-only members see disabled engagement defaults, not widget details or suppressed experiments", () => {
  const guild = { ...G.pixel.properties, member_count: 2500, system_channel_id: null };
  const html = renderToStaticMarkup(<ServerEngagement guild={guild} section="engagement" busy={false} navigate={vi.fn()} onState={vi.fn()} onRule={vi.fn()} />);
  expect(html).toContain("No System Messages");
  expect(html).toContain("members will not get mobile push notifications");
  expect(html).not.toMatch(/Server Widget|voice hangout|In-Channel Conversation Summaries/);
  expect(html).toMatch(/<input[^>]*role="switch"[^>]*disabled=""/);
  expect(html).toMatch(/<input[^>]*type="radio"[^>]*disabled=""/);
});

test("the private profile warning gives way to copyable escaped HTML, never a live iframe, and streamer mode hides both", () => {
  const { id } = G.homelab;
  const original = { enabled: false, channel_id: null };
  function render(enabled: boolean, hidden: boolean) {
    const widget = { original, value: { enabled, channel_id: null }, visible: false };
    return renderToStaticMarkup(<ServerEngagementWidget id={id} widget={widget} disabled={false} hidden={hidden} failed={false} reset={vi.fn()} change={vi.fn()} />);
  }
  expect(render(false, false)).toContain("your server profile will be visible");
  const active = render(true, false);
  expect(active).toContain(`https://discord.com/api/guilds/${id}/widget.json`);
  expect(active).toContain(`https://discord.com/widget?id=${id}&amp;theme=dark`);
  expect(active).toContain("allow-popups-to-escape-sandbox");
  expect(active).not.toContain("<iframe");
  const privateView = render(true, true);
  expect(privateView).toContain("Streamer Mode Enabled");
  expect(privateView).not.toContain(id);
});
