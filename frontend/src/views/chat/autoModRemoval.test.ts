import { afterEach, expect, test, vi } from "vitest";
import { useContributions } from "@/extensions/registry";
import type { Message } from "@/discord/types";
import { emit } from "@/stores/dispatcher";
import { getSelectedChannelId } from "@/stores/selected";
import "./autoModRemoval";

vi.mock("@/stores/selected", async (original) => ({ ...await original<object>(), getSelectedChannelId: vi.fn(() => "11") }));
vi.mock("./MessagePreview", () => ({ MessagePreview: "preview" }));
vi.mock("@/stores/channel", async (original) => ({ ...await original<object>(), getChannel: (id: string) => ({ id, name: "general" }) }));

const shown = () => { const { modals, toasts } = useContributions.getState(); return [modals.length, toasts.length]; };
const message = { id: "5", channel_id: "11" } as Message;
afterEach(() => useContributions.setState({ modals: [], toasts: [] }));

test("a removed message is announced only where the reader cannot see its notice", () => {
  emit("AUTO_MODERATION_CONTENT_DELETED", { message, notice: "No spam" });
  expect(shown()).toEqual([0, 0]);
  vi.mocked(getSelectedChannelId).mockReturnValue("12");
  emit("AUTO_MODERATION_CONTENT_DELETED", { message, notice: "No spam" });
  expect(shown()).toEqual([0, 1]);
  emit("AUTO_MODERATION_CONTENT_DELETED", { message, thread: { id: "9", name: "Post" }, notice: "No spam" });
  emit("AUTO_MODERATION_CONTENT_DELETED", { notice: "No spam" });
  expect(shown()).toEqual([2, 1]);
});
