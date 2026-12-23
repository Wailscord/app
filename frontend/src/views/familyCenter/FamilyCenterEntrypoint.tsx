import { useEffect, useState } from "react";
import { Anchor, Badge, Button, Modal, Text, cx } from "@/components/common";
import { GroupIcon, XSmallIcon } from "@/icons";
import { t, tx } from "@/i18n";
import { navigate } from "@/router";
import { ensureFamilyCenter, familyShortcutEnabled, incomingFamilyRequests, setFamilyShortcut, useFamilyCenter } from "@/stores/familyCenter";
import { useCurrentUser } from "@/stores/user";
import { useUserSetting } from "@/stores/userSettings";
import { privateTabLink } from "@/views/guilds/privateTabLink";
import { closeSettings, openSettings } from "@/views/settings/store";
import { LinkStatus, LinkType } from "./types";
import "./familyEntrypoint.css";

function FamilyDisableConfirmation({ onClose }: { onClose: () => void }) {
  const [busy, setBusy] = useState(false), [failed, setFailed] = useState(false);
  async function disable() {
    setBusy(true);
    setFailed(false);
    try {
      await setFamilyShortcut(false);
      closeSettings();
      navigate("/channels/@me");
      onClose();
    } catch {
      setFailed(true);
      setBusy(false);
    }
  }
  return <Modal title={t("VGB30H")} className="familyDisable" onClose={onClose} onClosing={() => busy ? false : undefined}
    subtitle={tx("CrZZ+p", { openSettingsHook: (content, key) => <Anchor key={key} href="/settings/family-center" target="_self" onClick={(event) => {
      event.preventDefault();
      if (busy) return;
      onClose();
      openSettings("family-center");
    }}>{content}</Anchor> })}
    footer={<>
      <Button variant="secondary" disabled={busy} onClick={onClose}>{t("ETE/oC")}</Button>
      <Button variant="danger" disabled={busy} submitting={busy} onClick={disable}>{t("cSb7U0")}</Button>
    </>}>
    {failed && <Text variant="body-xs/normal" color="text-feedback-critical" role="alert">{t("Wu8BK2")}</Text>}
  </Modal>;
}

export function FamilyCenterEntrypoint({ selected }: { selected: boolean }) {
  const user = useCurrentUser();
  const enabled = useUserSetting(familyShortcutEnabled);
  const epoch = useFamilyCenter((state) => state.epoch);
  const activeChild = useFamilyCenter((state) => state.linksInitialized &&
    state.links.some((link) => link.link_status === LinkStatus.Active && link.link_type === LinkType.Child));
  useEffect(() => {
    if (enabled && user) void ensureFamilyCenter().catch(() => undefined);
  }, [enabled, user?.id, epoch]);
  if (!enabled || !(user?.nsfw_allowed === true || activeChild)) return null;
  return <FamilyShortcut key={epoch} selected={selected} />;
}

function FamilyShortcut({ selected }: { selected: boolean }) {
  const pending = useFamilyCenter(incomingFamilyRequests);
  const [dismissing, setDismissing] = useState(false);
  return <li className="dm_channel familyNav"><div className={cx("dm_interactive", selected && "dm_interactiveSelected")}>
    <a className="dm_link dm_linkButton" href="/family-center" aria-current={selected ? "page" : undefined}
      {...privateTabLink} onClick={(event) => { event.preventDefault(); navigate("/family-center"); }}>
      <div className="dmtext_layout dm_avatarWithText"><div className="dmtext_avatar"><GroupIcon size="refresh_sm" className="dm_linkButtonIcon" /></div><div className="dmtext_content"><div className="dmtext_name">{t("Rkdixs")}</div></div>{pending > 0 && <span className="familyNav_pending"><Badge count={pending} /></span>}</div>
    </a>
    <button className="dm_closeButton" aria-label={t("cpT0Cq")} onClick={() => setDismissing(true)}><div className="dm_innerCloseButton"><XSmallIcon size="sm" className="dm_closeIcon" /></div></button>
  </div>{dismissing && <FamilyDisableConfirmation onClose={() => setDismissing(false)} />}</li>;
}
