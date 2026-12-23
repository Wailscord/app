import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { t } from "@/i18n";
import { ME, U } from "@/platform/mock/fixtures/users";
import { Permissions } from "@/utils/permissions";
import { getChannel } from "../channel";
import { emit } from "../dispatcher";
import {
  canReviewApplications, decideApplication, fetchApplicationHistory, fetchInterview, fetchReviewPage,
  interviewRequest, openInterview, reviewPage, type ReviewRequest,
} from "./applicationReview";

const service = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock("@/platform/native", () => ({ DiscordService: service, proxied: (url: string) => url }));

const guild_id = "100";
const id = "500";
const member = { user_id: ME.id, roles: ["101"], pending: false };
const guild = {
  id: guild_id, name: "Community", owner_id: U.nova.id, max_members: 10, member_count: 7,
  features: ["COMMUNITY", "MEMBER_VERIFICATION_GATE_ENABLED", "MEMBER_VERIFICATION_MANUAL_APPROVAL"],
  roles: [{ id: guild_id, permissions: String(Permissions.VIEW_CHANNEL) }, { id: "101", permissions: String(Permissions.KICK_MEMBERS) }],
  members: [member],
};
const application: ReviewRequest = {
  guild_id, user_id: U.ada.id, user: U.ada, join_request_id: id, application_status: "SUBMITTED", created_at: "2026-03-05T00:00:00Z",
  form_responses: [{ field_type: "TEXT_INPUT", label: "Project", required: true, response: "Private sketchbook" }],
};
const interview = { id, type: 3, flags: 65536, recipient_ids: [U.ada.id] };
const pending = () => reviewPage(guild_id, "SUBMITTED", false);
const page = (rows: ReviewRequest[], total = rows.length) => ({ status: 200, body: { guild_join_requests: rows, total } });

beforeEach(() => {
  service.request.mockReset();
  emit("READY", { user: ME, guilds: [guild] });
});
afterEach(() => emit("LOGOUT", {}));

test("a revoked moderator cannot restore answers with a late page or a stale decision", async () => {
  service.request.mockResolvedValueOnce(page([application]));
  const load = fetchReviewPage(guild_id, "SUBMITTED", false);
  emit("GUILD_MEMBER_UPDATE", { guild_id, ...member, roles: [] });
  expect(canReviewApplications(guild_id)).toBe(false);
  await fetchReviewPage(guild_id, "APPROVED", false);
  emit("GUILD_MEMBER_UPDATE", { guild_id, ...member });
  await load;
  expect(pending().rows).toEqual([]);
  expect(service.request).toHaveBeenCalledTimes(1);
  service.request.mockResolvedValueOnce(page([application]));
  await fetchReviewPage(guild_id, "SUBMITTED", false);
  const [row] = pending().rows;
  emit("CHANNEL_CREATE", interview);
  expect(interviewRequest(id)?.form_responses?.[0].response).toBe("Private sketchbook");
  emit("GUILD_ROLE_DELETE", { guild_id, role_id: "101" });
  expect(interviewRequest(id)).toBeUndefined();
  await expect(decideApplication(row, "APPROVED")).rejects.toThrow(t("RW4lJz"));
  emit("GUILD_ROLE_CREATE", { guild_id, role: guild.roles[1] });
  expect(canReviewApplications(guild_id)).toBe(true);
  expect(pending().rows).toEqual([]);
  expect(interviewRequest(id)).toBeUndefined();
});

test("a gateway decision or withdrawal wins over an older page and a stale history response", async () => {
  const withdrawn = { ...application, user: U.milo, user_id: U.milo.id, join_request_id: "501" };
  service.request.mockResolvedValueOnce(page([withdrawn, application]));
  const load = fetchReviewPage(guild_id, "SUBMITTED", false);
  emit("GUILD_JOIN_REQUEST_DELETE", { guild_id, id: "501", user_id: U.milo.id });
  await load;
  expect(pending()).toMatchObject({ rows: [application], pending: 1 });
  const [row] = pending().rows;
  service.request.mockResolvedValueOnce({ status: 200, body: [application] });
  const history = fetchApplicationHistory(row);
  const approved: ReviewRequest = { ...row, application_status: "APPROVED", actioned_at: "701" };
  emit("GUILD_JOIN_REQUEST_UPDATE", { guild_id, request: approved });
  await history;
  emit("GUILD_JOIN_REQUEST_CREATE", { guild_id, request: application });
  expect(pending()).toMatchObject({ rows: [], pending: 0 });
  emit("CHANNEL_CREATE", interview);
  expect(interviewRequest(id)).toEqual(approved);
  await expect(openInterview(row)).rejects.toThrow(t("RW4lJz"));
  expect(await openInterview(approved)).toBe(id);
  expect(service.request).toHaveBeenCalledTimes(2);
});

