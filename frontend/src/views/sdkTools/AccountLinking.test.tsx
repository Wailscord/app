import { Button } from "@/components/common/Button";
import { TextButton } from "@/components/common/TextButton";
import { Heading, Text } from "@/components/common/Text";
import type { ActivityLaunchContext } from "@/discord/embeddedActivities";
import { t } from "@/i18n";
import { ME } from "@/platform/mock/fixtures/users";
import { buildSnapshot } from "@/platform/mock/snapshot";
import { SESSION_ID } from "@/platform/mock/session";
import { createState } from "@/platform/mock/state";
import { emit } from "@/stores/dispatcher";
import { useEmbeddedActivitiesStore } from "@/stores/embeddedActivities";
import { useGameApplicationCommands, type GameApplicationCommands } from "@/stores/gameApplications";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { AccountLinking } from "./AccountLinking";

const bridge = vi.hoisted(() => ({ gameApplication: vi.fn(), startGameAuthorization: vi.fn(), request: vi.fn(), confirm: vi.fn() }));
vi.mock("@/platform/native", () => ({ AppService: bridge, DiscordService: bridge, isMock: false, proxied: (url: string) => url }));
vi.mock("@/views/links/ConfirmExternalLink", () => ({ confirmExternalLink: bridge.confirm }));
vi.mock("@/views/activities/dialogs", () => ({}));
vi.mock("@/views/menus/alert", () => ({}));
vi.mock("@/components/common", () => ({ Button, Heading, Text, TextButton, Anchor: "a" }));

const metadata = { id: "100", name: "Game", type: 5, linked_games: [{ id: "150", type: 2, application: { id: "150", name: "Official", parent_id: "200" } }] };
const web = { applicationId: "100", connectionApplicationId: "150", isConnected: false, isLaunchable: false, canAuthorizeRPC: false,
  connectionEntrypointUrl: "https://example.invalid/link" };
const grant = { id: "900", application: { id: "200", name: "Parent" }, scopes: ["identify"] };
const disable = (flows: string[]) => emit("ACCOUNT_LINK_DEVTOOLS_SET_GLOBALLY_DISBLED_FLOWS", { flows });
const page = () => renderToStaticMarkup(<AccountLinking applicationId="100" onBack={vi.fn()} />);
const mutations = () => bridge.request.mock.calls.filter(([method]) => method !== "GET");

function commands() {
  let result!: GameApplicationCommands;
  function Probe() { result = useGameApplicationCommands("100"); return null; }
  renderToStaticMarkup(<Probe />);
  return result;
}

function activity(id: string, sessionId = SESSION_ID) {
  const context: ActivityLaunchContext = {
    accountId: ME.id, sessionId, application: { id, name: "Game", description: "" },
    instance: { application_id: id, launch_id: "700", composite_instance_id: "instance", location: { id: "600", kind: "pc" },
      participants: [{ user_id: ME.id, session_id: sessionId }] },
  };
  useEmbeddedActivitiesStore.getState().connected.set(`${id}:600`, context);
  return context;
}

beforeEach(() => {
  vi.spyOn(React, "useSyncExternalStore").mockImplementation((_subscribe, read) => read());
  emit("READY", buildSnapshot(createState()));
  bridge.gameApplication.mockResolvedValue(web);
  bridge.confirm.mockResolvedValue(true);
  bridge.startGameAuthorization.mockImplementation(async (_account, _session, _id, flow) => flow);
  bridge.request.mockImplementation(async (method: string, path: string) => {
    if (path === "/applications/public") return { status: 200, body: [metadata] };
    if (path === "/oauth2/tokens") return { status: 200, body: [] };
    if (method === "DELETE" || path.endsWith("/leave")) return { status: 204, body: null };
    throw new Error("Unexpected offline request");
  });
});
afterEach(() => {
  disable([]);
  emit("LOGOUT", null);
  vi.restoreAllMocks();
  vi.resetAllMocks();
});

test("unknown capabilities and denied grant reads cannot become a negative diagnosis or enable linking", async () => {
  expect(page()).not.toContain(t("Oyal/m"));
  bridge.gameApplication.mockResolvedValueOnce({ ...web, canAuthorizeRPC: undefined });
  await expect(commands().refresh()).rejects.toThrow();
  expect(page()).not.toContain(t("A8YTO5"));
  emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: "new" });
  bridge.request.mockResolvedValueOnce({ status: 403, body: {} });
  await commands().refresh();
  expect(commands()).toMatchObject({ fetched: false, canStartAuthorization: false });
  expect(page()).toContain(t("62f4nE"));
  expect(page()).not.toContain(t("Oyal/m"));
  await expect(commands().startAuthorization()).rejects.toMatchObject({ name: "AbortError" });
  expect(bridge.confirm).not.toHaveBeenCalled();
  await commands().refresh();
  expect(page()).toContain(t("Oyal/m"));
});

test.each(["?access_token=private", "#refresh_token=private"])("a credential-bearing URL is neither shown nor dispatched (%s)", async (suffix) => {
  bridge.gameApplication.mockResolvedValue({ ...web, connectionEntrypointUrl: web.connectionEntrypointUrl + suffix });
  await expect(commands().refresh()).rejects.toThrow();
  expect(page()).not.toContain("private");
  expect(commands().canStartAuthorization).toBe(false);
  expect(bridge.confirm).not.toHaveBeenCalled();
});

test("connection alone warns about the missing RPC callback and falls back to web", async () => {
  bridge.gameApplication.mockResolvedValue({ ...web, isConnected: true });
  await commands().refresh();
  const markup = page();
  expect(markup).toContain(t("aTULMB"));
  expect(markup).toContain("https://discord.com/developers/docs/discord-social-sdk/how-to/debug-log");
  expect(markup).toContain(web.connectionEntrypointUrl);
  expect(commands().chosenFlow).toBe("web");
  disable(["web"]);
  expect(page()).toContain(t("mgsmfY"));
  expect(page()).toContain(t("eg0mNa"));
  expect(commands().canStartAuthorization).toBe(false);
});

