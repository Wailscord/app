import { afterEach, expect, test, vi } from "vitest";
import { usesIncodeSDK, verificationTarget } from "./ageVerificationProvider";

const hosted = "https://review.example.invalid/widget?request=1#step";
const parameters = {
  api_url: "https://sdk.example.invalid/api/", method: 1 as const,
  consent_id: "consent", interview_id: "interview", session_token: "session",
};
const incode = { verification_vendor_name: "INCODE", verification_webview_url: hosted, incode_parameters: parameters };

afterEach(() => vi.unstubAllGlobals());

test("hosted Incode uses only the supplied webview, not native credentials", () => {
  expect(verificationTarget(incode, false)).toBe(hosted);
  expect(verificationTarget({ ...incode, incode_parameters: undefined }, false)).toBe(hosted);
  expect(() => verificationTarget({ ...incode, verification_webview_url: undefined }, false)).toThrow(/webview URL/);
});

test.each(["K_ID", "GOOGLE_WALLET", undefined])("%s stays hosted even for SDK-assigned accounts", (vendor) => {
  expect(verificationTarget({ ...incode, verification_vendor_name: vendor }, true)).toBe(hosted);
});

test.each([1, 2] as const)("the SDK receives only the fields needed for method %i", (method) => {
  const session = { ...parameters, method, extra: "unrelated" };
  expect(verificationTarget({ ...incode, incode_parameters: session }, true)).toEqual({ ...parameters, method });
});

test.each([undefined, { ...parameters, session_token: "" }, { ...parameters, consent_id: " " },
  { ...parameters, interview_id: "" }, { ...parameters, api_url: "http://sdk.example.invalid" }])(
  "an incomplete SDK session cannot silently fall back to a hosted check", (session) => {
    expect(() => verificationTarget({ ...incode, incode_parameters: session }, true)).toThrow(/verification/);
  },
);

test("the V2 vendor, not the method number, identifies native-only choices", () => {
  for (const vendor of [3, "INCODE"]) {
    expect(usesIncodeSDK(vendor, true)).toBe(true);
    expect(usesIncodeSDK(vendor, false)).toBe(false);
  }
  for (const vendor of [1, 2, 4, 5, "K_ID"]) expect(usesIncodeSDK(vendor, true)).toBe(false);
});

test.each(["/local", "https:bad.invalid", "https:///bad.invalid", "https://bad.invalid\\@review.example.invalid",
  "https://bad.invalid/\nstart", "https://user:password@bad.invalid", "https://wails.localhost", "https://localhost",
  "https://0x7f000001/", "https://[::1]", "http://review.example.invalid", "https://app.example.invalid/frame"])(
  "the hosted branch rejects %s before mounting a frame", (url) => {
    vi.stubGlobal("location", new URL("https://app.example.invalid/settings"));
    expect(() => verificationTarget({ verification_webview_url: url }, false)).toThrow(/webview URL/);
  },
);
