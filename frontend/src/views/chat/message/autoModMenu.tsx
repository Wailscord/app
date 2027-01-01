import { useEffect, useState } from "react";
import { ConfirmModal, type MenuEntry } from "@/components/common";
import { showToast } from "@/extensions/registry";
import { ShieldIcon } from "@/icons";
import { t, tx, type MessageKey } from "@/i18n";
import { can, getGuild } from "@/stores";
import { fetchAutoModRules, saveAutoModRule } from "@/stores/actions/autoMod";
import { Action, filters, Trigger, type AutoModRule } from "@/stores/actions/autoModRules";
import { useAccess } from "@/stores/channelAccess";
import { useUserStore } from "@/stores/user";
import { Permissions } from "@/utils/permissions";
import { openModal } from "@/views/menus/shared";
import { sheetIcon } from "./popouts";
import { openGuildSettings } from "@/views/guilds/settings";
import { prepareKeywordRule } from "@/views/guilds/settings/autoModDraft";

const LIMIT = filters.find(({ type }) => type === Trigger.Keyword)?.limit ?? 0;
const actionLabels: Record<number, MessageKey> = { [Action.Block]: "d1ab8n", [Action.Alert]: "Y+VmvU", [Action.Timeout]: "6WPxY2" };

export function filterWords(selection: string): string[] | null {
  if (!selection) return null;
  const words = selection.split(" ");
  return words.length <= 1000 && words.every((word) => word.length >= 1 && word.length <= 60) ? words : null;
}

function addKeyword(guildId: string, rule: AutoModRule, keyword: string) {
  const owner = useUserStore.getState().authSession;
  openModal((close) => <ConfirmModal title={t("zib/xJ")} subtitle={tx("AxSYKB", { ruleName: rule.name, keyword })} confirmText={t("cY+Oob")} onClose={close}
    onConfirm={async () => {
      if (!owner || useUserStore.getState().authSession !== owner) return;
      const metadata = rule.trigger_metadata;
      try {
        await saveAutoModRule(guildId, { ...rule, trigger_metadata: { ...metadata, keyword_filter: [...metadata.keyword_filter ?? [], keyword] } }, rule);
        if (useUserStore.getState().authSession === owner) showToast(t("0rdYm2"), { kind: "success" });
      } catch {
        if (useUserStore.getState().authSession === owner) showToast(t("wH6L0r"), { kind: "error" });
      }
    }} />);
}

export function useAutoModFilter(selection: string, guildId: string | null | undefined): MenuEntry | null {
  const allowed = useAccess(() => guildId != null && can(Permissions.MANAGE_GUILD, getGuild(guildId)));
  const words = allowed ? filterWords(selection) : null;
  const enabled = words != null;
  const [rules, setRules] = useState<AutoModRule[]>();
  useEffect(() => {
    if (!enabled || guildId == null) return;
    let live = true;
    fetchAutoModRules(guildId).then((all) => { if (live) setRules(all.filter((rule) => rule.trigger_type === Trigger.Keyword)); }, () => {});
    return () => { live = false; };
  }, [enabled, guildId]);
  if (!words || guildId == null) return null;
  const create = (id: string, label: MessageKey): MenuEntry => ({ type: "item", id, label: t(label), action: () => {
    prepareKeywordRule(guildId, selection);
    openGuildSettings(guildId, "automod");
  } });
  let children: MenuEntry[] = [{ type: "item", id: "automod-rules-loading", label: t("ZTNur7") }];
  if (rules) {
    children = rules.length ? rules.map((rule) => ({
      type: "radio", id: rule.id, label: rule.name, checked: false, action: () => addKeyword(guildId, rule, selection),
      subtext: rule.actions.filter(({ type }) => Object.hasOwn(actionLabels, type)).map(({ type }) => t(actionLabels[type])).join(", "),
    })) : [create("add-first-rule", "f72Zqb")];
    if (rules.length && rules.length < LIMIT) children.push({ type: "separator" }, create("add-another-rule", "0K5jDE"));
  }
  return { type: "item", id: "guild-automod-add-selection", label: t("Kkjv1m", { keywordCount: words.length }), icon: sheetIcon(ShieldIcon), children };
}
