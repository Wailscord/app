import { useEffect, useState } from "react";
import { Button, CopyButton, Modal, Spinner, Text, TextBadge, Tooltip, type MenuEntry } from "@/components/common";
import type { Channel } from "@/discord/types";
import { t, tx } from "@/i18n";
import { ShieldLockIcon, UserCheckIcon } from "@/icons";
import { useMember, useRelationship, useUser } from "@/stores";
import { getCurrentUserId, useUserStore } from "@/stores/user";
import { useVoiceStatesForChannel } from "@/stores/voiceState";
import { clearVerification, isKeyVerified, matchesAccount, registerVoiceKey, useVoiceVerification, verifyKey } from "@/stores/voiceVerification";
import { displayName } from "@/utils";
import { openAlert } from "@/views/menus/alert";
import { openModal } from "@/views/menus/shared";
import { streamPrivacyCode, useLiveVoice, voicePeerCode } from "./liveVoice";
import { refreshPeerKeys, usePeerKeys, useVerifiedPeer } from "./voicePeerKeys";
import "./voiceConnection.css";
import "./voiceVerification.css";

export const encryptionHelp = "https://support.discord.com/hc/articles/25968222946071";

function CodeBlock({ title, groups, badge }: { title: string; groups?: string[] | null; badge?: string }) {
  return <div className="voiceCode">
    <div className="voiceCodeTitle">
      <Text tag="h2" variant="body-sm/semibold" color="text-strong">{title}</Text>
      {groups && <CopyButton text={groups.join(" ")} variant="icon-only" size="small" label={t("OpuAlK")} />}
      <span className="voiceCodeBadge">{groups ? badge && <TextBadge expressive={badge === t("UNUuem")}>{badge}</TextBadge> : <Spinner type="spinningCircle" />}</span>
    </div>
    {groups && <div className="voicePrivacyCode" dir="ltr">
      {groups.map((digits, i) => <Text key={i} variant="mono-md/bold" selectable>{digits}</Text>)}
    </div>}
  </div>;
}

function inconsistentKeys(name: string) {
  openAlert({ title: t("mznLyR"), body: tx("WY6IKb", { username: name }) });
}

function usePairCode(user: string) {
  const [key] = useState(() => usePeerKeys.getState().peers[user]?.key);
  const [groups, setGroups] = useState<string[]>();
  const [persistent, setPersistent] = useState<boolean>();
  useEffect(() => {
    if (!key) return;
    let active = true;
    void voicePeerCode(user, key).then((code) => { if (active) setGroups(code); }, () => {});
    void matchesAccount(user, key).then((matches) => { if (active) setPersistent(matches); });
    return () => { active = false; };
  }, [user, key]);
  return { key, groups, persistent };
}

function useOwnPersistence(account: string) {
  const [registered, setRegistered] = useState(false);
  const enabled = useVoiceVerification((s) => s.persistent);
  useEffect(() => {
    if (!enabled) return setRegistered(false);
    let active = true;
    void registerVoiceKey(account).then((matches) => { if (active) setRegistered(matches); }, () => {});
    return () => { active = false; };
  }, [account, enabled]);
  return registered;
}

