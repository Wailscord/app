import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, test, vi } from "vitest";
import { ChannelType, RelationshipType, type Channel, type User } from "@/discord/types";
import { emit, mergeSettingsLocal, useUserStore } from "@/stores";
import { DMAvatar } from "./DMAvatar";

vi.mock("@/platform/native", () => ({ AppService: {}, DiscordService: {}, proxied: (url: string) => url }));

const ada: User = { id: "2", username: "Ada", discriminator: "0", avatar: "a_ada", global_name: null };
const dm: Channel = { id: "10", type: ChannelType.DM, recipient_ids: [ada.id] };
afterEach(() => emit("LOGOUT", null));

test("the group stack keeps channel order while presence and typing include other recipients but not me", () => {
  useUserStore.setState({ currentUserId: "1" });
  const group: Channel = {
    id: "11", type: ChannelType.GROUP_DM, recipient_ids: ["1", "3", "2", "4"],
    recipients: [ada, { ...ada, id: "3", avatar: "a_max" }, { ...ada, id: "4", avatar: "a_sue" }],
  };
  const render = (icon?: string) => renderToStaticMarkup(<DMAvatar channel={{ ...group, icon }} active />);
  emit("TYPING_START", { channel_id: group.id, user_id: "1" });
  expect(render()).not.toMatch(/Someone is typing|svg-mask-status-online/);
  emit("PRESENCE_UPDATE", { user: { id: "4" }, status: "online" });
  const html = render();
  expect(html).toMatch(/avatars\/3\/a_max.*avatars\/2\/a_ada/);
  expect(html).not.toMatch(/a_sue|animated=true/);
  expect(html).toContain("svg-mask-status-online");
  expect(render("group_photo")).toContain("channel-icons/11/group_photo");
  expect(render("group_photo")).not.toContain("a_max");
  emit("TYPING_START", { channel_id: group.id, user_id: "4" });
  expect(render()).toContain("Someone is typing");
  expect(render("group_photo")).toContain("Someone is typing");
  emit("RELATIONSHIP_IGNORE_USER_SUCCESS", { userId: "4" });
  expect(render()).not.toContain("Someone is typing");
});

test("mobile-only presence, streaming and typing change without leaking blocked or system activity", () => {
  const render = (user = ada) => renderToStaticMarkup(<DMAvatar channel={dm} user={user} active={false} />);
  const presence = { user: { id: ada.id }, status: "online", client_status: { mobile: "online" } };
  emit("PRESENCE_UPDATE", presence);
  expect(render()).toContain("Ada, Online via mobile");
  emit("PRESENCE_UPDATE", { ...presence, client_status: { mobile: "online", desktop: "online" } });
  expect(render()).toContain('aria-label="Ada, Online"');
  emit("PRESENCE_UPDATE", { ...presence, activities: [{ name: "Stream", type: 1, url: "https://www.twitch.tv/ada" }] });
  expect(render()).toContain("Ada, Streaming");
  emit("TYPING_START", { channel_id: dm.id, user_id: ada.id });
  expect(render()).toContain("Ada, Typing...");
  expect(render({ ...ada, system: true })).not.toMatch(/Typing|Streaming|svg-mask-status-/);
  emit("RELATIONSHIP_ADD", { id: ada.id, type: RelationshipType.BLOCKED, user: ada });
  expect(render()).not.toMatch(/Typing|Streaming/);
});

test("avatar and decoration motion require an active row and autoplay, and expired decorations disappear", () => {
  const render = (active: boolean, expires_at?: number) => renderToStaticMarkup(<DMAvatar channel={dm} active={active}
    user={{ ...ada, avatar_decoration_data: { asset: "a_frame", expires_at } }} />);
  expect(render(true)).toContain("animated=true");
  expect(render(true)).toContain("passthrough=true");
  expect(render(false)).not.toMatch(/animated=true|passthrough=true/);
  expect(render(true, 1)).not.toContain("a_frame");
  mergeSettingsLocal({ textAndImages: { gifAutoPlay: false } });
  expect(render(true)).not.toMatch(/animated=true|passthrough=true/);
});
