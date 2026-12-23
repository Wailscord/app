import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, test, vi } from "vitest";
import type { User } from "@/discord/types";
import { emit } from "@/stores";
import { useMemberStore } from "@/stores/member";
import { VoiceInviteCard, type VoiceInviteCardProps } from "./VoiceInviteCard";

vi.mock("@/platform/native", () => ({ DiscordService: { request: vi.fn() }, proxied: (url: string) => url }));
vi.mock("@/components/common/useReducedMotion", () => ({ useReducedMotion: () => true }));

const author: User = { id: "2", username: "Sender", discriminator: "0", global_name: null, avatar: "user-avatar" };
const other: User = { id: "3", username: "Other", discriminator: "0", global_name: null, avatar: null };
function render(props: Partial<VoiceInviteCardProps> = {}) {
  return renderToStaticMarkup(<VoiceInviteCard channel={{ id: "10", guild_id: "20", type: 2, name: "Lounge" }} guild={{ id: "20", name: "Friends" }} users={[]} authorId="2" own={false} connected={false} disabled={false} onJoin={vi.fn()} onVisit={vi.fn()} {...props} />);
}
afterEach(() => {
  emit("LOGOUT", null);
  Object.assign(useMemberStore.getInitialState(), useMemberStore.getState());
});

test("empty cards distinguish sent and received invitations and explain the empty room", () => {
  expect(render()).toContain("Invited you to join voice");
  expect(render({ own: true })).toContain("Sent an invite to join voice");
  expect(render()).toContain("No one is currently in voice");
  expect(render()).toContain("Only server members can see who&#x27;s in voice");
  expect(render()).toContain("Friends / Lounge");
});

test.each([
  { users: [author], own: false, label: "Invited you to join them  in voice" },
  { users: [author, other], own: false, label: "Invited you to join them and 1 other in voice" },
  { users: [author, other], own: true, label: "Sent an invite to join you and 1 other in voice" },
  { users: [other], own: false, label: "Invited you to join 1 other in voice" },
  { users: [other], own: true, label: "Sent an invite to join 1 other in voice" },
])("participant labels reflect the author and ownership: $label", ({ label, ...props }) => {
  const html = render(props);
  expect(html).toContain(label);
  expect(html).not.toContain("No one is currently in voice");
});

test("only rooms above four participants use overflow, counting every undisplayed face", () => {
  const users = Array.from({ length: 5 }, (_, i) => ({ ...other, id: String(i + 2), username: `Member ${i}` }));
  expect(render({ users: users.slice(0, 4) })).not.toContain("voiceInviteOverflow");
  const html = render({ users });
  expect(html).toContain("+2");
  expect(html).toContain("5 Members");
  expect(html).toContain("Member 2");
  expect(html).not.toContain("Member 3");
  const many = Array.from({ length: 103 }, (_, i) => ({ ...other, id: String(i + 2), username: `Member ${i}` }));
  expect(render({ users: many })).toContain("&gt;99");
});

test("disabled and accepting cards cannot offer an enabled join, while connected cards say Open", () => {
  expect(render({ disabled: true })).toMatch(/<button[^>]+disabled[^>]*>.*Join Voice/s);
  expect(render({ joining: true })).toMatch(/<button[^>]+disabled[^>]*>.*Join Voice/s);
  expect(render({ connected: true })).toContain("Open");
  expect(render({ connected: true })).not.toContain("Join Voice");
});

test("authorized faces use their server nickname and server avatar without motion", () => {
  emit("GUILD_MEMBER_ADD", { guild_id: "20", user: author, nick: "Server name", avatar: "server-avatar", roles: [] });
  Object.assign(useMemberStore.getInitialState(), useMemberStore.getState());
  const html = render({ users: [author] });
  expect(html).toContain("Server name");
  expect(html).toContain("/guilds/20/users/2/avatars/server-avatar.webp");
  expect(html).not.toContain("/avatars/2/user-avatar");
  expect(html).toContain("transform:none");
});
