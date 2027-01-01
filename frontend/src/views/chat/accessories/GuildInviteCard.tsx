import { useCallback, useId, useState } from "react";
import { Button, TextButton, cx } from "@/components/common";
import { t } from "@/i18n";
import type { GuildProfile, InviteRole } from "@/stores/actions/guilds";
import { ProfileDetails } from "@/views/guilds/ProfileDetails";
import { InviteRoles } from "./InviteRoles";
import "./guildInviteCard.css";

const COLLAPSED_HEIGHT = 292;
const EXPANDED_ACTIONS_HEIGHT = 84;

export function GuildInviteCard({ profile, roles, label, activate, visit }: {
  profile: GuildProfile; roles?: InviteRole[] | null; label: string; activate: () => void; visit?: () => void;
}) {
  const detailsId = useId();
  const [height, setHeight] = useState(0);
  const [expanded, setExpanded] = useState(false);
  const measure = useCallback((content: HTMLDivElement | null) => {
    if (!content) return;
    const observer = new ResizeObserver(([entry]) => setHeight(entry.contentRect.height));
    observer.observe(content);
    return () => observer.disconnect();
  }, []);
  const collapsible = height > COLLAPSED_HEIGHT;
  const collapsed = collapsible && !expanded;
  const cardHeight = !collapsible ? undefined : collapsed ? COLLAPSED_HEIGHT : height + EXPANDED_ACTIONS_HEIGHT;
  return <div className={cx("guildInviteCard", collapsed && "collapsed")} style={{ height: cardHeight }}
    onClick={(event) => event.stopPropagation()}>
    <div className="guildInviteViewport">
      <div id={detailsId} ref={measure}>
        <ProfileDetails guild={profile} collapsed={collapsed} visit={collapsible ? visit : undefined}>
          <InviteRoles roles={roles} />
        </ProfileDetails>
      </div>
    </div>
    {collapsed && <button type="button" className="guildInviteToggle" aria-controls={detailsId} aria-expanded={false} aria-label={t("dcl9MQ")}
      onClick={() => setExpanded(true)} />}
    {collapsible && expanded && <TextButton className="guildInviteHide" variant="secondary" textVariant="body-xs/medium"
      aria-controls={detailsId} aria-expanded onClick={() => setExpanded(false)}>{t("xdCLeM")}</TextButton>}
    <div className="guildInviteFooter">
      <Button fullWidth size="small" variant="success" onClick={activate}>{label}</Button>
    </div>
  </div>;
}
