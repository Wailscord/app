import { afterEach, expect, test } from "vitest";
import { emit } from "@/stores/dispatcher";
import { useComposerStore } from "./store";
import { beginTrayTransfer, useTrayProgress } from "./transferProgress";

const composer = useComposerStore.getState;
const progress = useTrayProgress.getState;

function start(id: string) {
  if (!composer().uploads[id]) composer().addUploads(id, [new File(["test"], "sample.txt")]);
  const files = composer().uploads[id];
  if (!files) throw new Error("Missing test files");
  useComposerStore.setState({ uploading: { ...composer().uploading, [id]: { files } } });
  const transfer = beginTrayTransfer(id, 4);
  const active = progress()[id];
  if (!active) throw new Error("Missing test transfer");
  return { ...transfer, files, cancel: active.cancel };
}

afterEach(() => emit("LOGOUT", null));

test("cancel keeps the selection and retry issue, without stopping another channel", () => {
  const first = start("1");
  const second = start("2");
  const files = composer().uploads["1"];
  const issue = { message: "retry", retry: true };
  composer().setUploadIssue("1", issue);
  first.cancel();
  expect(first.signal.aborted).toBe(true);
  expect(composer().uploading["1"]).toBeUndefined();
  expect(composer().uploads["1"]).toBe(files);
  expect(composer().uploadIssues["1"]).toBe(issue);
  expect(progress()["1"]).toBeUndefined();
  expect(second.signal.aborted).toBe(false);
  second.advance(3);
  expect(progress()["2"]?.sentBytes).toBe(3);
});

test("a retry with identical files ignores stale cancel, progress and finish callbacks", () => {
  const first = start("1");
  const next = start("1");
  expect(first.signal.aborted).toBe(true);
  next.advance(2);
  first.cancel();
  first.advance(4);
  first.finish();
  next.advance(1);
  expect(next.signal.aborted).toBe(false);
  expect(progress()["1"]?.sentBytes).toBe(2);
  next.advance(4);
  expect(progress()["1"]).toMatchObject({ sentBytes: 4, totalBytes: 4 });
  next.finish();
  expect(progress()["1"]).toBeUndefined();
  expect(composer().uploading["1"]?.files).toBe(composer().uploads["1"]);
  composer().clearUploads("1");
  expect(next.signal.aborted).toBe(false);
});

test("appending a file keeps the job, editing a submitted file aborts it", () => {
  const transfer = start("1");
  composer().addUploads("1", [new File(["next"], "later.txt")]);
  expect(transfer.signal.aborted).toBe(false);
  composer().updateUpload("1", transfer.files[0].id, { description: "changed" });
  expect(transfer.signal.aborted).toBe(true);
  expect(progress()["1"]).toBeUndefined();
});

test.each(["AUTH_SESSION_CHANGE", "LOGOUT"])("%s invalidates even a finalizing transfer", event => {
  const transfer = start("1");
  transfer.advance(4);
  emit(event, {});
  expect(transfer.signal.aborted).toBe(true);
  expect(composer().uploading["1"]).toBeUndefined();
  expect(progress()["1"]).toBeUndefined();
});
