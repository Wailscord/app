import { useCallback, useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import { Button, Modal, Spinner, Text, Tooltip } from "@/components/common";
import { showToast } from "@/extensions/registry";
import { CheckmarkLargeIcon, CopyIcon, LinkIcon, QrCodeIcon } from "@/icons";
import { t, tx } from "@/i18n";
import { QRCode } from "@/screens/Login/QRCode";
import {
  canInviteGuardian, currentFamilyInvite, fetchFamilyCenter, fetchFamilyLinkCode, onIncomingFamilyRequest, useFamilyCenter, type FamilyInvite,
} from "@/stores/familyCenter";
import { useUserStore } from "@/stores/user";
import { hideInstantInvites, hidePersonalInformation, useStreamerMode } from "@/views/settings/streamerMode";
import { FAMILY_HELP } from "./shared";
import "./familyInvite.css";

function hidden() {
  const state = useStreamerMode.getState();
  return hidePersonalInformation(state) || hideInstantInvites(state);
}

export async function copyFamilyInvite(invite: FamilyInvite) {
  if (hidden() || invite !== currentFamilyInvite()) return false;
  try { await navigator.clipboard.writeText(invite.url); }
  catch {
    if (!hidden() && invite === currentFamilyInvite()) showToast(t("Wu8BK2"), { kind: "error" });
    return false;
  }
  return !hidden() && invite === currentFamilyInvite();
}

interface CardProps { invite: FamilyInvite; copy?(): Promise<boolean> }

function InviteLink({ invite, copy = () => copyFamilyInvite(invite) }: CardProps) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 1000);
    return () => clearTimeout(timer);
  }, [copied]);
  const label = t(copied ? "+5kSoW" : "WqhZss");
  return <div className="familyInviteLink">
    <input type="text" readOnly autoComplete="off" spellCheck={false} value={invite.url} aria-label={t("WqhZss")}
      onFocus={(event) => event.currentTarget.select()} onMouseDown={(event) => {
        if (event.button !== 0 || event.currentTarget === document.activeElement) return;
        event.preventDefault();
        event.currentTarget.focus();
      }} />
    {typeof navigator.clipboard?.writeText === "function" && <Tooltip text={label}>
      <Button variant="secondary" size="medium" icon={copied ? CheckmarkLargeIcon : CopyIcon} aria-label={label}
        onClick={() => void copy().then(setCopied)} />
    </Tooltip>}
    <span className="hiddenVisually" role="status">{copied && label}</span>
  </div>;
}

function Countdown({ expiresAt }: { expiresAt: number }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const remaining = Math.max(0, Math.ceil((expiresAt - now) / 1000));
  return <Text variant="body-sm/medium" color="text-muted">{t("RfkLDs")} {Math.floor(remaining / 60)}:{String(remaining % 60).padStart(2, "0")}</Text>;
}

export function FamilyInviteCard({ invite, copy }: CardProps) {
  return <div className="familyInviteContent">
    <div className="familyInviteCard">
      <div><Text variant="body-md/medium">{t("pojgfk")}</Text><Countdown expiresAt={invite.expiresAt} /></div>
      <div className="familyInviteQR" role="img" aria-label={t("Mi60fm")}><QRCode url={invite.url} size={200} /></div>
    </div>
    <Text className="familyInviteDivider" variant="body-sm/normal" color="text-muted">{t("TGr8Ws")}</Text>
    <InviteLink key={invite.url} invite={invite} copy={copy} />
  </div>;
}

function InvitationDialog({ invite, onClose, connectionEntry = false }: { invite: FamilyInvite | null; onClose(): void; connectionEntry?: boolean }) {
  useLayoutEffect(() => onIncomingFamilyRequest(onClose), [onClose]);
  return <Modal title={t(connectionEntry ? "ITlV6p" : "aCUVfL")} className="familyInviteModal" onClose={onClose}
    subtitle={invite && tx(connectionEntry ? "F4GT2S" : "2O6ltn", { link: FAMILY_HELP })}>
    {!invite ? <div className="familyInviteLoading"><Spinner aria-label={t("pfChQr")} /></div> : <FamilyInviteCard invite={invite} />}
  </Modal>;
}

