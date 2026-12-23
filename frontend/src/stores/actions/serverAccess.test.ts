import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { ScreeningForm } from "./memberScreening";
import { emit } from "../dispatcher";
import { getGuild } from "../guild";
import { Permissions } from "@/utils/permissions";
import { accessSession, loadAccess, saveAccess, type AccessChanges, type AccessConfirmation } from "./serverAccess";
import { accessDraft, gate, listed, manual, validFields } from "./serverAccessPolicy";
import { loadDiscoveryEditor } from "./serverAccessDiscovery";

const request = vi.hoisted(() => vi.fn());
vi.mock("@/platform/native", () => ({ DiscordService: { request }, proxied: (url: string) => url }));

const id = "716803198156800000", path = `/guilds/${id}`, formPath = `${path}/member-verification`;
const terms = { field_type: "TERMS", label: "Rules", values: ["Be kind"], required: true };
const form: ScreeningForm = { version: "version-1", form_fields: [terms] };
const result = (body: unknown) => ({ status: 200, body });
let live: boolean;
function ready(features: string[] = [gate], auth = "a", permissions = Permissions.ADMINISTRATOR) {
  emit("READY", { user: { id: "1", nsfw_allowed: true }, session_id: auth, auth_session_id_hash: auth,
    guilds: [{ id, owner_id: "2", name: "Workshop", channels: [], features,
      roles: [{ id, permissions: String(permissions | Permissions.VIEW_CHANNEL) }],
      members: [{ user_id: "1", roles: [], joined_at: "2026-01-01" }] }] });
}
const open = () => accessSession(id, () => live);
const writes = () => request.mock.calls.filter(([method]) => method !== "GET");
const save = (changes: AccessChanges, decision: AccessConfirmation = { confirmed: true }) => saveAccess(open(), changes, decision, vi.fn(), vi.fn());
beforeEach(() => {
  live = true;
  ready();
  request.mockReset().mockResolvedValue(result(form));
});
afterEach(() => emit("LOGOUT", null));

test("requiring applications preserves rules and unrelated gateway features without sending applicant answers", async () => {
  const base = await loadAccess(open());
  const draft = accessDraft(base, "apply", "Why join?");
  await expect(save({ base, draft }, {})).rejects.toThrow();
  await expect(save({ base, draft: { ...draft, questions: [terms] } })).rejects.toThrow();
  expect(writes()).toEqual([]);
  request.mockResolvedValueOnce(result(form)).mockImplementationOnce(() => {
    emit("GUILD_UPDATE", { id, features: [gate, "NEWS"] });
    return result({ version: "version-2", form_fields: draft.questions });
  });
  const saved = await save({ base, draft });
  expect(writes()).toEqual([["PATCH", formPath, null, { enabled: true, form_fields: [terms,
    { field_type: "TEXT_INPUT", label: "Why join?", required: true }] }]]);
  expect(saved.mode).toBe("apply");
  expect(getGuild(id)?.features).toEqual(expect.arrayContaining([gate, manual, "NEWS"]));
});

test("a changed form, unknown questions and another guild's verification data are never overwritten", async () => {
  const base = await loadAccess(open());
  const draft = { ...accessDraft(base, "invite", ""), rules: ["  Updated  ", " "] };
  request.mockResolvedValueOnce(result({ ...form, version: "version-2" }))
    .mockResolvedValueOnce(result({ ...form, form_fields: [{ ...terms, field_type: "VERIFICATION" }] }))
    .mockResolvedValueOnce(result({ ...form, guild: { id: "47" } }));
  for (let i = 0; i < 3; i++) await expect(save({ base, draft })).rejects.toThrow();
  expect(writes()).toEqual([]);
  expect(draft.rules).toEqual(["  Updated  ", " "]);
});

test("gateway replacement, access revocation or unmount invalidate both reads and saves", async () => {
  const session = open();
  const base = await loadAccess(session);
  const change = { base, draft: accessDraft(base, "apply", "Why?") };
  const commit = () => saveAccess(session, change, { confirmed: true }, vi.fn(), vi.fn());
  live = false;
  await expect(commit()).rejects.toMatchObject({ name: "AbortError" });
  live = true;
  request.mockImplementationOnce(() => { ready([gate], "b"); return result(form); });
  await expect(commit()).rejects.toMatchObject({ name: "AbortError" });
  ready([gate], "c", Permissions.KICK_MEMBERS);
  await expect(loadAccess(open())).rejects.toMatchObject({ name: "AbortError" });
  expect(writes()).toEqual([]);
});

