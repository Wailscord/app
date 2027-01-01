import { lazy, Suspense, useEffect, useLayoutEffect, useState } from "react";
import { Button, NewBadge } from "@/components/common";
import { t } from "@/i18n";
import type { Wearable, WearKind } from "@/stores/actions/profileInventory";
import { DiscoveryContent, dismissDiscoveryContent, useDiscoveryContentDismissed } from "@/stores/discovery";
import type { useProfileWear } from "./profileWear";
import { settingError } from "./prefs";
import { ProfileSection } from "./ProfileSection";
import { useShopExit } from "./profileUpsells";

const Picker = lazy(async () => ({ default: (await import("./ProfileCollectiblePicker")).ProfileCollectiblePicker }));
const sections = [
  [0, "7v0T9P", "BVcYCx", "OrokWm"], [2, "x5CoXR", "BwdeM1", "9zwziY"],
  [1, "wR5wOo", "/dRfCf", "uMuafO"], [3, "GWrZOd", "9/hmle", "nQBruk"],
] as const;

export function ProfileCollectibles({ wear, disabled, unsaved, decorationRequest, onOpenChange, change }: {
  wear: ReturnType<typeof useProfileWear>; disabled: boolean; unsaved: boolean; decorationRequest?: number;
  onOpenChange(open: boolean): void; change(kind: WearKind, choice: Wearable | null): void;
}) {
  const [picker, setPicker] = useState<WearKind>();
  const { shop, confirm } = useShopExit(unsaved);
  const newFrames = DiscoveryContent.PROFILE_FRAME_USER_PROFILE_NEW_BADGE;
  const framesSeen = useDiscoveryContentDismissed(newFrames);
  const server = !!wear.preview.guildId;
  useLayoutEffect(() => () => onOpenChange(false), [onOpenChange]);
  useEffect(() => {
    if (!decorationRequest) return;
    setPicker(0);
    onOpenChange(true);
  }, [decorationRequest, onOpenChange]);
  function close() {
    setPicker(undefined);
    onOpenChange(false);
  }
  return <>
    {sections.map(([kind, title, pick, remove]) => (
      <ProfileSection key={kind} title={t(title)} nitro={server} badge={kind === 3 && !framesSeen && <NewBadge />}
        description={kind === 3 && !framesSeen ? t("yMoMAt") : undefined}>
        <div className="settingsNameStyleActions">
          <Button size="small" disabled={disabled} onClick={() => {
            setPicker(kind);
            onOpenChange(true);
            if (kind === 3 && !framesSeen) void dismissDiscoveryContent(newFrames).catch(settingError);
          }}>{t(pick)}</Button>
          {wear.selected[kind] && <Button variant="secondary" size="small" disabled={disabled} onClick={() => change(kind, null)}>
            {t(server && (kind !== 0 || wear.defaultDecoration) ? "CHf9iJ" : remove)}
          </Button>}
        </div>
      </ProfileSection>
    ))}
    {picker !== undefined && <Suspense fallback={null}><Picker kind={picker} preview={wear.preview} selected={wear.selected[picker]}
      apply={(choice) => { if (!disabled) change(picker, choice); }} close={close} shop={shop} /></Suspense>}
    {confirm}
  </>;
}
