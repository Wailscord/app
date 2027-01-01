import { Avatar, Heading, Text } from "@/components/common";
import { t } from "@/i18n";
import { Markdown, parseBio } from "@/markdown";
import { useMember, useSortedRoles } from "@/stores";
import { useCurrentUser } from "@/stores/user";
import { displayName, intToHex } from "@/utils";
import { displayAvatarURL } from "@/utils/cdn";
import { useUserProfile } from "@/views/profile/profileStore";

export function CommunityProfile({ guildId, userId }: { guildId: string; userId: string }) {
  const user = useCurrentUser();
  const member = useMember(guildId, userId);
  const roles = useSortedRoles(guildId).filter(({ id }) => id !== guildId && member?.roles.includes(id));
  const { profile } = useUserProfile(userId, guildId, { type: "popout" });
  if (!user) return null;
  const saved = profile?.guild_member_profile?.bio || profile?.user_profile?.bio, bio = typeof saved === "string" ? saved : "";
  return <aside className="communityProfile">
    <Heading variant="heading-sm/semibold" color="text-strong">{t("diTbF8")}</Heading>
    <Text variant="body-xs/normal" color="text-muted">{t("+8um3M")}</Text>
    <div className="communityProfileCard">
      <Avatar size={80} src={displayAvatarURL(user, member, guildId, false, 80)} aria-label={user.username} />
      <Text variant="body-lg/medium" color="text-strong" className="communityProfileName">{member?.nick ?? displayName(user)}</Text>
      {bio && <div className="communityProfileBio"><Markdown nodes={parseBio(bio)} /></div>}
      {roles.length > 0 && <><hr /><Text variant="body-xs/semibold" color="text-muted">{t("LPJmL/")}</Text>
        <div className="communityProfileRoles">{roles.map((role) => <span key={role.id}><i style={{ backgroundColor: role.color ? intToHex(role.color) ?? undefined : undefined }} />
          <Text tag="span" variant="body-xs/medium" color="text-strong">{role.name}</Text></span>)}</div></>}
    </div>
  </aside>;
}
