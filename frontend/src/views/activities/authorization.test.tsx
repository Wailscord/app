import type { ReactElement, ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { WHITEBOARD_APPLICATION_ID as id, WHITEBOARD_SCOPES } from "@/discord/embeddedActivities";
import { ChannelType, type Channel } from "@/discord/types";
import { emit } from "@/stores/dispatcher";
import { authorizeActivity, type ActivityOAuthRequest } from "./dialogs";

type Review = ReactElement<{ submit(): Promise<void>; cancel(): void }>;
const modal = vi.hoisted(() => ({ render: undefined as (() => Review) | undefined, close: vi.fn() }));
const native = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock("@/views/menus/shared", () => ({ openModal: (render: () => Review) => { modal.render = render; return modal.close; } }));
vi.mock("@/components/common", async (load) => ({
  ...await load<object>(),
  Modal: ({ children, footer }: { children: ReactNode; footer: ReactNode }) => <section>{children}<footer>{footer}</footer></section>,
}));
vi.mock("@/platform/native", () => ({ DiscordService: native, proxied: (url: string) => url }));
const context = { accountId: "10", sessionId: "gateway-session" };
const channel: Channel = { id: "101", type: ChannelType.GUILD_SPACE, guild_id: "100" };
const application = { id, name: "Whiteboard", privacy_policy_url: "https://example.org@wrong.example/privacy" };
const request: ActivityOAuthRequest = { clientId: id, scopes: WHITEBOARD_SCOPES, state: "frame", responseType: "code", integrationType: 1 };
const valid = "https://discord.com/oauth2/authorized?state=frame&code=approved";
const ok = (body: unknown) => ({ status: 200, body });
let controller: AbortController;

beforeEach(() => {
  emit("READY", { session_id: context.sessionId, auth_session_id_hash: "same", guilds: [], user: { id: context.accountId, username: "artist", nsfw_allowed: false } });
  modal.render = undefined;
  modal.close.mockReset();
  controller = new AbortController();
  native.request.mockReset().mockResolvedValueOnce(ok({ application, user: { id: context.accountId } })).mockResolvedValueOnce(ok({ disclosures: [1, 2] }));
});
afterEach(() => { controller.abort(); emit("LOGOUT", null); });

async function open(input = request) {
  const result = authorizeActivity(context, channel, input, controller.signal);
  await vi.waitFor(() => expect(modal.render).toBeDefined());
  if (!modal.render) throw new Error("Review unavailable");
  return { review: modal.render(), result };
}
const writes = () => native.request.mock.calls.filter(([method]) => method === "POST").map(([, path]) => path);

test("the account review discloses messaging and developer notices before issuing a code, and cannot be submitted twice", async () => {
  const { review, result } = await open();
  const view = renderToStaticMarkup(review);
  expect(view).toContain("Send you direct messages");
  expect(view).toContain("Developer may show ads");
  expect(view).not.toContain("wrong.example");
  expect(writes()).toEqual([]);
  native.request.mockResolvedValueOnce(ok({ location: valid })).mockResolvedValueOnce(ok(null));
  await Promise.all([review.props.submit(), review.props.submit()]);
  await expect(result).resolves.toEqual({ code: "approved" });
  expect(writes()).toEqual(["/oauth2/authorize", `/applications/${id}/disclosures`]);
});

test("a server review never promises personal messaging access and cancellation retires its confirmation", async () => {
  const { review, result } = await open({ ...request, integrationType: 0 });
  expect(renderToStaticMarkup(review)).not.toContain("Send you direct messages");
  review.props.cancel();
  await expect(result).rejects.toMatchObject({ name: "AbortError" });
  await expect(review.props.submit()).rejects.toMatchObject({ name: "AbortError" });
  expect(writes()).toEqual([]);
});

test("an install without a code still requires review and never returns a credential", async () => {
  const { review, result } = await open({ ...request, responseType: undefined, scopes: ["applications.commands"] });
  native.request.mockResolvedValueOnce(ok({ location: "https://discord.com/oauth2/authorized" })).mockResolvedValueOnce(ok(null));
  await review.props.submit();
  await expect(result).resolves.toEqual({});
  expect(writes()).toEqual(["/oauth2/authorize", `/applications/${id}/disclosures`]);
});

test.each([valid.replace("discord.com", "wrong.example"), valid.replace("frame", "other"), valid.replace("state=frame&", ""),
  valid + "&code=other", valid + "&state=frame", valid + "#other", valid + "&error=denied"])("does not acknowledge or replay a mismatched Activity response %s", async (location) => {
  const { review, result } = await open();
  native.request.mockResolvedValueOnce(ok({ location }));
  await expect(review.props.submit()).rejects.toThrow("Invalid activity authorization response");
  await review.props.submit();
  expect(writes()).toEqual(["/oauth2/authorize"]);
  review.props.cancel();
  await expect(result).rejects.toMatchObject({ name: "AbortError" });
});

test("a failed disclosure receipt never resubmits the grant or returns the code", async () => {
  const { review, result } = await open();
  native.request.mockResolvedValueOnce(ok({ location: valid })).mockResolvedValueOnce({ status: 503, body: {} });
  await expect(review.props.submit()).rejects.toMatchObject({ status: 503 });
  await review.props.submit();
  expect(writes()).toEqual(["/oauth2/authorize", `/applications/${id}/disclosures`]);
  review.props.cancel();
  await expect(result).rejects.toMatchObject({ name: "AbortError" });
});

test("same-hash reauthentication cancels a reviewed request before it can disclose a code", async () => {
  const { review, result } = await open();
  emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: "same" });
  await expect(result).rejects.toMatchObject({ name: "AbortError" });
  await expect(review.props.submit()).rejects.toMatchObject({ name: "AbortError" });
  expect(writes()).toEqual([]);
});

test("a newly restricted application cannot open a review", async () => {
  native.request.mockReset().mockResolvedValueOnce(ok({ application: { ...application, content_classification: { discord_classifications: "1" } },
    user: { id: context.accountId } })).mockResolvedValueOnce(ok({ disclosures: [] }));
  await expect(authorizeActivity(context, channel, request, controller.signal)).rejects.toThrow("authorization details");
  expect(modal.render).toBeUndefined();
  expect(writes()).toEqual([]);
});
