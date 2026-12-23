import { afterEach, expect, test } from "vitest";
import { emit } from "./dispatcher";
import { resumeGatewaySession, useLurkingStore } from "./lurking";

function resumedConnection() {
  emit("READY", { session_id: "original-session" });
  const originalGeneration = useLurkingStore.getState().generation;
  emit("CONNECTION_CLOSED", null);
  emit("CONNECTION_OPEN", null);
  return originalGeneration;
}
afterEach(() => emit("LOGOUT", {}));

test("resume reacquires the live session without restoring the previous connection generation", async () => {
  const originalGeneration = resumedConnection();
  const generation = useLurkingStore.getState().generation;
  expect(useLurkingStore.getState().sessionId).toBe("");
  await resumeGatewaySession(async () => "live-resumed-session");
  expect(useLurkingStore.getState()).toMatchObject({ connected: true, sessionId: "live-resumed-session", generation });
  expect(generation).not.toBe(originalGeneration);
});

test.each(["READY", "LOGOUT", "CONNECTION_CLOSED"])("a late session lookup cannot repopulate state after %s", async (event) => {
  resumedConnection();
  const pending = resumeGatewaySession(async () => {
    emit(event, event === "READY" ? { session_id: "replacement-session" } : {});
    return "obsolete-session";
  });
  const { generation, sessionId, connected } = useLurkingStore.getState();
  await pending;
  expect(useLurkingStore.getState()).toMatchObject({ generation, sessionId, connected });
  expect(sessionId).not.toBe("obsolete-session");
});

test("an empty or failed native session read cannot invent a resumed session", async () => {
  resumedConnection();
  await resumeGatewaySession(async () => "");
  expect(useLurkingStore.getState().sessionId).toBe("");
  await expect(resumeGatewaySession(async () => { throw new Error("Gateway unavailable"); })).rejects.toThrow("Gateway unavailable");
  expect(useLurkingStore.getState().sessionId).toBe("");
});
