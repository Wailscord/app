import { useEffect, useState } from "react";
import type { Guild } from "@/discord/types";
import { t } from "@/i18n";
import { appRulesEnabled, fetchAutoModRules } from "@/stores/actions/autoMod";
import { ruleFilters, type AutoModRule } from "@/stores/actions/autoModRules";
import { activityAlerts } from "@/stores/actions/guildSafetyPolicy";
import { PRUNE_RESTRICTION } from "@/stores/actions/prunePolicy";
import { getRoleRisks } from "@/stores/actions/roles";
import { useAccess } from "@/stores/channelAccess";
import { refreshed } from "@/stores/copyRefresh";

export function ruleTotals(rules: readonly Pick<AutoModRule, "trigger_type" | "enabled">[], apps = false) {
  let enabled = 0, total = 0;
  for (const { type } of ruleFilters(true, apps)) {
    const before = total;
    for (const rule of rules) {
      if (rule.trigger_type !== type) continue;
      total++;
      if (rule.enabled) enabled++;
    }
    if (before === total) total++;
  }
  return { enabled, total };
}

export function useChecklist(guild: Guild) {
  const [autoMod, setAutoMod] = useState<ReturnType<typeof ruleTotals> | null>();
  useEffect(() => {
    let active = true;
    void fetchAutoModRules(guild.id).then((rules) => {
      if (active) setAutoMod(ruleTotals(rules, appRulesEnabled(guild.id)));
    }, () => { if (active) setAutoMod(null); });
    return () => { active = false; };
  }, [guild.id]);
  const safe = useAccess(() => getRoleRisks(guild.id)?.enabled === 0n);
  const permissions = Number(guild.mfa_level === 1) + Number(guild.features.includes(PRUNE_RESTRICTION)) + Number(safe);
  return [
    { page: "safety-raid", icon: "22060f02ea963ef3.svg", title: t(refreshed("53eF5o", "AEa5yK")), detail: t("TG7NYK", { enabled: activityAlerts(guild) ? 3 : 2, total: 3 }) },
    { page: "safety-spam", icon: "d253b51d9c2ac233.svg", title: t(refreshed("O0SfFy", "NSDR1D")), detail: t("TG7NYK", { enabled: 5, total: 5 }) },
    { page: "safety-automod", icon: "afce11491007f19a.svg", title: t("uRelgx"), detail: autoMod ? t("TG7NYK", autoMod) : t(autoMod === null ? "4sILBU" : "e1gm0f") },
    { page: "safety-permissions", icon: "b5d15eff2a0074e3.svg", title: t("xrmhRX"), detail: t("TG7NYK", { enabled: permissions, total: 3 }) },
  ] as const;
}
