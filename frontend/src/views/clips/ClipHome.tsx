import { Button, Heading, Text } from "@/components/common";
import { t } from "@/i18n";
import { ShareIcon } from "@/icons";
import { formatElapsed } from "@/utils/dates";
import { GameIcon } from "@/views/guilds/settings/ServerLinkedGameDetails";
import { clipSessions, type ClipGroup } from "./browse";
import { ClipTile, type ClipHandlers } from "./ClipTile";
import type { LocalClip } from "./library";

const SESSIONS = 3, SESSION_CLIPS = 6;

function Session({ clips, handlers, open }: ClipGroup & { handlers: ClipHandlers; open(game?: string): void }) {
  const { applicationId, applicationName, createdAt } = clips[0];
  const game = applicationId ? handlers.games.get(applicationId) : undefined;
  const icon = <GameIcon game={game} size={40} />;
  return <section className="clipsSession">
    <header>
      {applicationId ? <button type="button" className="clipsSessionGame wc-focus-ring" aria-label={applicationName} onClick={() => open(applicationId)}>{icon}</button> :
        <span className="clipsSessionGame">{icon}</span>}
      <div>
        {applicationName && <Text tag="h3" variant="body-md/medium" color="text-strong">{applicationId ?
          <button type="button" className="wc-focus-ring" onClick={() => open(applicationId)}>{applicationName}</button> : applicationName}</Text>}
        <Text variant="body-xs/normal" color="text-muted" className="clipsSessionMeta">
          <span>{t("+YIqQM", { count: clips.length })}</span><span>{formatElapsed(createdAt)}</span>
        </Text>
      </div>
      {!handlers.picking && <Button variant="secondary" size="small" icon={ShareIcon} onClick={() => handlers.share(clips)}>{t("l34lLs")}</Button>}
    </header>
    <div className="clipsSessionGrid">{clips.slice(0, SESSION_CLIPS).map((clip) => <ClipTile key={clip.id} clip={clip} handlers={handlers} />)}</div>
    {clips.length > SESSION_CLIPS && <Button className="clipsSessionMore" variant="secondary" size="small" onClick={() => open(applicationId)}>{t("pqk9U0")}</Button>}
  </section>;
}

export function ClipHome({ clips, handlers, open }: { clips: readonly LocalClip[]; handlers: ClipHandlers; open(game?: string): void }) {
  return <div className="clipsHome">
    <Heading level={3} variant="heading-lg/medium">{t("zfTWDE")}</Heading>
    {clipSessions(clips).slice(0, SESSIONS).map((session) => <Session key={session.id} {...session} handlers={handlers} open={open} />)}
    <Button className="clipsSessionMore" onClick={() => open()}>{t("RQtkop")}</Button>
  </div>;
}
