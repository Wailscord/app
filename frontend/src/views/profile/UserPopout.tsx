import { Scroller, Spinner, cx } from "@/components/common";
import { t } from "@/i18n";
import { sendDirectMessage } from "@/stores/actions/people";
import { canMessageFromProfile } from "@/stores/actions/profileReply";
import { useMemberStore } from "@/stores/member";
import { useRelationshipStore } from "@/stores/relationship";
import { showToast } from "@/extensions/registry";
import { ProfileHeader, ProfileName } from "./ProfileHeader";
import { useProfileLayers } from "./ProfileLayers";
import { EditProfileButton } from "./EditProfileButton";
import { ProfileBody } from "./ProfileBody";
import { ProfileComposer } from "./RichInput";
import type { OpenProfile } from "./ProfileUpdates";
import { PrivateProfileBar, RestrictedCard, useProfileGate } from "./RestrictedProfile";
import { openUserProfileModal } from "./UserProfileModal";
import { useProfileData } from "./useProfileData";
import "./profile.css";

export interface UserPopoutProps {
  userId: string;
  guildId?: string | null;
  channelId?: string | null;
  onClose: () => void;
}

export function UserPopout({ userId, guildId, channelId, onClose }: UserPopoutProps) {
  const data = useProfileData(userId, guildId);
  const { theme } = data;
  const gate = useProfileGate(userId);
  const { layers, style } = useProfileLayers(data.profile, "popout", theme.style);
  useRelationshipStore((s) => s.v);
  useMemberStore((s) => s.v);
  const canMessage = canMessageFromProfile(userId);
  const open: OpenProfile = (tab, target) => {
    onClose();
    openUserProfileModal(userId, typeof target === "object" ? undefined : guildId ?? undefined, tab, target);
  };
  if (gate.reason) return <RestrictedCard userId={userId} guildId={guildId} surface="popout" show={gate.show} />;
  if (data.user == null) return <div className="up-outer user-profile-popout"><Spinner /></div>;
  return <section className={cx("up-outer up-themeContainer user-profile-popout", theme.className)} style={style} aria-label={t("KRe1Fk", { name: data.name })}>
    <div className="up-inner">
      {data.profile?.private && <PrivateProfileBar />}
      <ProfileHeader data={data} guildId={guildId} onClose={onClose} />
      <Scroller className="up-body" fade>
        <ProfileName data={data} onOpen={() => open()} onNote={() => open(undefined, "note")} />
        <ProfileBody data={data} guildId={guildId} channelId={channelId} surface="popout" onOpen={open} onClose={onClose} />
        {data.loading && <Spinner />}
      </Scroller>
      <div className="up-footer">{data.isSelf ? <EditProfileButton userId={userId} guildId={guildId} onClose={onClose} /> :
        canMessage && <ProfileMessageInput userId={userId} name={data.name} onClose={onClose} />}</div>
    </div>
    {layers}
  </section>;
}

function ProfileMessageInput({ userId, name, onClose }: { userId: string; name: string; onClose: () => void }) {
  return <ProfileComposer label={t("0ZQw/X", { name })} submit={async (content) => {
    try { await sendDirectMessage(userId, content, "User Profile"); } catch (error) {
      showToast(error instanceof Error ? error.message : String(error), { kind: "error" });
      throw error;
    }
    onClose();
  }} />;
}
