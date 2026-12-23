import { expect, test } from "vitest";
import { t } from "@/i18n";
import type { AuditEntry } from "@/stores/actions/moderation";
import { idFromTimestamp } from "@/utils/snowflake";
import { changeKey } from "./changeText";
import { Action, groupEntries, hasDetails } from "./records";
import { titleKey } from "./titles";

const start = Date.parse("2026-10-01T10:00:00Z");
const entry = (minute: number, action_type: number, extra: Partial<AuditEntry> = {}): AuditEntry => ({
  id: idFromTimestamp(start + minute * 60_000), action_type, target_id: "5", user_id: "1", changes: [], ...extra,
}) as AuditEntry;

test("repeated edits of one target become one row until half an hour has passed", () => {
  const name = (value: string) => ({ changes: [{ key: "name", new_value: value }] });
  const newestFirst = [entry(40, Action.ROLE_UPDATE, name("c")), entry(10, Action.ROLE_UPDATE, name("b")), entry(0, Action.ROLE_UPDATE, name("a"))];
  const groups = groupEntries(newestFirst, new Map());
  expect(groups.map(({ changes }) => changes.map((change) => change.new_value))).toEqual([["c"], ["a", "b"]]);
  expect(groups[1]).toMatchObject({ start, end: start + 600_000 });
  expect(groupEntries([entry(1, Action.ROLE_UPDATE, { user_id: "2" }), entry(0, Action.ROLE_UPDATE)], new Map())).toHaveLength(2);
  expect(groupEntries([entry(1, Action.MESSAGE_DELETE), entry(0, Action.MESSAGE_DELETE)], new Map())).toHaveLength(2);
});

test("a deleted channel keeps its name for older rows and only opens for its reason", () => {
  const deleted = new Map<string, string>();
  const changes = [{ key: "name", old_value: "plans" }, { key: "type", old_value: 0 }];
  const [plain] = groupEntries([entry(0, Action.CHANNEL_DELETE, { changes })], deleted);
  expect(deleted.get("channel:5")).toBe("#plans");
  expect(hasDetails(plain)).toBe(false);
  expect(hasDetails(groupEntries([entry(0, Action.CHANNEL_DELETE, { changes, reason: "Old" })], deleted)[0])).toBe(true);
});

test("titles and change lines depend on what was created, set, changed or cleared", () => {
  const [voice] = groupEntries([entry(0, Action.CHANNEL_CREATE, { changes: [{ key: "type", new_value: 2 }] })], new Map());
  const [text] = groupEntries([entry(0, Action.CHANNEL_CREATE, { changes: [{ key: "type", new_value: 0 }] })], new Map());
  expect(titleKey(voice, false)).not.toBe(titleKey(text, false));
  const [member] = groupEntries([entry(0, Action.MEMBER_UPDATE)], new Map());
  const nick = (old_value?: string, new_value?: string) => changeKey(member, { key: "nick", old_value, new_value });
  expect([nick(undefined, "a"), nick("a", "b"), nick("a")]).toEqual(["m+qury", "qXDsHv", "DvLvjF"]);
  const timeout = changeKey(member, { key: "communication_disabled_until", old_value: "2026-10-01T10:00:00Z" });
  expect(timeout && t(timeout)).toMatch(/remove/i);
});
