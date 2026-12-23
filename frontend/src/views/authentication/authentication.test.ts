import { expect, test, vi } from "vitest";
import { DiscordAPIError } from "@/stores/actions/messages";
import { emit } from "@/stores/index";
import { inviteErrorText, transientInviteFailure } from "@/stores/inviteErrors";
import { requiredVerifications, useRequiredAction } from "@/stores/requiredAction";
import { tutorialTipShown, useTutorial } from "@/stores/tutorial";
import { t } from "@/i18n";
import { ageDialogCopy, spaceGateCopy } from "./spaceGate";

vi.mock("@/platform/native", () => ({ AppService: {}, DiscordService: {}, proxied: (url: string) => url }));

test("a required action lists its ways out and a logout clears it", () => {
  emit("USER_REQUIRED_ACTION_UPDATE", { required_action: "REQUIRE_REVERIFIED_EMAIL_OR_VERIFIED_PHONE" });
  expect(requiredVerifications(useRequiredAction.getState().action)).toEqual(["phone", "reverify_email"]);
  expect(requiredVerifications("SOMETHING_NEW")).toEqual([]);
  emit("LOGOUT", null);
  expect(useRequiredAction.getState().action).toBeNull();
});

test("a regional age gate asks for an age check even when the account may see restricted content", () => {
  const open = { status: 1, nsfwAllowed: true, ageGates: 0, rollout: false };
  expect(spaceGateCopy(open, "server")).toMatchObject({ agreement: "wVq7uo", verify: false });
  expect(spaceGateCopy({ ...open, ageGates: 1 }, "server")).toMatchObject({ agreement: "FDSSia", verify: true });
  expect(spaceGateCopy({ ...open, ageGates: 1, status: 2 }, "channel")).toMatchObject({ description: "XQZvwn", agreement: "Zt4Mf4" });
  expect(spaceGateCopy({ ...open, ageGates: 1, status: 2, rollout: true }, "server")).toMatchObject({ description: "dqC1w2", emphasizeBack: true });
  expect(spaceGateCopy({ ...open, ageGates: 1, status: 3 }, "server").verify).toBe(false);
  expect(spaceGateCopy({ ...open, nsfwAllowed: false }, "channel").agreement).toBeUndefined();
});

test("an account without a birthday gets the birthday form instead of an age check", () => {
  const unknown = { status: 1, nsfwAllowed: null, ageGates: 0, rollout: false };
  expect(ageDialogCopy(unknown, "server")).toBeUndefined();
  expect(ageDialogCopy({ ...unknown, ageGates: 1 }, "join")).toMatchObject({ title: "u/xsK9", description: "SxY4IW" });
});

test("invite failures say why Discord refused", () => {
  const link = () => null, refused = (code: number, status = 400) => new DiscordAPIError(status, { code });
  expect(inviteErrorText(refused(30001), link)).toBe(t("iLyuDO"));
  expect(inviteErrorText(refused(20024), link)).toBe(t("vRw5lm"));
  expect(inviteErrorText(refused(1), link)).toBe(t("dDZRdy"));
  expect(transientInviteFailure(refused(10006, 404))).toBe(false);
  expect(transientInviteFailure(refused(0, 503))).toBe(true);
});

test("tips wait for the ones before them and stay off once skipped", () => {
  useTutorial.setState({ suppressed: false, confirmed: new Set() });
  expect(tutorialTipShown("instant-invite")).toBe(false);
  useTutorial.setState({ confirmed: new Set(["organize-by-topic"]) });
  expect(tutorialTipShown("instant-invite")).toBe(true);
  useTutorial.setState({ suppressed: true });
  expect(tutorialTipShown("instant-invite")).toBe(false);
});
