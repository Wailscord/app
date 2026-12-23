import { afterEach, assert, expect, test, vi } from "vitest";
import { fieldError, initialAnswers, readInteractionModal, submittedComponents, submittedFiles, type InteractionModal } from "@/discord/interactionModal";
import { DMS } from "@/platform/mock/fixtures/dms";
import { Writer } from "@/platform/mock/fixtures/kit";
import { ME, U } from "@/platform/mock/fixtures/users";
import { dispatch, emit } from "../dispatcher";
import { interactComponent, submitInteractionModal } from "./chat";

const request = vi.hoisted(() => vi.fn());
vi.mock("@/platform/native", () => ({ DiscordService: { request, sessionId: async () => "offline" } }));

const form: InteractionModal = {
  id: "10", application_id: "20", channel_id: "30", custom_id: "reply", title: "Reply",
  components: [
    { type: 10, content: "Context" },
    { type: 1, components: [{ type: 4, style: 2, custom_id: "__proto__", value: "Hi", min_length: 2, max_length: 3 }] },
    { type: 18, label: "Tone", component: { type: 3, custom_id: "tone", min_values: 2, max_values: 2, required: false,
      options: [{ label: "Casual", value: "casual", default: true }, { label: "Polite", value: "polite" }] } },
    { type: 18, label: "Channel", component: { type: 8, custom_id: "channel", default_values: [{ id: "42", type: "channel" }] } },
  ],
};

afterEach(() => {
  request.mockReset();
  vi.useRealTimers();
});

test("mixed modal rows preserve user answers without sending display metadata or text blocks", () => {
  const received = readInteractionModal({ ...form, application_id: undefined, application: { id: "20", name: "Pingu" } });
  expect(received?.application_id).toBe("20");
  const sections = received?.components ?? [];
  const answers = initialAnswers(sections);
  const [text, tone] = answers.keys();
  expect(answers.get(text)).toBe("Hi");
  expect(answers.get(tone)).toEqual(["casual"]);
  expect(fieldError(text, "")).toBeTruthy();
  expect(fieldError(text, "x")).toBeTruthy();
  expect(fieldError(text, "long")).toBeTruthy();
  expect(fieldError(text, "yes")).toBeUndefined();
  expect(fieldError(tone, [])).toBeUndefined();
  expect(fieldError(tone, ["casual"])).toBeTruthy();
  expect(fieldError(tone, ["casual", "polite"])).toBeUndefined();
  expect(fieldError(tone, ["casual", "polite", "more"])).toBeTruthy();
  answers.set(text, "yes");
  answers.set(tone, []);
  expect(submittedComponents(sections, answers)).toEqual([
    { type: 1, components: [{ type: 4, custom_id: "__proto__", value: "yes" }] },
    { type: 18, component: { type: 3, custom_id: "tone", values: [] } },
    { type: 18, component: { type: 8, custom_id: "channel", values: ["42"] } },
  ]);
});

test("uploads name their files by place in the form, and the newer inputs keep their own value types", () => {
  const input = (type: number, custom_id: string, rest = {}) => ({ type: 18, component: { type, custom_id, ...rest } });
  const options = [{ label: "A", value: "a" }, { label: "B", value: "b", default: true }];
  const sections = readInteractionModal({ ...form, components: [input(19, "one"), input(19, "two", { max_values: 2 }),
    input(21, "radio", { options }), input(22, "boxes", { options }), input(23, "box"), input(28, "color", { default: 255 })] })?.components;
  assert(sections);
  const answers = initialAnswers(sections);
  const [one, two] = [...answers.keys()];
  const files = ["a.txt", "b.txt", "c.txt"].map((name) => new File([name], name));
  expect(fieldError(one, [])).toBeTruthy();
  expect(fieldError(one, files)).toBeTruthy();
  answers.set(one, [files[0]]);
  answers.set(two, [files[1], files[2]]);
  expect(submittedFiles(answers)).toEqual(files);
  expect(submittedComponents(sections, answers).map(({ component }) => component)).toEqual([
    { type: 19, custom_id: "one", values: [0] }, { type: 19, custom_id: "two", values: [1, 2] }, { type: 21, custom_id: "radio", value: "b" },
    { type: 22, custom_id: "boxes", values: ["b"] }, { type: 23, custom_id: "box", value: false }, { type: 28, custom_id: "color", value: 255 },
  ]);
});

test("incomplete context and unsupported required inputs cannot produce partial forms", () => {
  expect(readInteractionModal({ ...form, channel_id: undefined })).toBeNull();
  const result = readInteractionModal({ ...form, components: [{ type: 18, component: { type: 99, custom_id: "later" } }] });
  expect(result?.components).toBeNull();
});

