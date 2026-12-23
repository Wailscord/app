import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { Button, DiscoveryCoachmark } from "@/components/common";
import { useDeadline } from "@/components/common/useDeadline";
import { showToast } from "@/extensions/registry";
import { t } from "@/i18n";
import { proxied } from "@/platform/native";
import { fetchConsents, useDataConsents } from "@/stores/actions/consent";
import type { UserProfile } from "@/stores/actions/misc";
import { codedLinkSession } from "@/stores/codedLinks";
import { readJSON, writeJSON } from "@/stores/core";
import { canShowDiscoveryContent, DiscoveryContent, dismissDiscoveryContent, useDiscoveryContent } from "@/stores/discovery";
import { useLurkingStore } from "@/stores/lurking";
import { getCurrentUserId, useUserStore } from "@/stores/user";
import { setting, useUserSetting } from "@/stores/userSettings";
import { hidePersonalInformation, useStreamerMode } from "@/views/settings/streamerMode";
import { useFeaturedWidgetPlays } from "./boardChoicesData";
import { readBoard } from "./boardDraft";
import type { ProfileWidget } from "./contentTypes";
import { openUserProfileModal } from "./UserProfileModal";

const offer = DiscoveryContent.APP_WIDGET_V2_PROFILE_UPSELL_COACHMARK;
const illustration = "https://cdn.discordapp.com/assets/content/c7446f4156b0cb7fde3b34dd50bb48a7f4699c72a5b2e42ba16091f8c8a93a13.svg";
const week = 7 * 86_400_000;

interface Props {
  target: RefObject<HTMLElement | null>;
  close: () => void;
  profile?: UserProfile;
}

export function GameStatsCoachmark({ profile, target, close }: Props) {
  const account = useUserStore(s => s.currentUserId);
  const connected = useLurkingStore(s => s.connected);
  const hidden = useStreamerMode(hidePersonalInformation);
  const consent = useDataConsents(s => s.saving ? false : s.values?.personalization);
  const next = useUserSetting(() => Number(setting("userContent", "recurringDismissibleContentStates", String(offer), "lastDismissedAtMs") ?? 0) + week);
  const ready = Date.now() >= next;
  useDeadline(ready ? Infinity : next);
  const widgets = useMemo(() => profile && !profile.private && profile.user.id === account ? readBoard(profile.widgets) : undefined, [profile, account]);
  const enabled = connected && !hidden && ready && !!account && !!widgets && widgets.length < 10;
  useEffect(() => {
    if (enabled && consent == null) void fetchConsents().catch(() => undefined);
  }, [enabled, consent]);
  return enabled && consent && <RecentGames key={account} account={account} widgets={widgets} target={target} close={close} />;
}

function eligible(account: string, session: AbortSignal) {
  const consent = useDataConsents.getState();
  return !session.aborted && getCurrentUserId() === account && !hidePersonalInformation(useStreamerMode.getState()) &&
    !consent.saving && !!consent.values?.personalization && canShowDiscoveryContent(offer);
}

function RecentGames({ account, widgets, target, close }: Omit<Props, "profile"> & { account: string; widgets: ProfileWidget[] }) {
  const key = `GameUpsellStore:${account}:${offer}`;
  const [dismissed, setDismissed] = useState(() => readJSON<string[]>(key, []));
  const expires = useFeaturedWidgetPlays();
  const games = new Set<string>();
  const now = Date.now();
  let first = Infinity;
  for (const [id, until] of expires) {
    if (until <= now || dismissed.includes(id) || widgets.some(({ data }) => data.type === "application" && data.application_id === id)) continue;
    games.add(id);
    first = Math.min(first, until);
  }
  useDeadline(first);
  const shown = useDiscoveryContent(offer, games.size > 0);
  const session = codedLinkSession();
  const acted = useRef(false);
  useEffect(() => {
    if (!shown) return;
    return () => queueMicrotask(() => {
      if (!target.current && !acted.current && eligible(account, session)) void dismissDiscoveryContent(offer).catch(() => undefined);
    });
  }, [shown, target, account, session]);
  if (!shown) return null;
  function finish(open: boolean) {
    if (!eligible(account, session) || Date.now() >= first) return;
    acted.current = true;
    const next = [...dismissed, ...games];
    setDismissed(next);
    writeJSON(key, next);
    void dismissDiscoveryContent(offer).catch(() => {
      if (!session.aborted) showToast(t("F8FvUy"), { kind: "error" });
    });
    if (open) {
      close();
      openUserProfileModal(account, undefined, "widgets", { highlightedApplicationIds: games, session });
    }
  }
  return <DiscoveryCoachmark shown target={target} position="right" align="end" gradient="blue" title={t("HMWL9c")} body={t("9hfy3A")}
    graphic={<img src={proxied(illustration)} alt="" />} onClose={() => finish(false)}
    actions={<Button variant="brand" onClick={() => finish(true)}>{t("VSLDly")}</Button>} />;
}