test("reversing a review page uses the action cursor and discards the old sort response", async () => {
  const rows: ReviewRequest[] = Array.from({ length: 100 }, (_, i) => ({
    ...application, application_status: "REJECTED", actioned_at: String(800 + i), join_request_id: String(700 - i),
  }));
  service.request.mockResolvedValueOnce(page([rows[99]])).mockResolvedValueOnce(page(rows, 101));
  const old = fetchReviewPage(guild_id, "REJECTED", false);
  await Promise.all([old, fetchReviewPage(guild_id, "REJECTED", true)]);
  expect(reviewPage(guild_id, "REJECTED", true).rows[0].join_request_id).toBe("700");
  service.request.mockResolvedValueOnce(page(rows, 101));
  await fetchReviewPage(guild_id, "REJECTED", true, true);
  expect(service.request.mock.calls[2][2]).toMatchObject({ after: ["899"] });
  expect(reviewPage(guild_id, "REJECTED", true).error).toBe(t("4sILBU"));
  service.request.mockResolvedValueOnce(page([{ ...rows[0], actioned_at: "900", join_request_id: "600" }], 101));
  await fetchReviewPage(guild_id, "REJECTED", true, true);
  const result = reviewPage(guild_id, "REJECTED", true);
  expect(result).toMatchObject({ error: "", more: false });
  expect(result.rows).toHaveLength(101);
  expect(result.rows.at(-1)?.join_request_id).toBe("600");
});

test("a full server blocks approval, and an ineligible applicant can still be rejected", async () => {
  service.request.mockResolvedValueOnce(page([application]));
  await fetchReviewPage(guild_id, "SUBMITTED", false);
  const [row] = pending().rows;
  const count = (member_count: number) => emit("GUILD_MEMBER_LIST_UPDATE", { guild_id, id: "everyone", member_count, ops: [], groups: [] });
  count(10);
  await expect(decideApplication(row, "APPROVED")).rejects.toThrow(t("cdPGbE"));
  count(9);
  service.request.mockResolvedValueOnce({ status: 400, body: { code: 150023 } });
  const approve = decideApplication(row, "APPROVED");
  await expect(decideApplication(row, "REJECTED")).rejects.toThrow(t("RW4lJz"));
  await expect(approve).rejects.toThrow(t("rSAOk9"));
  expect(pending().pending).toBe(1);
  const reason = "a".repeat(160);
  await expect(decideApplication(row, "REJECTED", `${reason}b`)).rejects.toThrow(t("4sILBU"));
  service.request.mockResolvedValueOnce({ status: 200, body: { ...row, application_status: "REJECTED", rejection_reason: reason } });
  await decideApplication(row, "REJECTED", reason);
  expect(service.request.mock.calls[2]).toEqual(["PATCH", "/guilds/100/requests/500", null, { action: "REJECTED", rejection_reason: reason }]);
  expect(pending()).toMatchObject({ rows: [], pending: 0 });
});

test("an interview must belong to the same application and stay in the same login", async () => {
  service.request.mockResolvedValueOnce(page([application]));
  await fetchReviewPage(guild_id, "SUBMITTED", false);
  const [row] = pending().rows;
  for (const body of [{ ...interview, id: "501" }, { ...interview, flags: 0 }]) {
    service.request.mockResolvedValueOnce({ status: 200, body });
    await expect(openInterview(row)).rejects.toThrow(t("4sILBU"));
  }
  service.request.mockResolvedValueOnce({ status: 200, body: interview });
  const opening = openInterview(row);
  emit("READY", { user: U.milo, guilds: [guild] });
  await expect(opening).rejects.toThrow();
  expect(getChannel(id)).toBeUndefined();
  expect(getChannel("501")).toBeUndefined();
  expect(pending().rows).toEqual([]);
});

test("a withdrawn application cannot reappear in the applicant's DM after a delayed lookup", async () => {
  const own = { ...application, user_id: ME.id, user: ME };
  emit("CHANNEL_CREATE", interview);
  service.request.mockResolvedValueOnce({ status: 200, body: own });
  const lookup = fetchInterview(id);
  emit("GUILD_JOIN_REQUEST_DELETE", { guild_id, user_id: ME.id, id });
  await lookup;
  expect(interviewRequest(id)).toBeUndefined();
  expect(service.request).toHaveBeenCalledTimes(1);
});

test("invalid snowflakes and foreign users never surface in the review queue", async () => {
  for (const bad of [{ join_request_id: "01" }, { join_request_id: "18446744073709551616" }, { user_id: ME.id }, { guild_id: "300" }]) {
    service.request.mockResolvedValueOnce(page([{ ...application, ...bad }]));
    await fetchReviewPage(guild_id, "SUBMITTED", false);
    expect(pending()).toMatchObject({ rows: [], error: t("4sILBU") });
  }
});
