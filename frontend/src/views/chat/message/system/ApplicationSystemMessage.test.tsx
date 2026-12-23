import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test, vi } from "vitest";
import type { Channel, Message } from "@/discord/types";
import { ApplicationSystemMessage } from "./ApplicationSystemMessage";

vi.mock("@/stores", () => ({
  useUser: () => ({ id: "author", username: "Live author" }),
  useMember: () => undefined,
  useRelationship: () => undefined,
}));
vi.mock("../Header", () => ({
  Username: ({ user }: { user: { username: string } }) => <span>{user.username}</span>,
  MessageTimestamp: () => <time>12:00</time>,
}));
vi.mock("@/components/common", () => ({
  Popout: ({ children, renderPopout }: { children: ReactNode; renderPopout: (props: { closePopout: () => void }) => ReactNode }) => <>{children}{renderPopout({ closePopout: () => {} })}</>,
}));
vi.mock("@/views/profile", () => ({
  UserPopout: ({ userId }: { userId: string }) => <aside data-profile-user={userId} />,
}));

const channel = { id: "channel", type: 1 } as Channel;
const application = { id: "application-id", name: "Calendar", bot: { id: "different-bot-id", username: "Calendar bot", discriminator: "0", global_name: null, avatar: null } };
function render(type: number, app: Message["application"], compact = false) {
  const message = { id: "message", author: { id: "author", username: "Old author" }, type, application: app, application_id: "unrelated-id", timestamp: "2026-12-17T12:00:00Z" } as Message;
  return renderToStaticMarkup(<ApplicationSystemMessage message={message} channel={channel} compact={compact} />);
}

test.each([false, true])("premium notification preserves app and deleted copy without a purchase or app-profile action (compact=%s)", (compact) => {
  const present = render(32, application, compact);
  expect(present).toContain("Live author</span> upgraded Calendar to premium for this server! 🎉");
  expect(present).not.toMatch(/<button|data-profile-user/);
  expect(render(32, undefined, compact)).toContain("Live author</span> upgraded a deleted application to premium for this server! 🎉");
});

test.each([[33, "added", "8b9de960da063cb9.svg"], [34, "removed", "53e42368b1409f1a.svg"]] as const)("integration %s uses the correct direction, icon and bot identity", (type, verb, icon) => {
  const present = render(type, application);
  expect(present).toContain(`Live author</span> ${verb} the `);
  expect(present).toContain('class="applicationSystemName">Calendar</button>');
  expect(present).toContain('data-profile-user="different-bot-id"');
  expect(present).not.toMatch(/data-profile-user="(?:application-id|unrelated-id)"/);
  expect(present).toContain(icon);
  expect(present).toContain('href="https://support.discord.com/hc/en-us/articles/15104189280151"');
  const deleted = render(type, undefined, true);
  expect(deleted).toContain(`Live author</span> ${verb} a deleted application. See our `);
  expect(deleted).not.toMatch(/applicationSystemName|data-profile-user/);
});

test("an application without a bot keeps its name as text, without inventing a user identity", () => {
  const html = render(33, { id: "application-id", name: "Calendar" });
  expect(html).toContain(" added the Calendar app. See our ");
  expect(html).not.toMatch(/applicationSystemName|data-profile-user/);
});
