import { lazy, Suspense, useRef } from "react";
import { Button, DiscoveryCoachmark, Tooltip } from "@/components/common";
import { RelationshipType } from "@/discord/types";
import { FriendsIcon } from "@/icons";
import { t } from "@/i18n";
import { getRelationships, getStatus, useExperimentBucket, usePresenceStore, useRelationshipStore, useUserStore } from "@/stores";
import { dismissDiscoveryContent, DiscoveryContent, useDiscoveryContent } from "@/stores/discovery";
import { useLurkingStore } from "@/stores/lurking";
import { useDiscoveryVisibility } from "@/views/discovery";
import { settingError } from "@/views/settings/prefs";
import { useFriendsDock } from "./DockPlacement";
import "./friendsEntry.css";

const Sidebar = lazy(async () => ({ default: (await import("./FriendsSidebar")).FriendsSidebar }));
const Widget = lazy(async () => ({ default: (await import("./FriendsWidget")).FriendsWidget }));
const hint = DiscoveryContent.FRIENDS_SIDEBAR_APP_BAR_TOGGLE_COACHMARK;

function onlineFriends() {
  let count = 0;
  for (const r of getRelationships()) {
    if (r.type === RelationshipType.FRIEND && getStatus(r.id) !== "offline") count++;
  }
  return count;
}

function SidebarToggle({ collapsed, onCollapse }: { collapsed: boolean; onCollapse(value: boolean): void }) {
  const button = useRef<HTMLButtonElement>(null);
  const allowed = useDiscoveryVisibility(collapsed);
  const shown = useDiscoveryContent(hint, allowed);
  useRelationshipStore(onlineFriends);
  const count = usePresenceStore(onlineFriends);
  const label = t(collapsed ? "sgse8P" : "ZsAL7q");
  function dismiss() { void dismissDiscoveryContent(hint).catch(settingError); }
  function toggle() {
    if (shown) dismiss();
    onCollapse(!collapsed);
  }
  return <>
    <Tooltip text={label} position="bottom" labelChild={false} shouldShow={!shown}>
      <button ref={button} className="friendsDockChip body-sm/semibold wc-focus-ring" type="button"
        onClick={toggle} aria-label={label} aria-pressed={!collapsed}>
        <span className="friendsDockIcon" data-online={count > 0}><FriendsIcon size="xs" /></span>{count}
      </button>
    </Tooltip>
    <DiscoveryCoachmark target={button} shown={shown} align="end" position="bottom" onClose={dismiss}
      title={t("Z3LquY")} body={t("Z2Ri4D")} actions={<Button variant="brand" onClick={toggle}>{t("sgse8P")}</Button>} />
  </>;
}

export function FriendsTools() {
  const account = useUserStore((s) => s.currentUserId);
  const generation = useLurkingStore((s) => s.connected ? s.generation : null);
  const widget = useExperimentBucket("2026-02-friends-list") === 1;
  const dock = useFriendsDock();
  if (!account || generation == null) return null;
  return <>
    {widget && <Suspense fallback={null}><Widget key={generation} account={account} /></Suspense>}
    {dock?.appBar && <SidebarToggle collapsed={dock.collapsed} onCollapse={dock.onCollapse} />}
  </>;
}

export function FriendsDockPanel() {
  const dock = useFriendsDock();
  const generation = useLurkingStore((s) => s.generation);
  if (!dock || dock.appBar && dock.collapsed) return null;
  return <Suspense fallback={null}><Sidebar key={generation} {...dock} /></Suspense>;
}
