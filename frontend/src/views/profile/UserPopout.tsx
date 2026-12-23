import { useState } from "react";
import { Scroller, Spinner, cx } from "@/components/common";
import { t } from "@/i18n";
import { sendDirectMessage } from "@/stores/actions/people";
import { showToast } from "@/extensions/registry";
import { ProfileHeader, ProfileName } from "./ProfileHeader";
import { useProfileLayers } from "./ProfileLayers";
import { EditProfileButton } from "./EditProfileButton";
import { ProfileBody } from "./ProfileBody";
import type { OpenProfile } from "./ProfileUpdates";
import { PrivateProfileBar } from "./RestrictedProfile";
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
  const { layers, style } = useProfileLayers(data.profile, "popout", theme.style);
  const open: OpenProfile = (tab, target) => {
    onClose();
    openUserProfileModal(userId, typeof target === "object" ? undefined : guildId ?? undefined, tab, target);
  };
  if (data.user == null) return <div className="up-outer user-profile-popout"><Spinner /></div>;
  return <section className={cx("up-outer up-themeContainer user-profile-popout", theme.className)} style={style} aria-label={t("KRe1Fk", { name: data.name })}>
    <div className="up-inner">
      {data.profile?.private && <PrivateProfileBar />}
      <ProfileHeader data={data} guildId={guildId} onClose={onClose} />
      <Scroller className="up-body" fade>
        <ProfileName data={data} onOpen={() => open()} />
        <ProfileBody data={data} guildId={guildId} channelId={channelId} onOpen={open} onClose={onClose} />
        {data.loading && <Spinner />}
      </Scroller>
      <div className="up-footer">{data.isSelf ? <EditProfileButton userId={userId} guildId={guildId} onClose={onClose} /> : data.relationship?.type !== 2 && <ProfileMessageInput userId={userId} name={data.name} onClose={onClose} />}</div>
    </div>
    {layers}
  </section>;
}

export function ProfileMessageInput({ userId, name, onClose }: { userId: string; name: string; onClose: () => void }) {
  const [content, setContent] = useState("");
  const [busy, setBusy] = useState(false);
  const send = async () => {
    if (busy || content.trim() === "") return;
    setBusy(true);
    try { await sendDirectMessage(userId, content.trim(), "User Profile"); setContent(""); onClose(); }
    catch (error) { showToast(error instanceof Error ? error.message : String(error), { kind: "error" }); }
    finally { setBusy(false); }
  };
  return <form onSubmit={(event) => { event.preventDefault(); void send(); }}><input className="up-messageInput" aria-label={t("0ZQw/X", { name })} placeholder={t("0ZQw/X", { name })} value={content} maxLength={2000} onChange={(e) => setContent(e.currentTarget.value)} disabled={busy} /></form>;
}
