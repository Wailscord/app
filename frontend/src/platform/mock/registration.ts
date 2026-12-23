import type { LoginResult, PasswordRecovery, PasswordReset, PhoneProof, Registration, RegistrationOptions, UsernameCheck } from "../types";

const query = globalThis.location?.search;
const taken = new Set(["admin", "discord", "nova", "taken"]);
const resetToken = "mock-reset-token";
const smsCode = "123456";
let authorized = false;

function options(): RegistrationOptions {
  const mode = new URLSearchParams(query).get("register");
  return { location: {
    consent_required: mode === "consent", country_code: mode === "consent" ? "NL" : "US", minimum_age: mode === "consent" ? 16 : 13,
    promotional_email_opt_in: { required: true, pre_checked: mode !== "consent" },
  } };
}

function register(form: Registration, complete: () => LoginResult): LoginResult {
  const fieldErrors: Record<string, string> = {};
  if (!form.invite && form.email.startsWith("used@")) fieldErrors.email = "Email is already registered.";
  if (!form.invite && form.password.length < 8) fieldErrors.password = "Must be 8 or more in length.";
  if (taken.has(form.username)) fieldErrors.username = "Username is unavailable.";
  const mode = new URLSearchParams(query).get("register");
  if (mode === "minor") fieldErrors.date_of_birth = "You need to be 13 or older in order to use Discord.";
  if (Object.keys(fieldErrors).length) return { done: false, fieldErrors };
  if (mode === "limited") return { done: false, error: "You are registering too quickly.", retryAfter: 5 };
  return complete();
}

export function registrationCall(method: string, args: unknown[], complete: () => LoginResult): unknown {
  switch (method) {
    case "RegistrationOptions": return options();
    case "SuggestUsername": return `${String(args[0]).toLowerCase().replaceAll(/[^a-z0-9]/g, "") || "wumpus"}_27`;
    case "CheckUsername": return { taken: taken.has(String(args[0])) } satisfies UsernameCheck;
    default: return register(args[0] as Registration, complete);
  }
}

export function loginStatus(login: string, password: string): LoginResult["status"] {
  if (password === "disabled" || password === "deletion" || password === "suspended") return password;
  if (password === "location" && !login.includes("@") && !authorized) return "phone";
}

export function forgotPassword(login: string): PasswordRecovery {
  if (!login.trim()) return { fieldErrors: { login: "This field is required" } };
  if (login.startsWith("unknown@")) return { fieldErrors: { login: "Email does not exist." } };
  if (!login.includes("@")) return { phone: true };
  return login.startsWith("link@") ? { oneTimeLogin: true } : {};
}

export function verifyPhone(code: string, authorize: boolean): PhoneProof {
  if (code !== smsCode) return { error: "Invalid phone verification code." };
  if (!authorize) return { token: resetToken };
  authorized = true;
  return {};
}

export function resetPassword(reset: PasswordReset, challenge: (methods: string[]) => LoginResult, complete: () => LoginResult): LoginResult {
  if (reset.token !== resetToken) return { done: false, error: "Invalid token." };
  if (reset.password.length < 8) return { done: false, fieldErrors: { password: "Must be 8 or more in length." } };
  if (reset.ticket) return reset.code === smsCode ? complete() : { done: false, error: "Invalid two-factor code." };
  if (reset.password.startsWith("mfa")) return challenge(["totp", "backup"]);
  return reset.password.startsWith("signout") ? { done: false, status: "login" } : complete();
}
