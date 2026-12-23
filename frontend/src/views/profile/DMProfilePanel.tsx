import { Scroller, cx } from "@/components/common";
import { ProfileHeader, ProfileName } from "./ProfileHeader";
import { useProfileLayers } from "./ProfileLayers";
import { ProfileBody } from "./ProfileBody";
import type { OpenProfile } from "./ProfileUpdates";
import { PrivateProfileBar } from "./RestrictedProfile";
import { openUserProfileModal } from "./UserProfileModal";
import { useProfileData } from "./useProfileData";
import { ProvisionalAccount } from "./ProvisionalAccount";
import "./profile.css";

export function DMProfilePanel({ userId }: { userId: string }) {
  const data = useProfileData(userId, null);
  const { theme } = data;
  const { layers, style } = useProfileLayers(data.profile, "sidebar", theme.style);
  const open: OpenProfile = (tab, target) => openUserProfileModal(userId, undefined, tab, target);
  if (data.user == null) return null;
  return <aside className={cx("up-outer user-profile-sidebar", theme.className)} style={style}>
    <div className="up-inner">{data.profile?.private && <PrivateProfileBar />}<Scroller className="up-sidebarScroller">
      <ProfileHeader data={data} onClose={() => undefined} />
      <div className="up-sidebarBody"><ProfileName data={data} onOpen={() => open()} large /><ProvisionalAccount user={data.user} /><ProfileBody data={data} onOpen={open} sidebar /></div>
    </Scroller></div>
    {layers}
  </aside>;
}
