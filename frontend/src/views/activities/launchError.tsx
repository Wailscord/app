import type { ReactNode } from "react";
import { Anchor } from "@/components/common";
import { t, tx, type MessageKey } from "@/i18n";
import { errorText } from "@/platform/native";
import { fetchAppCommandIndex } from "@/stores/actions/composer";
import { DiscordAPIError } from "@/stores/actions/messages";
import { refreshed } from "@/stores/copyRefresh";
import { isApplicationInTestMode } from "@/stores/testMode";
import { useUserStore } from "@/stores/user";

const messages: Record<number, MessageKey> = {
  50106: "GyzcrS", 50107: "zxv7EF", 50013: "hHGrWz", 50148: "j29zCr", 50165: "4WuFRE", 50209: "RvkXdb", 50231: "uGDCcw",
};
const REGION_UNAVAILABLE = 20060;
const brazilArticle = "https://support.discord.com/hc/articles/42704051358359";

function errorCode(error: unknown): number | undefined {
  if (error instanceof DiscordAPIError) return error.code;
  const code = /\(code (\d+)\)/.exec(errorText(error))?.[1];
  return code ? Number(code) : undefined;
}

const ENTRY_POINT = 4;

export async function missingEntryPoint(applicationId: string): Promise<boolean> {
  if (!isApplicationInTestMode(applicationId)) return false;
  const index = await fetchAppCommandIndex(applicationId).catch(() => undefined);
  return !!index && !index.application_commands.some((command) => command.application_id === applicationId && command.type === ENTRY_POINT);
}

export function activityLaunchError(error: unknown): ReactNode {
  const code = errorCode(error);
  if (code === REGION_UNAVAILABLE && useUserStore.getState().countryCode === "BR") {
    return tx("GJ27pD", { supportArticleUrl: <Anchor key="article" href={brazilArticle}>{brazilArticle}</Anchor> });
  }
  return launchErrorText(error);
}

export function launchErrorText(error: unknown): string {
  const code = errorCode(error);
  return t(code !== undefined && Object.hasOwn(messages, code) ? messages[code] : refreshed("IOy+I5", "KxWFP3"));
}
