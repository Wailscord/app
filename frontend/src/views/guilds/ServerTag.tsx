import { lazy, Suspense, useState } from "react";
import { Popout, Spinner, Text } from "@/components/common";
import type { Member, User } from "@/discord/types";
import { usePart } from "@/extensions/Part";
import { t } from "@/i18n";
import { visibleServerTag, type ServerTag } from "@/stores/primaryGuild";
import { guildTagBadgeURL } from "@/utils/cdn";
import "./serverTag.css";

const ServerProfile = lazy(() => import("./ServerProfile"));

export function TagLabel({ tag, size = 14 }: { tag: ServerTag; size?: 14 | 16 }) {
  const [failed, setFailed] = useState<string>();
  const badge = tag.badge && guildTagBadgeURL(tag.id, tag.badge);
  return <Text tag="span" className="guildTag-label" variant={size === 16 ? "body-sm/semibold" : "body-xs/semibold"}
    color="currentColor" aria-label={t("fw2p/x", { tag: tag.tag })}>
    {badge && badge !== failed && <img width={size} height={size} alt="" src={badge} onError={() => setFailed(badge)} />}
    <span aria-hidden>{tag.tag}</span>
  </Text>;
}

export function UserServerTag({ user, member, message }: { user: User; member?: Member; message?: boolean }) {
  const shown = usePart("user.serverTag");
  const tag = visibleServerTag(user, member);
  if (!tag || !shown) return null;
  return <>
    {message && <span className="guildTag-copy" aria-hidden>{`\u00a0${t("4cGHIl", { tag: tag.tag })},\u00a0`}</span>}
    <Popout position="right" align="top" renderPopout={({ closePopout }) => <Suspense fallback={<Spinner />}>
      <ServerProfile id={tag.id} close={closePopout} />
    </Suspense>}>
      <button type="button" className="guildTag-trigger" aria-label={t("fw2p/x", { tag: tag.tag })}><TagLabel tag={tag} /></button>
    </Popout>
  </>;
}
