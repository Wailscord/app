import { useEffect, useMemo, type ReactElement } from "react";
import { TabTooltip } from "@/components/common";
import { t } from "@/i18n";
import { proxied } from "@/platform/native";
import { readJSON, writeJSON } from "@/stores/core";
import { FRIENDS_TAB_BADGE, dismissRecurring, useDismissedWithin } from "@/stores/discovery";
import { useRelationships } from "@/stores/relationship";
import { getCurrentUserId, getUser } from "@/stores/user";
import { useUIState } from "@/views/uiState";
import { useFriendAnniversaries } from "./anniversaries";
import type { FriendRow } from "./filter";

const WEEK = 7 * 86_400_000;
const ART = "https://cdn.discordapp.com/assets/content/10f99755a4744f5618c8273577d56fbcc1276d1fb7c55e67cb739da0bf9ec4ab.svg";
const key = (account: string) => `FriendsTabAnniversaries:${account}`;
const shown = (account: string) => readJSON<string[]>(key(account), []);

export function useMarkAnniversariesShown(ids: readonly string[]) {
  const list = ids.join(",");
  useEffect(() => {
    const account = getCurrentUserId();
    if (account && list) writeJSON(key(account), list.split(","));
  }, [list]);
}

export function useAnniversaryBadge(selected: boolean) {
  const relationships = useRelationships();
  const rows = useMemo(() => relationships.flatMap((relationship): Pick<FriendRow, "user" | "relationship">[] => {
    const user = getUser(relationship.id) ?? relationship.user;
    return user ? [{ user, relationship }] : [];
  }), [relationships]);
  const years = useFriendAnniversaries(rows, true);
  const dismissed = useDismissedWithin(FRIENDS_TAB_BADGE, WEEK);
  const account = getCurrentUserId();
  if (!account || selected || dismissed || [...years.keys()].every((id) => shown(account).includes(id))) return undefined;
  return () => {
    void dismissRecurring(FRIENDS_TAB_BADGE).catch(() => undefined);
    useUIState.setState({ requestedFriendsTab: "all" });
  };
}

export function AnniversaryTooltip({ show, children }: { show: boolean; children: ReactElement }) {
  if (!show) return children;
  return <TabTooltip position="left" title={t("Thb5MO")} body={t("kGvgwS")} graphic={<img src={proxied(ART)} alt={t("4LohBA")} />}>{children}</TabTooltip>;
}