function useFamilyInvitation(onUnavailable: () => void, initialize = false) {
  const auth = useUserStore((s) => s.authSession);
  const epoch = useFamilyCenter((s) => s.epoch);
  const invite = useFamilyCenter((s) => s.linkCode);
  const mounted = useRef(false);
  const failed = useEffectEvent(() => {
    if (mounted.current && !currentFamilyInvite() && !hidden()) onUnavailable();
  });
  const refresh = useEffectEvent(() => {
    void (async () => {
      if (initialize && !useFamilyCenter.getState().initialized) await fetchFamilyCenter();
      if (!mounted.current || auth !== useUserStore.getState().authSession || epoch !== useFamilyCenter.getState().epoch) return;
      await fetchFamilyLinkCode();
    })().catch((error: unknown) => {
      if (auth === useUserStore.getState().authSession && epoch === useFamilyCenter.getState().epoch &&
        !(error instanceof DOMException && error.name === "AbortError")) failed();
    });
  });
  useLayoutEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, [auth, epoch]);
  useEffect(() => { refresh(); }, [auth, epoch]);
  useEffect(() => {
    if (!invite) return;
    let timer: number;
    const schedule = () => {
      const remaining = invite.expiresAt - Date.now();
      if (remaining <= 0) refresh();
      else timer = window.setTimeout(schedule, Math.min(2_147_483_647, remaining));
    };
    schedule();
    return () => clearTimeout(timer);
  }, [invite]);
  return { invite: invite && invite.expiresAt > Date.now() ? invite : null, refresh };
}

function InvitationButtons() {
  const auth = useUserStore((s) => s.authSession);
  const [open, setOpen] = useState(false);
  const mounted = useRef(false);
  const { invite: available, refresh } = useFamilyInvitation(() => {
    if (open && canInviteGuardian()) {
      setOpen(false);
      showToast(t("Wu8BK2"), { kind: "error" });
    }
  });
  useLayoutEffect(() => {
    mounted.current = true;
    setOpen(false);
    return () => { mounted.current = false; };
  }, [auth]);
  useEffect(() => { if (open) refresh(); }, [open]);
  const copy = async () => {
    if (available && await copyFamilyInvite(available) && mounted.current) showToast(t("L/PwZf"), { kind: "success" });
  };
  return <div className="familyInviteButtons">
    <Button icon={QrCodeIcon} onClick={() => setOpen(true)}>{t("m/3urB")}</Button>
    <Button icon={LinkIcon} variant="secondary" disabled={!available || typeof navigator.clipboard?.writeText !== "function"}
      onClick={copy}>{t("WqhZss")}</Button>
    {open && <InvitationDialog invite={available} onClose={() => setOpen(false)} />}
  </div>;
}

function ConnectionEntryContent({ onClose }: { onClose(): void }) {
  const unavailable = useCallback(() => {
    showToast(t("Wu8BK2"), { kind: "error" });
    onClose();
  }, [onClose]);
  const { invite } = useFamilyInvitation(unavailable, true);
  return <InvitationDialog invite={invite} onClose={onClose} connectionEntry />;
}

export function FamilyConnectionEntry({ onClose }: { onClose(): void }) {
  const auth = useUserStore((s) => s.authSession);
  const state = useFamilyCenter();
  const privateMode = useStreamerMode(hidden);
  const [opened] = useState(() => ({ auth, epoch: state.epoch }));
  const current = opened.auth === auth && opened.epoch === state.epoch && !privateMode &&
    (!state.initialized || canInviteGuardian(state));
  useEffect(() => { if (!current) onClose(); }, [current, onClose]);
  return current ? <ConnectionEntryContent onClose={onClose} /> : null;
}

export function FamilyInviteActions() {
  const allowed = useFamilyCenter(canInviteGuardian);
  const privateMode = useStreamerMode(hidden);
  return allowed && !privateMode ? <InvitationButtons /> : null;
}
