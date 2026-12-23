import type { CurrentUser } from "@/discord/types";
import { api, DiscordAPIError } from "./actions/messages";
import { emit, on } from "./dispatcher";
import { getGuilds } from "./guild";
import { phoneReverificationRequired, requiredVerifications, useRequiredAction } from "./requiredAction";
import { beginAccountUpdate, getCurrentUser, getCurrentUserId } from "./user";

export type AccountCredentialAction = "username" | "email" | "phone" | "claim" | "password" | "disable" | "delete";
export interface AccountRemovalConfirmation { accountId: string; action: "disable" | "delete" }
export type AccountRemovalBlocker = "teams" | "guilds" | null;

const sessions = new Set<AccountCredentialsSession>();
let epoch = 0;

export function credentialFieldError(error: unknown, field: string): string | undefined {
  if (!(error instanceof DiscordAPIError)) return;
  const body = error.body;
  const errors = body.errors;
  const value: unknown = typeof errors === "object" && errors != null && field in errors
    ? Reflect.get(errors, field) : Reflect.get(body, field);
  if (typeof value === "string") return value;
  if (Array.isArray(value)) return value.find((entry): entry is string => typeof entry === "string");
  if (typeof value === "object" && value != null && "_errors" in value && Array.isArray(value._errors)) {
    const entry = value._errors.find((entry: unknown): entry is { message: string } =>
      typeof entry === "object" && entry != null && "message" in entry && typeof entry.message === "string");
    return entry?.message;
  }
}

export function canEditAccountDiscriminator(user: CurrentUser): boolean {
  if (user.discriminator === "0") return false;
  const perks = user.perks;
  if (typeof perks === "object" && perks != null && "active_perks_bitmask" in perks) {
    const words = perks.active_perks_bitmask;
    return Array.isArray(words) && words.length > 0 && (BigInt(words[0]) & 64n) !== 0n;
  }
  return user.premium_type === 1 || user.premium_type === 2;
}

function phoneReason() {
  return requiredVerifications(useRequiredAction.getState().action).length ? "user_action_required" : "user_settings_update";
}

export class AccountCredentialsSession {
  readonly accountId: string;
  readonly #epoch = epoch;
  readonly #controller = new AbortController();
  #emailToken: string | null = null;
  #phoneToken: string | null = null;
  #phone: string | null = null;
  #phoneAssignment: "add" | "remove" | null = null;
  #phonePath = "/users/@me/phone";

  constructor(accountId: string) {
    this.accountId = accountId;
    this.#assertCurrent();
    sessions.add(this);
  }

  close() {
    this.#controller.abort();
    this.#emailToken = this.#phoneToken = this.#phone = null;
    this.#phoneAssignment = null;
    sessions.delete(this);
  }

