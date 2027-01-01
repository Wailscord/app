import { useEffect, useState } from "react";
import { Button, Heading, Spinner, Text } from "@/components/common";
import { t } from "@/i18n";
import { CircleErrorIcon } from "@/icons";
import { InvitePreview } from "@/markdown/InvitePreview";
import { navigate } from "@/router";
import { fetchGuildProfile, type GuildProfile } from "@/stores/actions/guilds";
import { openDiscoveryScreening } from "@/stores/actions/lurking";
import { useScreeningStore } from "@/stores/actions/memberScreening";
import { DiscordAPIError } from "@/stores/actions/messages";
import { isJoinedGuild, useGuild } from "@/stores/guild";
import { useLurkingStore } from "@/stores/lurking";
import { useMember } from "@/stores/member";
import { activePrimaryGuild, serverTagOption } from "@/stores/primaryGuild";
import { getResolvedInvite, profileAction, useResolvedInvite } from "@/stores/resolvedInvites";
import { useCurrentUser } from "@/stores/user";
import { openModal } from "@/views/menus/shared";
import { openSettings } from "@/views/settings/store";
import { guildAcronym } from "./ordering";
import { ProfileDetails } from "./ProfileDetails";
import { visitDiscoveredServer } from "./visitDiscoveredServer";

const labels = { adopt: "cQDYRu", visit: "IRoQXr", application: "4yfIDk", apply: "7XdMW2", invite: "VJlc0S", preview: "VJlc0S" } as const;
function ProfileAction({ profile, close }: { profile: GuildProfile; close: () => void }) {
  const { id } = profile;
  const viewer = useCurrentUser();
  const guild = useGuild(id);
  const member = useMember(id, viewer?.id);
  const request = useScreeningStore((s) => s.requests.get(id));
  const invite = useResolvedInvite(id);
  if (!viewer) return null;
  const adopt = !!profile.tag && activePrimaryGuild(viewer)?.identity_guild_id !== id && !!serverTagOption(guild, viewer.id);
  const action = profileAction(profile, !!member?.joined_at && isJoinedGuild(id), adopt, !!request, invite);
  if (!action) return null;
  function activate() {
    if (!viewer || invite !== getResolvedInvite(id)) return;
    close();
    switch (action) {
      case "adopt": return openSettings("profiles", { adoptTag: id });
      case "application": return navigate(`/member-verification/${id}`);
      case "apply":
        if (profile.visibility === 3 || !invite) return openDiscoveryScreening(id, invite?.code);
        break;
      case "preview": case "visit": return visitDiscoveredServer(id);
    }
    if (invite) openModal((dismiss) => <InvitePreview account={viewer.id} expectedGuildId={id} code={invite.code} close={dismiss} />);
  }
  return <div className="discovery-profileAction"><Button fullWidth size="small" variant="success" onClick={activate}>{t(labels[action])}</Button></div>;
}

function MissingProfile({ name, retry }: { name?: string; retry?: () => void }) {
  return <div className={retry ? "discovery-profile" : "discovery-profile discovery-profilePrivate"}>
    <div className="community-art"><div className="community-icon" aria-hidden>{guildAcronym(name ?? (retry ? t("DmIUGK") : "?"))}</div></div>
    <div className="discovery-profileDetails">
      <Heading level={3} variant="heading-lg/medium">{name ?? t(retry ? "DmIUGK" : "wZmueu")}</Heading>
      {retry ? <button type="button" className="discovery-profileError wc-focus-ring" onClick={retry}>
        <CircleErrorIcon size="sm" /><Text tag="span" role="alert" variant="body-sm/normal" color="text-feedback-warning">{t("tmGHjc")}</Text>
      </button> : <Text variant="body-sm/normal" color="text-subtle">{t("8mfCqY")}</Text>}
    </div>
  </div>;
}

export default function ServerProfile({ id, name, close }: { id: string; name?: string; close: () => void }) {
  const [detail, setDetail] = useState<GuildProfile | "error" | "private">();
  const [attempt, setAttempt] = useState(0);
  const generation = useLurkingStore((state) => state.generation);
  const viewer = useCurrentUser();
  const joined = !!useMember(id, viewer?.id)?.joined_at && isJoinedGuild(id);
  function visit() {
    close();
    visitDiscoveredServer(id);
  }
  useEffect(() => {
    let stale = false;
    setDetail(undefined);
    void fetchGuildProfile(id).then((value) => {
      if (!stale) setDetail(value);
    }, (error) => {
      if (!stale) setDetail(error instanceof DiscordAPIError && error.code === 50001 ? "private" : "error");
    });
    return () => { stale = true; };
  }, [id, attempt, generation]);
  if (!detail) return <div className="discovery-profile"><Spinner /></div>;
  if (typeof detail === "string") return <MissingProfile name={name} retry={detail === "error" ? () => setAttempt(attempt + 1) : undefined} />;
  return <div className="discovery-profile">
    <ProfileDetails guild={detail} close={close} visit={joined ? visit : undefined} />
    <ProfileAction profile={detail} close={close} />
  </div>;
}
