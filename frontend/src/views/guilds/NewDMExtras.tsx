import { useEffect, useState } from "react";
import { Avatar, Button, Clickable, Modal, Text, TextInput, Tooltip, cx } from "@/components/common";
import type { Channel, User } from "@/discord/types";
import { CameraIcon, NitroWheelIcon } from "@/icons";
import { t, type MessageKey } from "@/i18n";
import { showToast } from "@/extensions/registry";
import { channelPath, navigate } from "@/router";
import { useCurrentUser } from "@/stores";
import { createGroupInvite, groupInviteAge, groupMemberLimit, matchingGroups } from "@/stores/actions/groupDM";
import { inviteLink } from "@/stores/actions/invites";
import { hasNitroPerk } from "@/discord/nitroPerk";
import { channelIconURL, privateChannelName, relativeTime, timestampFromId } from "@/utils";
import { groupDMName } from "@/views/menus/groupDM";
import { openModal } from "@/views/menus/shared";
import { openNitroPurchase } from "@/views/nitroOrbs";
import { ImageSelector } from "@/views/settings/ProfileImagePicker";
import { hideInstantInvites, useStreamerMode } from "@/views/settings/streamerMode";

const raised = 25;

export function GroupDetailsForm({ people, name, setName, icon, setIcon }: {
  people: User[]; name: string; setName(name: string): void; icon: string | null; setIcon(icon: string | null): void;
}) {
  const [picking, setPicking] = useState(false);
  const label = t("YynaLK");
  return <div className="dm-details">
    {picking && <ImageSelector group field="avatar" canAnimate onChange={setIcon} close={() => setPicking(false)} />}
    <button type="button" className="dm-groupIcon wc-focus-ring" aria-label={t("0qPSMV")} onClick={() => setPicking(true)}>
      {icon ? <img src={icon} alt="" /> : <CameraIcon size="sm" />}
    </button>
    <Text variant="body-sm/medium" color="text-muted" aria-hidden>{label}</Text>
    <TextInput aria-label={label} value={name} onChange={setName} maxLength={100} placeholder={privateChannelName({ id: "0", type: 3 }, people)} />
  </div>;
}

export function confirmNewGroup(ids: readonly string[], create: () => void) {
  const groups = matchingGroups(ids);
  if (!groups.length) return create();
  openModal((close) => <Modal size="small" title={t("uFHxNd")} subtitle={t("rIsSqE")} onClose={close} footer={<>
    <Button variant="secondary" onClick={close}>{t("ETE/oC")}</Button>
    <Button onClick={() => { close(); create(); }}>{t("KCNNJu")}</Button>
  </>}>
    <Text variant="body-md/normal" className="dm-existing">{t("cjE7wH")}</Text>
    {groups.map((group) => <ExistingGroup key={group.id} group={group} close={close} />)}
  </Modal>);
}

function ExistingGroup({ group, close }: { group: Channel; close(): void }) {
  const name = groupDMName(group);
  return <Clickable className="dm-existingGroup" onClick={() => { navigate(channelPath(null, group.id)); close(); }}>
    <Avatar size={24} src={channelIconURL(group)} aria-hidden />
    <Text tag="span" variant="body-sm/medium" color="text-strong">{name}</Text>
    <Text tag="span" variant="body-xs/normal" color="text-muted">{relativeTime(timestampFromId(group.last_message_id ?? group.id))}</Text>
  </Clickable>;
}

export function GroupInviteLink({ channel }: { channel: Channel }) {
  const hidden = useStreamerMode(hideInstantInvites);
  const [code, setCode] = useState("");
  const [copied, setCopied] = useState(false);
  const [creating, setCreating] = useState(true);
  const age = groupInviteAge(), days = Math.floor(age / 86400);
  useEffect(() => {
    if (!creating) return;
    let live = true;
    createGroupInvite(channel.id).then((invite) => { if (live) setCode(invite.code); }, (error: unknown) => console.error("[groupDM] invite failed", error))
      .finally(() => { if (live) setCreating(false); });
    return () => { live = false; };
  }, [channel.id, creating]);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1000);
    return () => clearTimeout(timer);
  }, [copied]);
  function press() {
    if (!code) return setCreating(true);
    navigator.clipboard.writeText(inviteLink(code)).then(() => setCopied(true), (error: unknown) => showToast(String(error), { kind: "error" }));
  }
  const expiry = days <= 1 ? t("ZVdJMy", { numHours: Math.round(age / 3600) }) : t("T96qss", { numDays: days });
  return <div className="dm-inviteLink">
    <TextInput label={t("dTqtcN")} helperText={code ? expiry : undefined} readOnly value={code ? hidden ? t("6HzNgZ") : inviteLink(code) : ""} placeholder={inviteLink(t("lPVBqP"))}
      trailing={<Button size="small" variant={copied ? "success" : "brand"} disabled={creating} onClick={press}>{t(code ? copied ? "q30c5i" : "OpuAlK" : "qzxqUf")}</Button>} />
  </div>;
}

function upgradeLabel(premiumType?: number | null): MessageKey { return premiumType ? "KfitWs" : "Sqrz1V"; }

function NitroButton({ close }: { close?(): void }) {
  const me = useCurrentUser();
  return <Button icon={NitroWheelIcon} size={close ? "medium" : "small"} onClick={() => { close?.(); openNitroPurchase(); }}>{t(upgradeLabel(me?.premium_type))}</Button>;
}

export function MemberCount({ count }: { count: number }) {
  const me = useCurrentUser(), limit = groupMemberLimit(me), entitled = hasNitroPerk(me, 38) && limit > 10;
  const text = <span className={cx("dm-count", entitled && "dm-nitroCount", count > 10 && "dm-boosted", !entitled && count >= limit && "dm-full")} tabIndex={entitled ? 0 : undefined}>
    {entitled && <NitroWheelIcon size="xxs" color="currentColor" aria-hidden />}
    <Text tag="span" variant="body-md/normal" color="none">{t("9EQix0", { numMembers: count, maxMemberLimit: limit })}</Text>
  </span>;
  return entitled ? <Tooltip text={<><strong>{t("u1ilug")}</strong><br />{t("mr27w/", { number: raised })}</>}>{text}</Tooltip> : text;
}

export function GroupLimitBanner() {
  return <div className="dm-limit" role="status">
    <div><Text variant="body-md/medium" color="text-strong">{t("KCD0Hp")}</Text><Text variant="body-xs/normal">{t("8o8Zk5", { number: raised })}</Text></div>
    <NitroButton />
  </div>;
}

export function FullGroupModal({ upsell, onClose }: { upsell: boolean; onClose(): void }) {
  const limit = groupMemberLimit();
  return <Modal size="small" title={t("IyBYPN", { number: upsell ? 10 : limit })}
    subtitle={upsell ? t("Ae97n/", { number: raised }) : t("xYr004", { number: limit })} onClose={onClose} footer={upsell && <>
      <Button variant="secondary" onClick={() => { onClose(); navigate("/store"); }}>{t("PUZmk4")}</Button>
      <NitroButton close={onClose} />
    </>} />;
}
