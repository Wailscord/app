import { useEffect } from "react";
import { Avatar, Button, Heading, Text } from "@/components/common";
import type { GameRecord } from "@/discord/games";
import { t } from "@/i18n";
import { ExperimentalGameControllerLinkIcon, GameControllerIcon } from "@/icons";
import { getApplication, loadApplication, useApplications } from "@/stores/applications";
import { useCurrentUser } from "@/stores/user";
import { applicationIconURL, userAvatarURL } from "@/utils";
import { SectionTitle } from "./ProfileShelf";
import { useAccountLink } from "./useAccountLink";

const official = 2;
export function officialApplicationId(game: GameRecord) {
  return game.linked_applications?.find((link) => link.type === official)?.id;
}

export function LinkAccount({ game }: { game: GameRecord }) {
  const id = officialApplicationId(game);
  return id ? <LinkCard key={id} applicationId={id} /> : null;
}

function LinkCard({ applicationId }: { applicationId: string }) {
  const app = useApplications(() => getApplication(applicationId));
  useEffect(() => { void loadApplication(applicationId).catch(() => undefined); }, [applicationId]);
  const { linkable, busy, connect } = useAccountLink(applicationId);
  const user = useCurrentUser();
  if (!app || !user || !linkable) return null;
  const icon = app.icon ? applicationIconURL(app.id, app.icon, 48) : undefined;
  return <section className="gameProfileSection" aria-label={t("VDAhr+")}>
    <SectionTitle>{t("VDAhr+")}</SectionTitle>
    <div className="gameProfileLinkCard">
      <div className="gameProfileLinkIcons">
        {icon ? <img src={icon} alt={app.name} width={48} height={48} /> : <GameControllerIcon size="lg" />}
        <span aria-hidden><i /><i /><i /></span>
        <Avatar src={userAvatarURL(user, false, 48)} size={48} aria-label={user.username} />
      </div>
      <div className="gameProfileLinkText">
        <Heading variant="heading-sm/semibold" color="text-default">{t("hUbQT2", { gameName: app.name })}</Heading>
        <Text variant="body-sm/medium" color="text-muted">{t("JKqu+4")}</Text>
      </div>
      <Button variant="secondary" fullWidth icon={ExperimentalGameControllerLinkIcon} submitting={busy} onClick={() => void connect()}>{t("jynBQ5")}</Button>
    </div>
  </section>;
}
