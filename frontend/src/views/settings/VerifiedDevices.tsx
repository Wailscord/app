import { useEffect, useState } from "react";
import { Avatar, Button, Clickable, ConfirmModal, Text } from "@/components/common";
import type { User } from "@/discord/types";
import { t, tx, type MessageKey } from "@/i18n";
import { TrashIcon, XSmallIcon } from "@/icons";
import { useUser } from "@/stores";
import { api } from "@/stores/actions/messages";
import { upsertUser } from "@/stores/user";
import { changePersistentCodes, clearVerification, useVoiceVerification } from "@/stores/voiceVerification";
import { defaultAvatarURL, userAvatarURL } from "@/utils/cdn";
import { userTag } from "@/utils/names";
import { reconnectVoice, useLiveVoice } from "@/views/audio/liveVoice";
import { encryptionHelp } from "@/views/audio/VoiceVerification";
import { openAlert } from "@/views/menus/alert";
import { openModal } from "@/views/menus/shared";
import { openUserProfileModal } from "@/views/profile/UserProfileModal";
import { Category, ToggleSetting } from "./ui";
import "./verifiedDevices.css";

const units: readonly (readonly [seconds: number, key: MessageKey])[] = [
  [12 * 30 * 86400, "F1wqkD"], [30 * 86400, "iT+b+2"], [7 * 86400, "dLurKZ"], [86400, "LE8a2H"], [3600, "KULxVS"], [60, "ws6rWq"],
];

export function verifiedAgo(time: number, now = Date.now()) {
  const seconds = Math.floor((now - time) / 1000);
  const [size, key] = units.find(([unit]) => seconds > unit) ?? [1, "/w0Qpw"];
  return t(key, { count: Math.round(seconds / size) });
}

function confirmClear(title: string, subtitle: string, clear: () => void) {
  openModal((close) => <ConfirmModal title={title} subtitle={subtitle} confirmText={t("cY+Oob")} cancelText={t("ETE/oC")} onConfirm={clear} onClose={close} />);
}

function VerifiedUser({ id, account }: { id: string; account: string }) {
  const user = useUser(id);
  const devices = useVoiceVerification((s) => s.v && s.devices.get(id));
  useEffect(() => {
    if (!user) void api<User>("GET", `/users/${id}`).then((found) => { if (found.id === id) upsertUser(found); }, () => {});
  }, [id, user]);
  if (!devices) return null;
  const name = user ? userTag(user) : id;
  const keys = [...devices].sort((a, b) => b[1] - a[1]);
  return <section className="verifiedUser" aria-label={name}>
    <div className="verifiedUserHeader">
      <Avatar size={40} src={user ? userAvatarURL(user, false, 80) : defaultAvatarURL(id)} aria-hidden />
      <div className="verifiedUserName">
        <Clickable onClick={() => openUserProfileModal(id)}><Text variant="body-md/semibold" color="interactive-text-active">{name}</Text></Clickable>
        <Text variant="body-md/medium">{t("/MBjYF", { count: keys.length })}</Text>
      </div>
      <Button variant="icon-only" size="small" icon={TrashIcon} aria-label={t("K6NGBy", { username: name })}
        onClick={() => confirmClear(t("K6NGBy", { username: user?.global_name ?? user?.username ?? id }), t("F1BQK3"), () => clearVerification(account, id))} />
    </div>
    {keys.map(([key, time], index) => <div key={key} className="verifiedDevice">
      <div className="verifiedUserName">
        <Text variant="body-sm/semibold" color="interactive-text-active">{t("N4qBBO", { index: index + 1 })}</Text>
        <Text variant="body-sm/medium">{verifiedAgo(time)}</Text>
      </div>
      <Button variant="icon-only" size="small" icon={XSmallIcon} aria-label={t("hdL152")}
        onClick={() => confirmClear(t("hdL152"), t("8VGYKg"), () => clearVerification(account, id, key))} />
    </div>)}
  </section>;
}

function PersistentCodes() {
  const account = useVoiceVerification((s) => s.account);
  const enabled = useVoiceVerification((s) => s.persistent);
  const [busy, setBusy] = useState(false);
  async function apply(value: boolean) {
    setBusy(true);
    try { await changePersistentCodes(account, value); return true; }
    catch (error) { openAlert({ title: t("R0RpRX"), body: error instanceof Error ? error.message : t("eAn6z2") }); }
    finally { setBusy(false); }
  }
  function change(value: boolean) {
    const { call } = useLiveVoice.getState();
    if (!call || call.stageId) { void apply(value); return; }
    openAlert({ title: t(value ? "DRFN1B" : "q29xJz"), body: t(value ? "y015ZY" : "E66FQn"), confirmText: t("aTuFYT"), cancelText: t("ETE/oC"),
      onConfirm: () => void apply(value).then((done) => done && reconnectVoice()) });
  }
  return <ToggleSetting title={t("opi/XK")} subtitle={tx("/T+ZlP", { helpArticle: encryptionHelp })} value={enabled} disabled={busy || !account} onChange={change} />;
}

export function VerifiedDevices() {
  const account = useVoiceVerification((s) => s.account);
  const devices = useVoiceVerification((s) => s.v ? s.devices : undefined);
  return <Category title={t("bTwjaz")} id="voice-security">
    <PersistentCodes />
    {!!devices?.size && <div><Text variant="body-md/medium" color="text-strong">{t("5b3FNI")}</Text>
      <Text variant="body-sm/normal" color="text-subtle">{tx("jrTSWU", { helpArticle: encryptionHelp })}</Text></div>}
    {[...devices?.keys() ?? []].map((id) => <VerifiedUser key={id} id={id} account={account} />)}
  </Category>;
}
