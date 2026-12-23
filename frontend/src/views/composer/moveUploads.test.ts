import { expect, test, vi } from "vitest";
import { useComposerStore } from "./store";

vi.mock("@/platform/native", () => ({ DiscordService: {}, AppService: {}, proxied: (url: string) => url }));

test("files picked for a new thread follow it and leave the form empty", () => {
  const store = useComposerStore.getState();
  store.addUploads("new-thread:1", [new File(["a"], "a.txt")]);
  const files = useComposerStore.getState().uploads["new-thread:1"];
  store.moveUploads("new-thread:1", "2");
  store.clearUploads("new-thread:1");
  expect(useComposerStore.getState().uploads["2"]).toBe(files);
  expect(useComposerStore.getState().uploads["new-thread:1"]).toBeUndefined();
});
