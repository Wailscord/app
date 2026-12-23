import { useEffect } from "react";
import { Button, Heading, Text } from "@/components/common";
import type { GameRecord } from "@/discord/games";
import { t } from "@/i18n";
import { ExperimentalGameControllerLinkIcon } from "@/icons";
import { getApplication, loadApplication, useApplications } from "@/stores/applications";
import { applicationIconURL } from "@/utils";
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
  if (!app || !linkable) return null;
  const icon = app.icon ? applicationIconURL(app.id, app.icon, 40) : undefined;
  return <section className="gameProfileSection" aria-label={t("VDAhr+")}>
    <Text variant="body-md/medium" color="text-subtle">{t("VDAhr+")}</Text>
    <div className="gameProfileLinkCard">
      {icon && <img src={icon} alt="" width={40} height={40} />}
      <Heading variant="heading-sm/semibold">{t("hUbQT2", { gameName: app.name })}</Heading>
      <Text variant="body-sm/medium" color="text-muted">{t("JKqu+4")}</Text>
      <Button variant="secondary" fullWidth icon={ExperimentalGameControllerLinkIcon} submitting={busy} onClick={() => void connect()}>{t("jynBQ5")}</Button>
    </div>
  </section>;
}
