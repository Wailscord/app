import { Button, Scroller, cx } from "@/components/common";
import { t } from "@/i18n";
import { ProfileHeader, ProfileName } from "./ProfileHeader";
import { useProfileLayers } from "./ProfileLayers";
import { ProfileBody } from "./ProfileBody";
import type { OpenProfile } from "./ProfileUpdates";
import { PrivateProfileBar, RestrictedCard, useProfileGate } from "./RestrictedProfile";
import { openUserProfileModal } from "./UserProfileModal";
import { useProfileData } from "./useProfileData";
import "./profile.css";

export function DMProfilePanel({ userId }: { userId: string }) {
  const data = useProfileData(userId, null);
  const { theme } = data;
  const gate = useProfileGate(userId);
  const { layers, style } = useProfileLayers(data.profile, "sidebar", theme.style);
  const open: OpenProfile = (tab, target) => openUserProfileModal(userId, undefined, tab, target);
  if (data.user == null) return null;
  return <aside className="up-sidebar" aria-label={t("KRe1Fk", { name: data.name })}>
    {gate.reason ? <RestrictedCard userId={userId} surface="sidebar" show={gate.show} /> :
      <section className={cx("up-outer user-profile-sidebar user-profile-sidebar-redesign", theme.className)} style={style}>
        <div className="up-inner">{data.profile?.private && <PrivateProfileBar />}
          <Scroller type="none" className="up-sidebarScroller">
            <ProfileHeader data={data} onClose={() => undefined} />
            <div className="up-sidebarBody">
              <ProfileName data={data} onOpen={() => open()} onNote={() => open(undefined, "note")} />
              <ProfileBody data={data} surface="sidebar" onOpen={open} />
            </div>
          </Scroller>
          <div className="up-sidebarFooter"><Button fullWidth variant="secondary" onClick={() => open()}>{t("+Xp3hq")}</Button></div>
        </div>
        {layers}
      </section>}
  </aside>;
}
