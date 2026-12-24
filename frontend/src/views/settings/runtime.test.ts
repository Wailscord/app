import { afterEach, expect, test } from "vitest";
import { appCall } from "@/platform/mock/app";
import type { BootInfo, UpdateStatus } from "@/platform/types";
import { pendingWarning, recordBoot, recordRelease, requiredUpdateMessage, useSettingsRuntime } from "./runtime";

const boot = appCall("Boot", []) as BootInfo;
if (!boot.update) throw new Error("Missing mock startup release");
const initial: UpdateStatus = {
  ...boot.update, checkedAt: "2026-01-02T03:04:05.001123Z", releaseSince: "2026-01-02T03:04:05.001123Z", hostOutdated: true,
  latestHost: "0.0.428", level: "host-changed",
};

afterEach(() => useSettingsRuntime.setState(useSettingsRuntime.getInitialState()));

test("a newer update event beats a delayed boot or manual check before sign-in", () => {
  const checkedAt = "2026-01-02T03:04:05.001124Z";
  const latest = { ...initial, latestHost: "0.0.429", checkedAt, releaseSince: checkedAt };
  recordRelease(latest);
  expect(recordBoot({ ...boot, update: initial, stage: "login" })).toBe("update-gate");
  recordRelease({ ...initial, level: "none", hostOutdated: false });
  expect(useSettingsRuntime.getState().update?.latestHost).toBe("0.0.429");
  expect(pendingWarning()).toBe(true);
});

test("a required update reopens the warning for the same version", () => {
  const optional = { ...initial, hostRequired: false };
  expect(recordBoot({ ...boot, update: optional, stage: "login" })).toBe("login");
  expect(pendingWarning()).toBe(false);
  const checkedAt = "2026-01-02T03:05:00Z";
  const required = { ...initial, hostRequired: true, checkedAt, releaseSince: checkedAt };
  recordRelease(required);
  expect(pendingWarning()).toBe(true);
  expect(useSettingsRuntime.getState().dismissed).toBe("");
  expect(requiredUpdateMessage(required)).toBe("Discord requires a desktop update.");
});

test("required flags apply only to changed public releases", () => {
  const local = { ...initial, hostOutdated: false, localHostAhead: true, hostRequired: true };
  expect(requiredUpdateMessage(local)).toBe("");
  expect(requiredUpdateMessage({ ...local, modulesOutdated: true })).toBe("Discord requires a desktop update.");
});

test("ignoring the shown release opens the client, and the next release warns again", () => {
  expect(recordBoot({ ...boot, stage: "update-gate", update: initial })).toBe("update-gate");
  expect(recordBoot({ ...boot, stage: "login", update: { ...initial, ignored: true } })).toBe("login");
  expect(pendingWarning()).toBe(false);
  const checkedAt = "2026-01-02T04:04:05Z";
  recordRelease({ ...initial, latestHost: "0.0.429", checkedAt, releaseSince: checkedAt });
  expect(pendingWarning()).toBe(true);
});

test("closing the notice does not approve signing in, even after another check", () => {
  recordRelease(initial);
  useSettingsRuntime.setState({ dismissed: initial.releaseSince });
  recordRelease({ ...initial, checkedAt: "2026-01-02T04:04:05Z" });
  expect(useSettingsRuntime.getState().dismissed).toBe(initial.releaseSince);
  expect(pendingWarning()).toBe(true);
  expect(recordBoot({ ...boot, stage: "login", update: initial })).toBe("login");
  expect(pendingWarning()).toBe(false);
});

test("consent to an incomplete local check survives a recheck of the same release", () => {
  const failure: UpdateStatus = {
    ...initial, level: "none", hostOutdated: false, latestHost: initial.pinned.hostVersion,
    errors: ["Could not read the installed Discord app.asar"],
  };
  expect(recordBoot({ ...boot, stage: "update-gate", update: failure })).toBe("update-gate");
  expect(pendingWarning()).toBe(true);
  recordRelease({ ...failure, checkedAt: "2026-01-02T04:04:05Z" });
  expect(recordBoot({ ...boot, stage: "login", update: failure })).toBe("login");
  expect(pendingWarning()).toBe(false);
  recordRelease({ ...failure, checkedAt: "2026-01-02T05:04:05Z" });
  expect(pendingWarning()).toBe(false);
});

test.each(["login", "connecting", "connected"] as const)("a late %s result cannot accept a recurring outage", (stage) => {
  const outage: UpdateStatus = { ...initial, level: "none", hostOutdated: false, latestHost: "", errors: ["offline"] };
  const recovery = "2026-01-02T04:04:05Z";
  const relapse = "2026-01-02T05:04:05Z";
  recordRelease(outage);
  recordRelease({ ...outage, errors: [], checkedAt: recovery, releaseSince: recovery });
  expect(pendingWarning()).toBe(false);
  recordRelease({ ...outage, checkedAt: relapse, releaseSince: relapse });
  expect(recordBoot({ ...boot, stage, update: outage })).toBe("update-gate");
  expect(pendingWarning()).toBe(true);
});
