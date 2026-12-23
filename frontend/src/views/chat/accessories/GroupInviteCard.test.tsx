import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { ChannelType, RelationshipType, type Channel, type User } from "@/discord/types";
import { emit, useChannelStore } from "@/stores";
import { GroupInviteCard } from "./GroupInviteCard";

vi.mock("@/platform/native", () => ({ DiscordService: { request: vi.fn() }, proxied: (url: string) => url }));

const local: Channel = { id: "9", type: ChannelType.GROUP_DM, recipient_ids: ["2", "3"], icon: "private-icon" };
const preview = [{ id: "2", username: "Sender", avatar: "preview-avatar" }, { id: "3", global_name: "Visitor" }];

function render(recipients: Partial<User>[] = preview, own = false) {
  const channel = { id: "9", type: ChannelType.GROUP_DM, icon: "preview-icon", recipients: recipients as User[] };
  return renderToStaticMarkup(<GroupInviteCard invite={{ code: "room", type: 1, channel }} own={own} activate={vi.fn()} />);
}

beforeEach(() => {
  emit("READY", { user: { id: "1", username: "Viewer" }, guilds: [], session_id: "session", auth_session_id_hash: "account",
    users: [{ id: "2", username: "Friend", avatar: "private-avatar" }, { id: "3", username: "Other", global_name: "Guest" }] });
  emit("RELATIONSHIP_ADD", { id: "2", type: RelationshipType.FRIEND, nickname: "Private nickname" });
  Object.assign(useChannelStore.getInitialState(), useChannelStore.getState());
});
afterEach(() => emit("LOGOUT", null));

test("a group preview never fills partial recipients from local accounts or relationships", () => {
  const html = render();
  expect(html).toContain("Sender, Visitor");
  expect(html).toContain("2 Members");
  expect(html).toContain("Join Group DM");
  expect(html).toContain("/avatars/2/preview-avatar.");
  expect(html).not.toMatch(/Private nickname|Friend|Guest|Viewer|private-avatar/);
  emit("RELATIONSHIP_ADD", { id: "2", type: RelationshipType.BLOCKED });
  expect(render()).toBe("");
});

test("joined groups use current recipients and the viewer, not names or images from the invite", () => {
  emit("CHANNEL_CREATE", local);
  const html = render(preview, true);
  expect(html).toContain("You sent an invite to");
  expect(html).toContain("Private nickname, Guest, and Viewer");
  expect(html).toContain("3 Members");
  expect(html).toContain("/channel-icons/9/private-icon.");
  expect(html).toContain("/avatars/2/private-avatar.");
  expect(html).toMatch(/<button[^>]+disabled/);
  expect(html).toContain("Joined");
  expect(html).not.toMatch(/Sender|Visitor|preview-icon|preview-avatar/);
  emit("RELATIONSHIP_ADD", { id: "3", type: RelationshipType.BLOCKED });
  expect(render([])).toBe("");
});

test.each([
  { flags: 1 << 26 }, { flags: 1 << 16 }, { flags: 1 << 9 }, { is_spam: true }, { type: ChannelType.DM },
  { recipients: [{ id: "4", username: "Unexpected" }] },
])("an inaccessible or conflicting channel cannot become a group invite destination: %o", (change) => {
  emit("CHANNEL_CREATE", { ...local, ...change });
  expect(render()).toBe("");
});

test("missing names, malformed image paths and duplicate IDs cannot falsify the preview", () => {
  const unnamed = render([{ id: "4", avatar: "../private" }]);
  expect(unnamed).toContain("Unnamed");
  expect(unnamed).toContain("1 Member");
  expect(unnamed).not.toContain("../private");
  const overflow = render([...preview, ...preview, { id: "4", username: "Third" }, { id: "5", username: "Fourth" }]);
  expect(overflow).toContain("Sender, Visitor and others");
  expect(overflow).toContain("4 Members");
  expect(overflow).toContain("+1");
  expect(render([{ id: "not-an-id", username: "Unexpected" }])).toBe("");
});
