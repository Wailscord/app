import { expect, test } from "vitest";
import { emit } from "@/stores/dispatcher";
import { t } from "@/i18n";
import { DiscordAPIError } from "@/stores/actions/messages";
import { activityLaunchError } from "./launchError";

test("a launch that Discord refuses names the reason", () => {
  expect(activityLaunchError(new DiscordAPIError(403, { code: 50106, message: "raw" }))).toBe(t("GyzcrS"));
  expect(activityLaunchError(new Error("discord: 403 Forbidden (code 50165): raw"))).toBe(t("4WuFRE"));
  expect(activityLaunchError(new Error("view failed"))).toBe(t("IOy+I5"));
});

test("only accounts in Brazil read the regional notice", () => {
  const error = new Error("discord: 403 Forbidden (code 20060): raw");
  emit("READY", { user: { id: "1", username: "Wren" }, guilds: [], session_id: "s", country_code: "US" });
  expect(activityLaunchError(error)).toBe(t("IOy+I5"));
  emit("READY", { user: { id: "1", username: "Wren" }, guilds: [], session_id: "s", country_code: "BR" });
  expect(activityLaunchError(error)).not.toBe(t("IOy+I5"));
});
