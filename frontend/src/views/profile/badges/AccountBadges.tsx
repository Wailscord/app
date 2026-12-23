import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Badge } from "@/components/common";
import { RibbonIcon } from "@/icons";
import { t } from "@/i18n";
import { useAccountSecurityGeneration } from "@/stores/accountSecurity";
import { privatePanelSession, type PrivatePanelSession } from "@/stores/actions/privatePanelSession";
import { useExperimentBucket } from "@/stores/experiments";
import { useLurkingStore } from "@/stores/lurking";
import { useUserStore } from "@/stores/user";
import { openModal } from "@/views/menus/shared";
import { hidePersonalInformation, useStreamerMode } from "@/views/settings/streamerMode";
import { fetchBadges, type BadgeOwner, type DirectoryBadge } from "./directory";
import "./badges.css";

const BadgeDirectory = lazy(() => import("./BadgeDirectory"));
let dismissDirectory: (() => void) | undefined;

function canShow(session: PrivatePanelSession) {
  try { session.assertCurrent(); } catch { return false; }
  return !hidePersonalInformation(useStreamerMode.getState());
}

function DirectoryHost({ session, initial, selected, target, close, revoke, attach }: {
  session: PrivatePanelSession; target?: BadgeOwner; initial?: DirectoryBadge[]; selected?: number; close(): void; revoke(): void; attach(): () => void;
}) {
  const generation = useAccountSecurityGeneration();
  const [opened] = useState(generation);
  const valid = generation === opened && canShow(session);
  useLayoutEffect(attach, [attach]);
  useLayoutEffect(() => { if (!valid) close(); }, [valid, close]);
  return valid ? <Suspense fallback={null}><BadgeDirectory session={session} initial={initial} selected={selected} target={target} close={close} revoke={revoke} /></Suspense> : null;
}

function showDirectory(initial?: DirectoryBadge[], selected?: number, target?: BadgeOwner) {
  const { currentUserId, authSession } = useUserStore.getState();
  if (!currentUserId || !authSession || !useLurkingStore.getState().connected || hidePersonalInformation(useStreamerMode.getState())) return;
  dismissDirectory?.();
  let open = true;
  let attached = true;
  const attach = () => {
    attached = true;
    return () => { attached = false; };
  };
  const session = privatePanelSession(() => open && attached && !hidePersonalInformation(useStreamerMode.getState()));
  const revoke = () => { open = false; };
  const close = () => {
    revoke();
    if (dismissDirectory === close) dismissDirectory = undefined;
    remove();
  };
  const remove = openModal(() => <DirectoryHost session={session} initial={initial} selected={selected} target={target} close={close} revoke={revoke} attach={attach} />);
  dismissDirectory = close;
}

export function openBadgeDirectory(selected?: number, target?: BadgeOwner) {
  showDirectory(undefined, selected, target);
}

function BadgeAction({ onClose }: { onClose(): void }) {
  const mounted = useRef(false);
  const [session] = useState(() => privatePanelSession(() => mounted.current && !hidePersonalInformation(useStreamerMode.getState())));
  const [badges, setBadges] = useState<DirectoryBadge[]>();
  const unreadEnabled = useExperimentBucket("2026-10-badges-unread-state") === 1;
  useLayoutEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useEffect(() => {
    if (!unreadEnabled) return;
    let active = true;
    fetchBadges(session).then((catalog) => { if (active) setBadges(catalog); }, () => {
      if (active) setBadges(undefined);
    });
    return () => { active = false; };
  }, [session, unreadEnabled]);
  const count = unreadEnabled ? badges?.filter((badge) => badge.has_updates === true).length ?? 0 : 0;
  return <li className="acp-item"><div className="acp-row">
    <button type="button" className="acp-action wc-focus-ring" aria-haspopup="dialog" onClick={() => {
      if (!canShow(session)) return;
      showDirectory(badges);
      onClose();
    }}>
      <span className="acp-icon"><RibbonIcon size="xs" color="currentColor" /></span>
      <span className="acp-label">{t("l6w3Vj")}{count > 0 && <Badge className="abd-count" count={count} aria-label={t("v9Dvub", { count })} />}</span>
    </button>
  </div></li>;
}

export function AccountBadges({ onClose, hasVisibleBadges }: { onClose: () => void; hasVisibleBadges: boolean }) {
  const hideRow = useExperimentBucket("2026-12-account-popout-hide-badges-menu-item") === 1;
  const hidden = useStreamerMode(hidePersonalInformation);
  const generation = useAccountSecurityGeneration();
  const connected = useLurkingStore((state) => state.connected);
  const authenticated = useUserStore((state) => !!state.currentUserId && !!state.authSession);
  if (!authenticated || !connected || hidden || hideRow && hasVisibleBadges) return null;
  return <BadgeAction key={generation} onClose={onClose} />;
}
