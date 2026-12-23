import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { LoginResult, PasswordRecovery } from "@/platform/types";
import { fullLogin, isLocalPhone } from "./phone";
import { registrationRules } from "./registrationOptions";

beforeEach(() => {
  const storage = new Map<string, string>();
  vi.stubGlobal("sessionStorage", { getItem: storage.get.bind(storage), setItem: storage.set.bind(storage) });
});
afterEach(() => { vi.unstubAllGlobals(); });

test("only a bare number gets the country code", () => {
  const country = { alpha2: "SK", name: "Slovakia", code: "+421" };
  expect(isLocalPhone("90")).toBe(false);
  expect(fullLogin("905123456", country)).toBe("+421905123456");
  expect(fullLogin("905123456", { alpha2: "AS", name: "American Samoa", code: "+1 684" })).toBe("+1905123456");
  expect(fullLogin("+421905123456", country)).toBe("+421905123456");
  expect(fullLogin("905@example.invalid", country)).toBe("905@example.invalid");
});

test("a missing answer requires consent and a late one keeps that decision", () => {
  expect(registrationRules({ location: null }, null).consentRequired).toBe(true);
  expect(registrationRules({ location: { consent_required: false } }, true).consentRequired).toBe(true);
  expect(registrationRules({ location: { consent_required: false, minimum_age: 13 } }, null)).toMatchObject({ consentRequired: false, minimumAge: 13 });
});

test("a disabled account signs in only after the user restores it", async () => {
  vi.resetModules();
  vi.stubGlobal("location", new URL("?mock&stage=login", "http://localhost/"));
  const { appCall } = await import("@/platform/mock/app");
  appCall("Boot", []);
  expect(appCall("ForgotPassword", ["905123456", null, ""]) as PasswordRecovery).toMatchObject({ phone: true });
  expect((appCall("Login", ["demo", "disabled", null, "", false]) as LoginResult).status).toBe("disabled");
  expect((appCall("Login", ["demo", "disabled", null, "", true]) as LoginResult).done).toBe(true);
});