  #assertCurrent() {
    if (this.#controller.signal.aborted || this.#epoch !== epoch || getCurrentUserId() !== this.accountId) {
      throw new DOMException("The account credential session changed", "AbortError");
    }
  }

  async #request<T>(method: string, path: string, body?: unknown, query?: Record<string, string[]>, signal = this.#controller.signal): Promise<T> {
    this.#assertCurrent();
    try {
      const result = await api<T>(method, path, body, query, undefined, signal, () => this.#assertCurrent());
      this.#assertCurrent();
      return result;
    } catch (error) {
      this.#assertCurrent();
      throw error;
    }
  }

  async #profile(body?: Record<string, unknown>): Promise<CurrentUser> {
    const filter = beginAccountUpdate();
    const user = filter(await this.#request<CurrentUser>(body ? "PATCH" : "GET", "/users/@me", body));
    this.#assertCurrent();
    if (user == null || user.id !== this.accountId || typeof user.username !== "string") {
      throw new Error("The server did not return the current account.");
    }
    delete user.token;
    delete user.date_of_birth;
    emit("USER_UPDATE", user);
    this.#assertCurrent();
    return user;
  }

  async acceptAgreements() {
    await this.#request("PATCH", "/users/@me/agreements", { terms: true, privacy: true });
  }

  async verifyCaptcha(key: string) {
    await this.#request("POST", "/users/@me/captcha/verify", { captcha_key: key });
  }

  async submitBirthday(date: string): Promise<void> {
    await this.#profile({ date_of_birth: date });
  }

  async checkUsername(username: string, signal: AbortSignal): Promise<boolean> {
    const lifetime = AbortSignal.any([this.#controller.signal, signal]);
    const result = await this.#request<{ taken: boolean }>("POST", "/users/@me/pomelo-attempt", { username }, undefined, lifetime);
    if (typeof result?.taken !== "boolean") throw new Error("The server did not return username availability.");
    return !result.taken;
  }

  changeUsername(username: string, password: string, discriminator?: string) {
    const user = getCurrentUser();
    return this.#profile({ username, password, ...(user && canEditAccountDiscriminator(user) && discriminator !== undefined ? { discriminator } : {}) });
  }

  async claim(email: string, password: string) {
    const user = await this.#profile({ email, password });
    this.#assertCurrent();
    if (typeof user.email !== "string" || !user.email) throw new Error("The server has not confirmed the email address.");
    return user;
  }

  async changePassword(password: string, newPassword: string) {
    const user = await this.#profile({ password, new_password: newPassword });
    this.#assertCurrent();
    emit("PASSWORD_UPDATED", {});
    return user;
  }

  async sendEmailCode() {
    this.#emailToken = null;
    await this.#request("PUT", "/users/@me/email");
  }

  async verifyEmailCode(code: string) {
    this.#emailToken = null;
    const result = await this.#request<{ token: string }>("POST", "/users/@me/email/verify-code", { code });
    this.#assertCurrent();
    if (typeof result?.token !== "string" || !result.token) throw new Error("The server did not return email verification proof.");
    this.#emailToken = result.token;
  }

  async changeEmail(email: string, password: string) {
    try {
      const user = await this.#profile({ email, password, email_token: this.#emailToken });
      this.#assertCurrent();
      this.#emailToken = null;
      if (typeof user.email !== "string" || !user.email) throw new Error("The server has not confirmed the email address.");
      return user;
    } catch (error) {
      if (credentialFieldError(error, "email_token")) this.#emailToken = null;
      throw error;
    }
  }

  async beginPhone(phone: string) {
    this.#phoneToken = this.#phone = null;
    this.#phoneAssignment = null;
    const canonicalPhone = phone.replaceAll(/[\s()-]/g, "");
    const reverify = getCurrentUser()?.phone != null && phoneReverificationRequired();
    this.#phonePath = reverify ? "/users/@me/phone/reverify" : "/users/@me/phone";
    await this.#request("POST", this.#phonePath, { phone: canonicalPhone, change_phone_reason: phoneReason() });
    this.#assertCurrent();
    this.#phone = canonicalPhone;
  }

  async verifyPhone(code: string) {
    this.#assertCurrent();
    if (!this.#phone) throw new Error("A phone verification request is required.");
    this.#phoneToken = null;
    const result = await this.#request<{ token: string }>("POST", "/phone-verifications/verify", { phone: this.#phone, code });
    this.#assertCurrent();
    if (typeof result?.token !== "string" || !result.token) throw new Error("The server did not return phone verification proof.");
    this.#phoneToken = result.token;
  }

  async finishPhone(password: string) {
    this.#assertCurrent();
    if (!this.#phone || !this.#phoneToken && this.#phoneAssignment !== "add") throw new Error("Phone verification proof is required.");
    if (this.#phoneAssignment !== "add") {
      await this.#request("POST", this.#phonePath, { phone_token: this.#phoneToken, password, change_phone_reason: phoneReason() });
      this.#assertCurrent();
      this.#phoneToken = null;
      this.#phoneAssignment = "add";
    }
    const user = await this.#profile();
    if (typeof user.phone !== "string" || user.phone !== this.#phone) throw new Error("The server has not confirmed the phone number.");
    this.#phone = null;
    this.#phoneAssignment = null;
    return user.phone;
  }

  async removePhone(password: string) {
    this.#assertCurrent();
    if (!getCurrentUser()?.email) throw new Error("An email address is required before removing this phone number.");
    if (this.#phoneAssignment !== "remove") {
      await this.#request("DELETE", "/users/@me/phone", { password, change_phone_reason: "user_settings_update" });
      this.#assertCurrent();
      this.#phoneAssignment = "remove";
    }
    const user = await this.#profile();
    if (user.phone !== null) throw new Error("The server has not confirmed phone removal.");
    this.#phoneAssignment = null;
    return user;
  }

  async removalBlocker(): Promise<AccountRemovalBlocker> {
    let teams: { owner_user_id: string }[] = [];
    try {
      teams = await this.#request("GET", "/teams", undefined, { include_payout_account_status: ["true"] });
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") throw error;
    }
    this.#assertCurrent();
    if (teams.some((team) => team.owner_user_id === this.accountId)) return "teams";
    return getGuilds().some((guild) => guild.owner_id === this.accountId) ? "guilds" : null;
  }

  async removeAccount(action: "disable" | "delete", password: string): Promise<AccountRemovalConfirmation> {
    await this.#request("POST", `/users/@me/${action}`, { password });
    this.#assertCurrent();
    return { accountId: this.accountId, action };
  }
}

export function createAccountCredentialsSession(accountId: string) {
  return new AccountCredentialsSession(accountId);
}

on(["READY", "LOGOUT", "AUTH_SESSION_CHANGE"], () => {
  epoch++;
  for (const session of sessions) session.close();
});