test("closing applications requires a fresh decision; over 200 can only be rejected", async () => {
  ready([gate, manual]);
  const existing = { version: "a", form_fields: [terms, { field_type: "TEXT_INPUT", required: true, label: "Why?" }] };
  const pending = { total: 201, guild_join_requests: [{ guild_id: id, application_status: "SUBMITTED" }] };
  request.mockResolvedValue(result(existing));
  const base = await loadAccess(open());
  const draft = { ...accessDraft(base, "invite", ""), rules: [" Respect others ", "   "] };
  for (const decision of [{}, { pending: 201 }, { pending: 201, action: "APPROVED" }] as const) {
    await expect(save({ base, draft }, { confirmed: true, ...decision })).rejects.toThrow();
  }
  request.mockResolvedValueOnce(result(existing)).mockResolvedValueOnce(result(pending));
  await expect(save({ base, draft }, { confirmed: true, pending: 200, action: "APPROVED" })).rejects.toThrow(/changed/);
  expect(writes()).toEqual([]);
  request.mockResolvedValueOnce(result(existing)).mockResolvedValueOnce(result(pending)).mockImplementationOnce((_method, _path, _query, body) =>
    result({ version: "b", form_fields: body.form_fields }));
  const saved = await save({ base, draft }, { confirmed: true, pending: 201, action: "REJECTED" });
  expect(writes()).toEqual([["PATCH", formPath, null, { enabled: true, bulk_action: "REJECTED", form_fields: [expect.objectContaining({ values: ["Respect others"] })] }]]);
  expect(saved.mode).toBe("invite");
  expect(getGuild(id)?.features).toEqual([gate]);
});

test("a failed profile step keeps the saved form checkpoint so retry only patches visibility", async () => {
  const base = await loadAccess(open());
  const draft = accessDraft(base, "apply", "Why?");
  const recruitment = { from: 1, to: 3 };
  const checkpoint = vi.fn();
  const profile = { id, name: "Workshop", visibility: 1 };
  request.mockResolvedValueOnce(result(form)).mockResolvedValueOnce(result(profile))
    .mockResolvedValueOnce(result({ version: "b", form_fields: draft.questions })).mockResolvedValueOnce({ status: 403, body: {} });
  await expect(saveAccess(open(), { base, draft, recruitment }, { confirmed: true }, checkpoint, vi.fn())).rejects.toThrow();
  const saved = checkpoint.mock.calls[0][0];
  expect(saved).toMatchObject({ mode: "apply", form: { version: "b" } });
  request.mockResolvedValueOnce(result(profile)).mockResolvedValueOnce(result({ ...profile, visibility: 3 }));
  await save({ base: saved, draft, recruitment });
  expect(writes().map(([, url]) => url)).toEqual([formPath, `${path}/profile`, `${path}/profile`]);
  expect(writes().at(-1)?.[3]).toEqual({ visibility: 3 });
});

test("Manage Server cannot remove Discovery and an enforced content level cannot be overridden", async () => {
  ready(["COMMUNITY", listed, gate], "a", Permissions.MANAGE_GUILD);
  const base = await loadAccess(open());
  await expect(save({ base, draft: accessDraft(base, "invite", "") })).rejects.toThrow();
  ready();
  const editing = await loadAccess(open());
  emit("GUILD_UPDATE", { id, nsfw_level: 3 });
  await expect(save({ base: editing, draft: { ...accessDraft(editing, "invite", ""), restricted: true } })).rejects.toThrow();
  expect(writes()).toEqual([]);
});

test("publication requires guideline consent and preserves unrelated feature changes during metadata edits", async () => {
  ready(["COMMUNITY", "VERIFIED", gate]);
  const session = open();
  const base = await loadAccess(session);
  const draft = accessDraft(base, "discovery", "");
  const checklist = { guild_id: id, sufficient: false, safe_environment: true, healthy: true, size: false, age: true, protected: true, health_score_pending: false };
  const metadata = { primary_category_id: 1, category_ids: [], keywords: [], emoji_discoverability_enabled: false };
  request.mockResolvedValueOnce(result(checklist)).mockResolvedValueOnce(result(metadata))
    .mockResolvedValueOnce(result([{ id: 1, name: "Gaming", is_primary: true }]));
  const editor = await loadDiscoveryEditor(session);
  if (!editor) throw new Error("Verified servers can list");
  const discovery = { ...editor, draft: { ...editor.draft, keywords: ["console"], description: "Play together" } };
  const changes = { base, draft, discovery };
  await expect(save(changes)).rejects.toThrow();
  expect(writes()).toEqual([]);
  request.mockResolvedValueOnce(result(checklist)).mockResolvedValueOnce(result(metadata)).mockImplementationOnce(() => {
    emit("GUILD_UPDATE", { id, features: ["VERIFIED", "COMMUNITY", "NEWS", gate] });
    return result({ ...metadata, keywords: ["console"] });
  }).mockImplementationOnce((_method, _url, _query, body) => result({ id, ...body }));
  const saved = await save(changes, { confirmed: true, guidelines: true });
  expect(saved.mode).toBe("discovery");
  expect(getGuild(id)?.features).toContain("NEWS");
  expect(getGuild(id)?.description).toBe("Play together");
  expect(writes().map(([, url]) => url)).toEqual([`${path}/discovery-metadata`, path]);
});

test("invalid layouts cannot drop rules or change the submitted choice indices", () => {
  const question = { field_type: "MULTIPLE_CHOICE", label: "Which?", required: true, choices: ["yes", "no"] };
  for (const fields of [[terms, terms], [{ ...terms, values: Array(17).fill("rule") }], [{ ...question, response: 1 }],
    [{ ...question, choices: ["yes", "", "no"] }], [{ ...question, choices: Array(9).fill("value") }], Array(6).fill(question)]) {
    expect(validFields(fields)).toBe(false);
  }
});