test("only a native subscription prefers RPC and dispatch cannot create a grant", async () => {
  bridge.gameApplication.mockResolvedValue({ ...web, canAuthorizeRPC: true });
  await commands().refresh();
  expect(commands().chosenFlow).toBe("rpc");
  await commands().startAuthorization();
  expect(bridge.startGameAuthorization).toHaveBeenCalledWith(ME.id, SESSION_ID, "100", "rpc", "150");
  expect(bridge.confirm).not.toHaveBeenCalled();
  expect(commands().hasAlreadyLinked).toBe(false);
  disable(["rpc"]);
  await commands().startAuthorization();
  expect(bridge.confirm.mock.calls[0][0].href).toBe(web.connectionEntrypointUrl);
  expect(bridge.startGameAuthorization).toHaveBeenLastCalledWith(ME.id, SESSION_ID, "100", "web", web.connectionEntrypointUrl);
  emit("OAUTH2_TOKEN_CREATE", { ...grant, application: { id: "150" } });
  expect(commands().hasAlreadyLinked).toBe(false);
  emit("OAUTH2_TOKEN_CREATE", grant);
  expect(page()).toContain(t("pss/wa"));
});

test.each(["denied", "closed", "disabled", "linked", "new session"])("web confirmation cannot outlive its review: %s", async (reason) => {
  await commands().refresh();
  const controller = new AbortController();
  bridge.confirm.mockImplementation(async () => {
    if (reason === "closed") controller.abort();
    if (reason === "disabled") disable(["web"]);
    if (reason === "linked") emit("OAUTH2_TOKEN_CREATE", grant);
    if (reason === "new session") emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: "next" });
    return reason !== "denied";
  });
  await expect(commands().startAuthorization({ signal: controller.signal })).rejects.toMatchObject({ name: "AbortError" });
  expect(bridge.startGameAuthorization).not.toHaveBeenCalled();
});

test("a changed web target or unrelated native connection cannot use the reviewed action", async () => {
  await commands().refresh();
  bridge.gameApplication.mockResolvedValueOnce({ ...web, connectionEntrypointUrl: "https://example.invalid/another" });
  await expect(commands().startAuthorization()).rejects.toMatchObject({ name: "AbortError" });
  expect(bridge.confirm).not.toHaveBeenCalled();
  bridge.gameApplication.mockResolvedValueOnce({ ...web, connectionApplicationId: "200" });
  await commands().refresh();
  expect(commands()).toMatchObject({ canStartAuthorization: false, fetched: false, chosenFlow: null });
});

test("a replaced grant cannot be revoked by a stale button", async () => {
  await commands().refresh();
  emit("OAUTH2_TOKEN_CREATE", grant);
  const previous = commands();
  emit("OAUTH2_TOKEN_CREATE", { ...grant, id: "901" });
  await expect(previous.unlinkAuthorization(new AbortController().signal)).rejects.toMatchObject({ name: "AbortError" });
  expect(mutations()).toEqual([]);
  expect(commands().hasAlreadyLinked).toBe(true);
});

test("revocation targets the newest reviewed parent grant and leaves only this game's current activity", async () => {
  bridge.request.mockResolvedValueOnce({ status: 200, body: [metadata] }).mockResolvedValueOnce({ status: 200, body: [grant, { ...grant, id: "899" }] });
  await commands().refresh();
  activity("150"); activity("100");
  await commands().unlinkAuthorization(new AbortController().signal);
  expect(mutations()).toEqual([
    ["DELETE", "/oauth2/tokens/900", null, undefined],
    ["POST", "/applications/100/activities/600/instances/700/leave", null, { session_id: SESSION_ID }],
  ]);
  expect(commands().hasAlreadyLinked).toBe(false);
  expect(useEmbeddedActivitiesStore.getState().connected.has("150:600")).toBe(true);
});

test("unlink leaves other sessions' activities alone", async () => {
  await commands().refresh();
  emit("OAUTH2_TOKEN_CREATE", grant);
  const remote = activity("100", "another-session");
  await commands().unlinkAuthorization(new AbortController().signal);
  expect(mutations().map(([method]) => method)).toEqual(["DELETE"]);
  expect(useEmbeddedActivitiesStore.getState().connected.get("100:600")).toBe(remote);
});

test("denied revocation keeps the account and activity linked", async () => {
  await commands().refresh();
  emit("OAUTH2_TOKEN_CREATE", grant);
  activity("100");
  bridge.request.mockResolvedValueOnce({ status: 403, body: {} });
  await expect(commands().unlinkAuthorization(new AbortController().signal)).rejects.toMatchObject({ status: 403 });
  expect(commands().hasAlreadyLinked).toBe(true);
  expect(useEmbeddedActivitiesStore.getState().connected.has("100:600")).toBe(true);
});

test("a late revoke cannot update grants or leave an activity after reauthentication", async () => {
  await commands().refresh();
  emit("OAUTH2_TOKEN_CREATE", grant);
  activity("100");
  bridge.request.mockImplementationOnce(async () => {
    emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: "next" });
    await commands().refresh();
    emit("OAUTH2_TOKEN_CREATE", grant);
    return { status: 204, body: null };
  });
  await expect(commands().unlinkAuthorization(new AbortController().signal)).rejects.toMatchObject({ name: "AbortError" });
  expect(commands().hasAlreadyLinked).toBe(true);
  expect(mutations().map(([method]) => method)).toEqual(["DELETE"]);
});