test("an overflow action opens a modal by interaction ID without sending display metadata", async () => {
  const channel = DMS.pingu;
  const item = { type: 26, style: 1, custom_id: "notify", label: "Remind me" };
  const writer = new Writer(channel.id, null);
  const message = writer.say(1, "pingu", "", { flags: 32768, components: [{ type: 25, groups: [{ components: [item] }] }] });
  emit("READY", { user: ME, guilds: [], private_channels: [channel], cached_messages: { [channel.id]: writer.out } });
  try {
    request.mockImplementationOnce(async (_method, _path, _query, { nonce }) => {
      dispatch({ t: "INTERACTION_CREATE", s: 1, d: { nonce, id: "11" } });
      dispatch({ t: "INTERACTION_MODAL_CREATE", s: 2, d: { id: "11" } });
      return { status: 204, body: null };
    });
    await interactComponent(message, item);
    expect(request).toHaveBeenCalledWith("POST", "/interactions", null, {
      type: 3, application_id: U.pingu.id, session_id: "offline", channel_id: channel.id, guild_id: null,
      message_id: message.id, message_flags: 32768, nonce: expect.stringMatching(/^\d+$/),
      data: { component_type: 26, custom_id: "notify" },
    });
    const pending = interactComponent(message, item);
    emit("MESSAGE_UPDATE", { id: message.id, channel_id: channel.id, components: [] });
    await expect(pending).rejects.toThrow("This interaction failed");
    expect(request).toHaveBeenCalledTimes(1);
  } finally { emit("LOGOUT", {}); }
});

test("forwarded components and disabled app actions cannot submit interactions", async () => {
  const channel = DMS.pingu;
  const writer = new Writer(channel.id, null);
  const button = { type: 2, custom_id: "accept", disabled: true };
  const original = writer.say(2, "pingu", "", { components: [{ type: 1, components: [button] }] });
  const forward = writer.say(1, "me", "", { message_reference: { type: 1 }, message_snapshots: [{ message: original }] });
  emit("READY", { user: ME, guilds: [], private_channels: [channel], cached_messages: { [channel.id]: writer.out } });
  try {
    await expect(interactComponent(original, button)).rejects.toThrow("This interaction failed");
    await expect(interactComponent(forward, { type: 2, custom_id: "accept" })).rejects.toThrow("This interaction failed");
    expect(request).not.toHaveBeenCalled();
  } finally { emit("LOGOUT", {}); }
});

test("a DM submission ignores other interactions and accepts an early gateway result by interaction ID", async () => {
  request.mockImplementationOnce(async (_method, _path, _query, { nonce }) => {
    dispatch({ t: "INTERACTION_FAILURE", s: 1, d: { nonce: "unrelated" } });
    dispatch({ t: "INTERACTION_CREATE", s: 2, d: { nonce, id: "11" } });
    dispatch({ t: "INTERACTION_FAILURE", s: 3, d: { id: "10" } });
    dispatch({ t: "INTERACTION_SUCCESS", s: 4, d: { id: "11" } });
    return { status: 204, body: null };
  });
  const sections = form.components ?? [];
  const components = submittedComponents(sections, initialAnswers(sections));
  await submitInteractionModal(form, components, new AbortController().signal);
  expect(request).toHaveBeenCalledWith("POST", "/interactions", null, {
    type: 5, application_id: "20", channel_id: "30", guild_id: null, nonce: expect.stringMatching(/^\d+$/), session_id: "offline",
    data: { id: "10", custom_id: "reply", components },
  });
});

test("HTTP rejection, gateway failure and cancellation release pending submissions", async () => {
  vi.useFakeTimers();
  const controller = new AbortController();
  request.mockResolvedValueOnce({ status: 400, body: { message: "Expired form" } });
  await expect(submitInteractionModal(form, [], controller.signal)).rejects.toThrow("Expired form");
  request.mockImplementationOnce(async (_method, _path, _query, { nonce }) => {
    dispatch({ t: "INTERACTION_FAILURE", s: 1, d: { nonce } });
    return { status: 204, body: null };
  });
  await expect(submitInteractionModal(form, [], controller.signal)).rejects.toThrow("This interaction failed");
  request.mockResolvedValueOnce({ status: 204, body: null });
  const pending = submitInteractionModal(form, [], controller.signal);
  await vi.advanceTimersByTimeAsync(0);
  controller.abort();
  await expect(pending).rejects.toMatchObject({ name: "AbortError" });
  expect(vi.getTimerCount()).toBe(0);
});

test("HTTP acceptance alone cannot silently close a form when the gateway never answers", async () => {
  vi.useFakeTimers();
  request.mockResolvedValueOnce({ status: 204, body: null });
  const result = expect(submitInteractionModal(form, [], new AbortController().signal)).rejects.toThrow("This interaction failed");
  await vi.runAllTimersAsync();
  await result;
});