function useKeyMismatch(user: string, found: () => void) {
  const mismatch = usePeerKeys((s) => !!s.peers[user]?.mismatch);
  useEffect(() => {
    const timer = setInterval(() => { void refreshPeerKeys().catch(() => {}); }, 1000);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => {
    if (!mismatch) return;
    const timer = setTimeout(found, 1000);
    return () => clearTimeout(timer);
  }, [mismatch]);
}

function UserVerification({ user, name, close }: { user: string; name: string; close(): void }) {
  const [account] = useState(() => useVoiceVerification.getState().account);
  const { key, groups, persistent } = usePairCode(user);
  const own = useOwnPersistence(account);
  const verified = useVoiceVerification(({ devices, temporary }) => !!key && (temporary.get(user) === key || !!devices.get(user)?.has(key)));
  const others = useVoiceVerification(({ devices }) => [...devices.get(user)?.keys() ?? []].filter((other) => other !== key).length);
  const current = useUserStore((s) => s.currentUserId === account);
  const connected = useLiveVoice((s) => !!s.stats?.verificationId);
  useKeyMismatch(user, () => { close(); inconsistentKeys(name); });
  useEffect(() => { if (!current || !connected) close(); }, [current, connected, close]);
  return <Modal title={t("/WPGnF")} subtitle={tx("oc2kce", { username: name })} size="small" onClose={close} footer={<>
    <Button variant="secondary" onClick={close}>{t("ETE/oC")}</Button>
    <Button disabled={!groups || persistent === undefined} onClick={() => {
      if (!key) return;
      if (verified) clearVerification(account, user, key);
      else verifyKey(account, user, key, persistent === true);
      close();
    }}>{t(verified ? "Osb+/n" : "0tvNAn")}</Button>
  </>}>
    {others > 0 && <Text className="voiceCodeOthers" variant="body-sm/medium">{t("uZDkz0", { count: others })}</Text>}
    <CodeBlock title={t("/WPGnF")} groups={groups} badge={t(verified ? "UNUuem" : "y2b7CA")} />
    <Text variant="body-sm/normal" color="text-muted">{tx(own ? persistent ? "FJN+kh" : "p/9PGp" : persistent ? "qT5z87" : "6JLy+i", { username: name, helpArticle: encryptionHelp })}</Text>
  </Modal>;
}

function StreamPrivacy({ owner, close }: { owner: string; close(): void }) {
  const [groups, setGroups] = useState<string[]>();
  useEffect(() => {
    let active = true;
    const load = () => void streamPrivacyCode(owner).then((code) => { if (active) setGroups(code); }, () => { if (active) close(); });
    load();
    const timer = setInterval(load, 1000);
    return () => { active = false; clearInterval(timer); };
  }, [owner, close]);
  return <Modal title={t("QogHld")} subtitle={t("qODBkW")} size="small" onClose={close}>
    <CodeBlock title={t("cgBTyO")} groups={groups} />
    <Text variant="body-sm/normal" color="text-muted">{tx("H3+ktv", { helpArticle: encryptionHelp })}</Text>
  </Modal>;
}

export function useVerificationItem(channel: Channel, user: string): MenuEntry | undefined {
  const member = useMember(channel.guild_id, user);
  const relationship = useRelationship(user);
  const profile = useUser(user);
  const available = useLiveVoice((s) => s.call?.channelId === channel.id && !!s.stats?.verificationId);
  const known = usePeerKeys((s) => !!s.peers[user]);
  if (!available || !known) return;
  const name = displayName(profile, member, channel.guild_id ? null : relationship) || user;
  return { type: "item", id: "secure-frames-user-verification", label: t("8ErYvY"), icon: UserCheckIcon, action() {
    if (usePeerKeys.getState().peers[user]?.mismatch) return inconsistentKeys(name);
    openModal((close) => <UserVerification user={user} name={name} close={close} />);
  } };
}

export function useStreamPrivacyItem(channel: Channel, owner: string, watched: boolean): MenuEntry | undefined {
  const available = useLiveVoice((s) => s.call?.channelId === channel.id && !!s.stats?.verificationId);
  if (!available || !watched) return;
  return { type: "item", id: "secure-frames-stream-verification", label: t("tjbJbf"),
    action: () => openModal((close) => <StreamPrivacy owner={owner} close={close} />) };
}

export function VerifiedShield({ user, className }: { user: string; className?: string }) {
  const verified = useVerifiedPeer(user);
  return verified && <Tooltip text={t("ZEem6O")} labelChild={false}>
    <span role="img" className={className} aria-label={t("mR9cf3")}><ShieldLockIcon size="xs" /></span>
  </Tooltip>;
}

export function CallVerifiedShield({ channelId }: { channelId: string }) {
  const others = useVoiceStatesForChannel(channelId).filter((state) => state.user_id !== getCurrentUserId());
  const available = useLiveVoice((s) => s.call?.channelId === channelId && !!s.stats?.verificationId);
  const peers = usePeerKeys((s) => s.peers);
  const verified = useVoiceVerification(() => others.length > 0 && others.every(({ user_id: id }) => isKeyVerified(id, peers[id]?.key)));
  return available && verified && <Tooltip text={t("QyZ4Td")} labelChild={false}>
    <span role="img" className="callVerified" aria-label={t("VHXh8a")}><ShieldLockIcon size="xs" color="var(--interactive-text-default)" /></span>
  </Tooltip>;
}
