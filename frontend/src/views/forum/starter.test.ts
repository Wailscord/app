import { expect, test } from "vitest";
import type { Channel, Message } from "@/discord/types";
import { request } from "@/platform/mock";
import { uploadAttachments } from "@/platform/mock/discord";
import { G } from "@/platform/mock/fixtures/guilds";
import { mockState } from "@/platform/mock/state";

const parent = G.lounge.ch.help;
const path = `/channels/${parent}/threads?use_nested_fields=true`;

test("a file-only starter is available on both the forum card and the opened thread", () => {
  const attachments = uploadAttachments(parent, [{ name: "example.txt", contentType: "text/plain", data: "YWJj" }]);
  const created = request("POST", path, null, { name: "Notes", message: { content: "", attachments } });
  const { id } = created.body as Channel;
  try {
    const card = request("POST", `/channels/${parent}/post-data`, null, { thread_ids: [id] });
    const page = request("GET", `/channels/${id}/messages`, null, null).body as Message[];
    expect(page[0]).toMatchObject({ id, content: "", attachments: [{ filename: "example.txt", url: "data:text/plain;base64,YWJj" }] });
    expect(card.body).toMatchObject({ threads: { [id]: { first_message: { id, attachments: page[0].attachments } } } });
  } finally {
    const state = mockState();
    state.channels.delete(id);
    state.guildOf.delete(id);
    state.messages.delete(id);
    const index = G.lounge.threads.findIndex((thread) => thread.id === id);
    if (index >= 0) G.lounge.threads.splice(index, 1);
  }
});

test("a missing upload cannot silently turn into an empty post", () => {
  const result = request("POST", path, null, { name: "Notes", message: { content: "", attachments: [{ uploaded_filename: "missing" }] } });
  expect(result.status).toBe(400);
});
