import { expect, test } from "vitest";
import { Writer } from "@/platform/mock/fixtures/kit";
import { idFromTimestamp } from "@/utils/snowflake";
import type { NotificationItem } from "./notificationFeed";
import { groupNotifications } from "./notificationGroups";

const today = new Date(2026, 2, 9).getTime();
const yesterday = new Date(2026, 2, 8).getTime();
const noon = new Date(2026, 2, 9, 12).getTime();

function item(time: number, channel: string, kind: NotificationItem["kind"] = "message", unread = false): NotificationItem {
  const message = new Writer(channel, null).say(0, "nova", "hello", { id: idFromTimestamp(time), timestamp: new Date(time).toISOString() });
  return { message, kind, unread };
}

test("calendar boundaries use local midnights and unreads stay separate from read groups in the same channel", () => {
  const oldest = item(yesterday - 1, "1");
  const prior = item(yesterday, "1");
  const latest = item(today - 1, "1");
  const read = item(today, "1");
  const unread = item(today + 1, "1", "message", true);
  const groups = groupNotifications([oldest, prior, latest, read, unread], false, prior.message.id, () => undefined, noon);
  expect(groups).toEqual({
    unread: [{ item: unread, count: 1, selected: false }],
    today: [{ item: read, count: 1, selected: false }],
    yesterday: [{ item: latest, count: 2, selected: true }],
    older: [{ item: oldest, count: 1, selected: false }],
  });
});

test("overlapping guild mentions remain individual while private mentions join the newest channel row", () => {
  const first = item(today, "1", "mention");
  const second = item(today + 1, "1", "mention");
  const ping = item(today + 2, "2", "mention");
  const message = item(today + 3, "1");
  const dm = item(today + 4, "2");
  const feed = [first, second, { ...second, kind: "message" as const }, ping, message, dm];
  const guild = (id: string) => id === "1" ? "server" : undefined;
  expect(groupNotifications(feed, false, undefined, guild, noon).today.map(({ item, count }) => [item, count]))
    .toEqual([[dm, 2], [message, 1], [second, 1], [first, 1]]);
  expect(groupNotifications(feed, true, undefined, guild, noon).today.map(({ item }) => item)).toEqual([ping, second, first]);
});
