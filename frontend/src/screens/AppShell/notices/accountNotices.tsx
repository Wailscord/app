import type { ReactNode } from "react";
import { Browser } from "@wailsio/runtime";
import { Notice } from "@/components/common/Notice";
import { t, tx } from "@/i18n";
import { showToast } from "@/extensions/registry";
import { selectFamilyTab, useFamilyCenter } from "@/stores/familyCenter";
import { getMember, useMemberStore } from "@/stores/member";
import { QUARANTINE_FLAGS, SERVER_TAG_FLAG, useCan } from "@/stores/permission";
import { useGuild } from "@/stores/guild";
import { isLimitedAccount, useCurrentUser } from "@/stores/user";
import { Permissions } from "@/utils/permissions";
import { openSettings } from "@/views/settings/store";

function QuarantineNotice() {
  return <Notice kind="critical" message={t("DVFJYf")} link={{ text: t("hvVgAZ"), href: "https://support.discord.com/hc/articles/6461420677527" }}
    action={{ text: t("kvHdFN"), onClick: () => {
      void Browser.OpenURL("https://dis.gd/appeal").catch((error: unknown) => showToast(String(error), { kind: "error" }));
    } }} />;
}

function ConsentNotice({ days }: { days: number }) {
  const open = () => {
    selectFamilyTab("requests");
    openSettings("family-center");
  };
  return <Notice kind="critical" message={days > 0 ? tx("F0hdak", { count: days }) : t("LTzc00")} action={{ text: t("xYJKEy"), onClick: open }} />;
}

function ProfileNotice({ guildId, flags }: { guildId: string; flags: number }) {
  const nickname = useCan(Permissions.CHANGE_NICKNAME, useGuild(guildId));
  if ((flags & QUARANTINE_FLAGS) === SERVER_TAG_FLAG) {
    return <Notice kind="critical" message={t("Zqlecb")} action={{ text: t("SJehVW"), onClick: () => openSettings("profiles") }} />;
  }
  return <Notice kind="critical" message={t(nickname ? "6ndMcq" : "0eiu6J")}
    action={{ text: t(nickname ? "S09nw4" : "tEttXd"), onClick: () => openSettings("profiles", nickname ? { guildId } : undefined) }} />;
}

export function CriticalNotice({ guildId, children }: { guildId: string | null; children: ReactNode }) {
  const user = useCurrentUser();
  const warning = useFamilyCenter((s) => s.warningAccount === user?.id ? s.warning : null);
  const flags = useMemberStore(() => {
    const member = guildId && user ? getMember(guildId, user.id) : undefined;
    return member && !member.pending ? (member.flags ?? 0) & QUARANTINE_FLAGS : 0;
  });
  if (isLimitedAccount(user)) return <QuarantineNotice />;
  const days = warning?.surfaces.includes("banner") ? warning.days_remaining : null;
  if (days != null && days >= 0) return <ConsentNotice days={days} />;
  if (guildId && flags) return <ProfileNotice guildId={guildId} flags={flags} />;
  return children;
}
