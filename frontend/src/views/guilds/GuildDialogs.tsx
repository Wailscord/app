import { useCallback, useEffect, useMemo, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { Button, Modal, Spinner, Text } from "@/components/common";
import { SearchableSelect } from "@/components/common/Select";
import { t } from "@/i18n";
import type { GuildDialog, GuildSettingsTab } from "@/markdown/guildLinks";
import { navigateToDefault, navigateToGuild, openAppDirectory } from "@/router";
import { orderedFolders } from "@/stores/actions/guildFolderOrder";
import { useShopRequest } from "@/screens/AppShell/useShopRequest";
import { creatorAccess, loadCreatorRestrictions, rememberCreatorOnboarding } from "@/stores/actions/serverCreatorAccess";
import { useAccess } from "@/stores/channelAccess";
import { useExperimentStore } from "@/stores/experiments";
import { getGuild, useGuilds } from "@/stores/guild";
import { useUserStore } from "@/stores/user";
import { getGuildFolders, getGuildPositions, useUserSettingsStore } from "@/stores/userSettings";
import { openGuildNotifications } from "@/views/menus/GuildNotifications";
import { openBoostPerks } from "@/views/guildSpace/boosts/BoostPerks";
import { fuzzy } from "@/utils/fuzzy";
import { openModal } from "@/views/menus/shared";
import { closeSettings } from "@/views/settings/store";
import { useServerSession } from "./ServerIconInput";
import { openServerModal, ServerModal } from "./ServerModal";
import { openGuildSettings } from "./settings";
import { canOpenGuildDialog, canOpenGuildTab, pendingCreatorLink } from "./settings/access";

function openTab(guildId: string, tab?: GuildSettingsTab) {
  if (tab === "APP_DIRECTORY") openAppDirectory(guildId);
  else {
    if (tab === "subscriptions" || tab === "subscriptions-onboard") rememberCreatorOnboarding(guildId);
    openGuildSettings(guildId, tab);
  }
}

function CreatorLink({ guildId, tab, close }: { guildId: string; tab: GuildSettingsTab; close(): void }) {
  const { active, sameSession } = useServerSession(close);
  const load = useCallback(async () => {
    await loadCreatorRestrictions(guildId);
    return canOpenGuildTab(guildId, tab);
  }, [guildId, tab]);
  const { data, failed, retry } = useShopRequest(active ? load : null);
  useEffect(() => {
    if (!data || !sameSession(useUserStore.getState()) || !canOpenGuildTab(guildId, tab)) return;
    close();
    navigateToGuild(guildId);
    openTab(guildId, tab);
  }, [data, guildId, tab, close, sameSession]);
  if (!active) return null;
  return <Modal title={t("154/bL")} onClose={close}>
    {failed ? <><Text role="alert">{t("+gWbn7")}</Text><Button onClick={retry}>{t("w3ND8L")}</Button></>
      : data === undefined ? <Spinner aria-label={t("pfChQr")} /> : <Text role="alert">{t("RW4lJz")}</Text>}
  </Modal>;
}

function openSettingsTarget(guildId: string, tab?: GuildSettingsTab, fromPicker = false) {
  if (tab && pendingCreatorLink(guildId, tab)) {
    openModal((close) => <CreatorLink guildId={guildId} tab={tab} close={close} />);
    return;
  }
  if (!fromPicker) navigateToGuild(guildId);
  openTab(guildId, tab);
}

function GuildSettingsPicker({ tab, close }: { tab?: GuildSettingsTab; close: () => void }) {
  const { active, sameSession } = useServerSession(close);
  const [selected, setSelected] = useState<string>();
  const guilds = useGuilds();
  const order = useUserSettingsStore((s) => s.settings.guildFolders);
  const ids = useMemo(() => orderedFolders(guilds.map((g) => g.id), getGuildFolders(), getGuildPositions())
    .flatMap((folder) => folder.guildIds), [guilds, order]);
  const onboarding = tab === "subscriptions-onboard", template = tab === "subscriptions-template";
  const visible = useShallow((list: string[]) => list.filter((id) => {
    if (!canOpenGuildTab(id, tab)) return !onboarding && !template && pendingCreatorLink(id, tab);
    if (onboarding) return creatorAccess(id, true)?.owner;
    if (template) return !creatorAccess(id)?.restricted && getGuild(id)?.features.includes("ROLE_SUBSCRIPTIONS_ENABLED");
    return true;
  }));
  const select = () => visible(ids);
  useExperimentStore(select);
  const eligible = useAccess(select);
  if (!active) return null;
  const value = selected && eligible.includes(selected) ? selected : undefined;
  const options = eligible.map((id) => ({ value: id, label: getGuild(id)?.name ?? "" }));
  const current = () => sameSession(useUserStore.getState());
  function choose() {
    if (!value || !current() || !visible([value]).length) return;
    close();
    openSettingsTarget(value, tab, true);
  }
  function create() {
    if (!current()) return;
    close();
    openModal((onClose) => <ServerModal onClose={onClose} onCreated={(id) => {
      if (current() && canOpenGuildTab(id, tab)) openTab(id, tab);
    }} />);
  }
  return <Modal title={t(onboarding ? "KzCF/6" : template ? "aTFQKh" : "V42OaH")} className="guildSettingsPicker" onClose={close}>
    <div className="guildPickerSection">
      <Text variant="body-md/medium">{t(onboarding ? "xMW8FH" : template ? "oTbFQg" : "7dJ16X")}</Text>
      <div className="guildPickerRow">
        <SearchableSelect label={t("etZ9tX")} placeholder={t("etZ9tX")} value={value ?? ""} text={getGuild(value)?.name ?? ""}
          options={(query) => options.filter(({ label }) => fuzzy(query.trim().toLowerCase(), label.toLowerCase()))} disabled={!options.length} onChange={setSelected} />
        <Button disabled={!value} onClick={choose}>{t("LhlgY9")}</Button>
      </div>
    </div>
    {!onboarding && !template && <div className="guildPickerSection">
      <Text variant="body-md/medium">{t("anOisx")}</Text>
      <Button onClick={create}>{t("B44MTm")}</Button>
    </div>}
  </Modal>;
}

export function openGuildDialog(target: GuildDialog) {
  if (target.action === "settings" && target.tab === "subscriptions-onboard" && target.guildId && !getGuild(target.guildId)) {
    target = { kind: "guildDialog", action: "settings", tab: target.tab };
  }
  if (!canOpenGuildDialog(target)) return false;
  closeSettings();
  if (target.action === "create") {
    navigateToDefault();
    openServerModal();
  } else if (target.action === "notifications" || target.action === "boosts") {
    navigateToGuild(target.guildId);
    if (target.action === "boosts") openBoostPerks(target.guildId);
    else openGuildNotifications(target.guildId);
  } else if (target.guildId) {
    openSettingsTarget(target.guildId, target.tab);
  } else {
    navigateToDefault();
    openModal((close) => <GuildSettingsPicker tab={target.tab} close={close} />);
  }
  return true;
}
