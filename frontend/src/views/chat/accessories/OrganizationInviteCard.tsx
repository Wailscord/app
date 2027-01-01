import { useEffect } from "react";
import { Button, Text } from "@/components/common";
import { t } from "@/i18n";
import { GroupIcon } from "@/icons";
import { proxied } from "@/platform/native";
import { navigateToGuild } from "@/router";
import {
  checkCharacters, loadOrganizationInvite, useOrganizationInvites, useOrganizationInvitesEnabled, type OrganizationInvite,
} from "@/stores/actions/organizationInvites";
import { applicationGrantId } from "@/stores/applicationAuthorization";
import { useAccess } from "@/stores/channelAccess";
import { isJoinedGuild } from "@/stores/guild";
import { getCurrentUserId } from "@/stores/user";
import { discordMediaURL } from "@/utils/externalURL";
import { openModal } from "@/views/menus/shared";
import { PendingCard } from "./AppDirectoryEmbeds";
import { InviteArtwork, JoinOrganization, JoinProblemNotice, LinkGameAccount } from "./OrganizationJoin";
import "./organizationInvite.css";

async function startJoin(code: string) {
  const result = await checkCharacters(code);
  if (!result) return;
  openModal((close) => result === "ready" ? <JoinOrganization code={code} close={close} /> : <JoinProblemNotice code={code} problem={result} close={close} />);
}

function requestJoin({ code, application }: OrganizationInvite) {
  const proceed = () => void startJoin(code);
  if (applicationGrantId(application.id)) proceed();
  else openModal((close) => <LinkGameAccount code={code} close={close} onLinked={proceed} />);
}

function inviteAction({ accepted, inviter_id, game_organization: org }: OrganizationInvite, inServer: boolean) {
  const inviter = inviter_id === getCurrentUserId();
  if (accepted) return inServer && !inviter ? { kind: "server", label: "H1wMHV" } as const : { label: "cEnaWx" } as const;
  if (org.member_count != null && org.max_members != null && org.member_count >= org.max_members) return { label: "rMimTG" } as const;
  return inviter ? { label: "OkMPbI" } as const : { kind: "join", label: "Cz/ZUM" } as const;
}

function InviteCard({ invite, current }: { invite: OrganizationInvite; current: () => boolean }) {
  const { application, game_organization: org, guild } = invite;
  const inServer = useAccess(() => isJoinedGuild(guild.id));
  const checking = useOrganizationInvites((state) => state.checking.has(invite.code));
  const displayNoun = invite.application_config.display_noun;
  const action = inviteAction(invite, inServer);
  const gameIcon = discordMediaURL(application.icon_url);
  function act() {
    if (!current()) return;
    if (action.kind === "server") navigateToGuild(guild.id);
    else if (action.kind === "join") requestJoin(invite);
  }
  return <div className="organizationInvite" role="group" aria-label={org.name}>
    <Text variant="body-sm/semibold" color="text-strong" lineClamp={1}>{t("jKi+kc", { displayNoun })}</Text>
    <div className="organizationInviteIdentity">
      <InviteArtwork url={org.icon_url} size={64} kind="guild" />
      <div>
        <Text tag="h3" variant="body-md/semibold" color="text-strong" lineClamp={1}>{org.name}</Text>
        <div className="organizationInviteDetails">
          <span>{gameIcon && <img src={proxied(gameIcon)} width={16} height={16} alt="" />}
            <Text variant="body-xs/normal" color="text-strong" lineClamp={1}>{application.name}</Text></span>
          {org.member_count != null && org.max_members != null && <span><GroupIcon size="xs" color="var(--icon-muted)" />
            <Text variant="body-xs/normal" color="text-strong">{t("VuENGl", { count: org.member_count, max: org.max_members })}</Text></span>}
        </div>
      </div>
    </div>
    {!!org.description && <>
      <div className="organizationInviteDivider" />
      <Text variant="body-sm/normal" color="text-default" lineClamp={3}>{org.description}</Text>
    </>}
    <Button variant="overlay-primary" fullWidth disabled={!action.kind} submitting={checking} onClick={act}>{t(action.label, { displayNoun })}</Button>
  </div>;
}

export function OrganizationInviteEmbed({ code, current }: { code: string; current: () => boolean }) {
  const enabled = useOrganizationInvitesEnabled();
  const invite = useOrganizationInvites((state) => state.invites.get(code));
  useEffect(() => {
    if (enabled) void loadOrganizationInvite(code, current);
  }, [enabled, code, current]);
  if (!enabled) return null;
  if (!invite) return <PendingCard organization invalid={invite === null} />;
  return <InviteCard invite={invite} current={current} />;
}
