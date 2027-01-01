import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { Active, Completed, External, Scheduled, Voice, type ScheduledEvent } from "@/stores/events";
import { currentOccurrenceId, occurrenceFor } from "@/stores/eventRecurrence";
import { emit } from "@/stores";
import { EventInviteCard, type EventInviteCardProps } from "./EventInviteCard";

vi.mock("@/platform/native", () => ({ proxied: (url: string) => url }));
const event: ScheduledEvent = { id: "1320000000000000000", guild_id: "1300000000000000000", channel_id: "1310000000000000000", entity_type: Voice, status: Scheduled, name: "Community workshop", scheduled_start_time: "2027-01-08T18:00:00.000Z", scheduled_end_time: null, description: "Bring your questions", image: "cover" };
const props = (): EventInviteCardProps => ({ event, guild: { id: event.guild_id, name: "Workshop Guild", icon: "guild-icon" }, channel: { id: "1310000000000000000", type: 2, name: "Workshop voice" }, member: true, interested: false, connected: false, onOpen: vi.fn(), onGuild: vi.fn(), onLocation: vi.fn(), onAction: vi.fn() });
function render(change: Partial<EventInviteCardProps> = {}) { return renderToStaticMarkup(<EventInviteCard {...props()} {...change} />); }
function action(html: string) { return html.match(/<button[^>]*class="[^"]*eventInviteAction[^]*?<\/button>/)?.[0] ?? ""; }
beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date("2027-01-01T12:00:00.000Z")); });
afterEach(() => { vi.useRealTimers(); emit("LOGOUT", null); });

test("scheduled invites show supplied banner, event, guild and venue, with a secondary Interested action", () => {
  const html = render();
  expect(html).toContain("/guild-events/1320000000000000000/cover.webp?size=1024");
  expect(html).toContain("Community workshop");
  expect(html).toContain("Bring your questions");
  expect(html).toContain("Workshop Guild");
  expect(html).toContain("Workshop voice");
  expect(html).toMatch(/dateTime="2027-01-08T18:00:00.000Z"/i);
  expect(action(html)).toContain("Interested");
  expect(action(html)).toContain("secondary");
  expect(action(html)).not.toContain("disabled");
  expect(action(render({ interested: true }))).toContain("active");
});

test.each([[false, "Join"], [true, "Go To Channel"]])("live voice events offer the correct connected action (%s)", (connected, label) => {
  const html = render({ event: { ...event, status: Active }, connected });
  expect(html).toContain("Live Now");
  expect(action(html)).toContain(label);
  expect(action(html)).toContain("active");
  expect(action(html)).not.toContain("disabled");
});

test("ended members cannot join or RSVP, while nonmembers still get the server join action", () => {
  const ended = { ...event, status: Completed };
  expect(action(render({ event: ended, interested: true }))).toContain("Event is over");
  expect(action(render({ event: ended }))).toContain("disabled");
  const visitor = action(render({ event: ended, member: false }));
  expect(visitor).toContain("Join");
  expect(visitor).not.toContain("disabled");
});

test("external live events open their details and never turn the supplied location into a navigation link", () => {
  const external = { ...event, entity_type: External, channel_id: null, status: Active, entity_metadata: { location: "https://example.com/meet" } };
  const html = render({ event: external });
  expect(html).toContain("Happening Now");
  expect(html).toContain("https://example.com/meet");
  expect(html).not.toMatch(/<a\b/);
  expect(html).not.toContain("eventInviteLocationLink");
  expect(action(html)).toContain("View Details");
  expect(action(html)).toContain("secondary");
  expect(action(html)).not.toContain("disabled");
  expect(action(render({ event: { ...external, status: Completed } }))).toContain("Event is over");
});

