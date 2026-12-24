import { useEffect, useState } from "react";
import { ConfirmModal, Text } from "@/components/common";
import { showToast } from "@/extensions/registry";
import { t, tx } from "@/i18n";
import { ChevronLargeRightIcon } from "@/icons";
import { activitySync, activitySyncCopy, applyActivitySync, profileActivitySync, type ActivityDefault, type ActivitySync, type ProfileVisibility } from "@/stores/actions/activityPrivacy";
import { editUserSettings, isEditingSettings } from "@/stores/actions/settingsDraft";
import { getGuild } from "@/stores/guild";
import { useUserStore } from "@/stores/user";
import { openModal } from "@/views/menus/shared";
import { ServerIcon } from "./ServerIcon";
import { settingError } from "./prefs";
import { openSettings } from "./store";
import "./activityPrivacy.css";

function SyncServers({ sync, onOpen }: { sync: ActivitySync; onOpen?: () => void }) {
  const { guildIds, restricting } = sync;
  const guildName = getGuild(guildIds[0])?.name ?? "";
  const body = <>
    <span className="activitySyncSummary">
      <Text tag="span" variant="body-md/semibold" color="text-strong">{t("0fkj8J", { count: guildIds.length })}</Text>
      <Text tag="span" variant="body-sm/medium" color="text-muted" lineClamp={1}>
        <Text tag="span" variant="body-sm/medium" color={restricting ? "text-feedback-positive" : "text-muted"}>{t(restricting ? "e6Kpa7" : "cy4G4y")}</Text>
        {" "}{tx(guildName && guildIds.length > 1 ? "8ZLbvR" : "+NoTYm", { guildName })}
      </Text>
    </span>
    <span className="activitySyncIcons" aria-hidden>{guildIds.slice(0, 3).map((id) => <ServerIcon key={id} id={id} size={24} />)}</span>
  </>;
  return onOpen ? <button type="button" className="activitySyncServers clickable" onClick={onOpen}>{body}<ChevronLargeRightIcon size="xs" color="var(--text-subtle)" /></button>
    : <div className="activitySyncServers">{body}</div>;
}

function SyncDialog({ sync, value, close }: { sync: ActivitySync; value: ActivityDefault | ProfileVisibility; close(): void }) {
  const auth = useUserStore((state) => state.authSession);
  const [owner] = useState(auth);
  const active = auth === owner;
  useEffect(() => { if (!active) close(); }, [active, close]);
  if (!active) return null;
  const copy = activitySyncCopy(sync, value);
  return <ConfirmModal title={t(copy.title)} subtitle={tx(copy.body, { settingName: copy.name })} confirmText={t(copy.confirm)} cancelText={t("X1rGEm")}
    onClose={close} onConfirm={async () => {
      if (useUserStore.getState().authSession !== owner) return;
      try {
        await applyActivitySync(sync, editUserSettings);
        if (!isEditingSettings()) showToast(t(copy.done), { kind: "success" });
      }
      catch (error) { settingError(error); }
    }}>
    <SyncServers sync={sync} onOpen={sync.activity && (() => { close(); openSettings("activity-privacy"); })} />
  </ConfirmModal>;
}

function open(sync: ActivitySync | undefined, value: ActivityDefault | ProfileVisibility) {
  if (sync) openModal((close) => <SyncDialog sync={sync} value={value} close={close} />);
}

export function openActivitySync(previous: ActivityDefault, next: ActivityDefault) {
  open(activitySync(previous, next), next);
}

export function openProfileActivitySync(previous: ProfileVisibility, next: ProfileVisibility) {
  open(profileActivitySync(previous, next), next);
}