test("nonmembers see only supplied creator metadata, never local profiles or private nicknames", () => {
  emit("READY", { user: { id: "1", username: "Viewer" }, guilds: [], users: [{ id: "2", username: "Private cached name", avatar: "private-avatar" }], session_id: "test", auth_session_id_hash: "account" });
  const supplied = { ...event, creator: { id: "2", username: "Public organizer", avatar: "public-avatar", discriminator: "0", global_name: null } };
  const html = render({ event: supplied, member: false, interested: true, connected: true });
  expect(html).toContain("Public organizer");
  expect(html).toContain("public-avatar");
  expect(html).not.toMatch(/Private cached name|private-avatar|eventInviteLocationLink|Interested/);
  expect(action(html)).toContain("Join");
  expect(html).not.toContain('class="eventInviteTextButton"');
  expect(render({ event: { ...event, description: "<script>bad()</script>" }, member: false })).toContain("&lt;script&gt;bad()&lt;/script&gt;");
});

test("a selected recurring exception changes the displayed date and repeat label", () => {
  const recurring: ScheduledEvent = { ...event, recurrence_rule: { start: event.scheduled_start_time, end: null, frequency: 2, interval: 1 } };
  const id = currentOccurrenceId(recurring);
  if (!id) throw new Error("Recurring event must have an occurrence");
  const moved = { ...recurring, guild_scheduled_event_exceptions: [{ guild_id: event.guild_id, event_id: event.id, event_exception_id: id, scheduled_start_time: "2027-01-09T20:00:00.000Z", is_canceled: false }] };
  const html = render({ event: moved, date: occurrenceFor(moved, id) });
  expect(html).toMatch(/dateTime="2027-01-09T20:00:00.000Z"/i);
  expect(html).toContain("Repeats every Saturday");
  expect(html).not.toMatch(/dateTime="2027-01-08T18:00:00.000Z"/i);
});

test("canceled occurrences remain visible without an RSVP or join action", () => {
  const date = { id: "1320000000000000000", originalStart: event.scheduled_start_time, originalEnd: null, start: event.scheduled_start_time, end: null, exception: undefined, canceled: true };
  const html = render({ date });
  expect(html).toContain("Community workshop");
  expect(action(html)).toContain("Event is over");
  expect(action(html)).toContain("disabled");
  expect(action(html)).not.toContain("Interested");
});

test("only supplied verified or partner features render a genuine guild badge", () => {
  expect(render()).not.toContain('class="community-badge');
  const guild = { id: event.guild_id, name: "Workshop Guild", icon: "guild-icon", features: ["VERIFIED"] };
  expect(render({ guild })).toContain('class="community-badge verified"');
  expect(render({ guild: { ...guild, features: ["PARTNERED"] } })).toContain('class="community-badge"');
});

test("rich descriptions preserve safe formatting without fetching media or resolving public mentions", () => {
  emit("READY", { user: { id: "1", username: "Viewer" }, guilds: [], users: [{ id: "2", username: "Private cached organizer", avatar: "private-avatar" }], session_id: "test", auth_session_id_hash: "account" });
  const description = "**Workshop** with *friends* <@2> <@&3> <#4> [notes](https://example.com/notes) <:party:123456789012345678> <a:dance:123456789012345679>";
  const html = render({ event: { ...event, description }, member: false });
  expect(html).toContain("<strong>Workshop</strong>");
  expect(html).toContain("<em>friends</em>");
  expect(html).toContain("https://example.com/notes");
  expect(html).toContain("&lt;@2&gt;");
  expect(html).toContain("&lt;@&amp;3&gt;");
  expect(html).toContain("&lt;#4&gt;");
  expect(html).not.toMatch(/Private cached organizer|private-avatar/);
  expect(html).not.toContain("cdn.discordapp.com/emojis/");
  const memberHtml = render({ event: { ...event, description: "**Member workshop** with [notes](https://example.com/notes)" } });
  expect(memberHtml).toContain("<strong>Member workshop</strong>");
});

test("busy actions cannot trigger another transition", () => {
  const html = action(render({ busy: true }));
  expect(html).toContain("disabled");
  expect(html).toContain('aria-busy="true"');
});
