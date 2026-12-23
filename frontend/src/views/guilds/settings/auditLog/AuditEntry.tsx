import type { MouseEvent } from "react";
import { Avatar, Clickable, cx, Popout, Text } from "@/components/common";
import { ChevronSmallDownIcon } from "@/icons";
import { getMember } from "@/stores/member";
import { getTheme, useUserSetting } from "@/stores/userSettings";
import { assetURL, calendarFormat, displayAvatarURL } from "@/utils";
import { hasProviderMark, ProviderMark } from "@/views/connections/ProviderMark";
import { UserPopout } from "@/views/profile";
import { AuditIcon } from "./AuditIcon";
import { AuditTitle } from "./AuditTitle";
import { ChangeDetails } from "./ChangeDetails";
import { hasDetails, isAutoModAction } from "./records";
import type { AuditContext, ResolvedLog } from "./resolve";

const automodAvatar = "32336875baac6ac1.png";

function Actor({ log, guildId }: { log: ResolvedLog; guildId: string }) {
  const light = useUserSetting(getTheme) === "light";
  const { user, options: { integration_type: provider } } = log;
  if (user && log.userId) {
    const src = isAutoModAction(log.action) ? assetURL(automodAvatar) : displayAvatarURL(user, getMember(guildId, user.id), guildId, false, 80);
    return <Popout position="right" align="top" renderPopout={({ closePopout }) => <UserPopout userId={user.id} guildId={guildId} onClose={closePopout} />}>
      <button type="button" className="auditAvatar wc-focus-ring" tabIndex={-1} onClick={(event) => event.stopPropagation()}><Avatar src={src} size={40} aria-hidden /></button>
    </Popout>;
  }
  return provider && hasProviderMark(provider) ? <span className="auditAvatar"><ProviderMark provider={provider} light={light} size={40} /></span> : null;
}

interface Props {
  log: ResolvedLog;
  context: AuditContext;
  expanded: boolean;
  toggle: (id: string, header: HTMLElement) => void;
  leave(): void;
}

export function AuditEntry({ log, context, expanded, toggle, leave }: Props) {
  const expandable = hasDetails(log);
  const from = calendarFormat(log.start), to = calendarFormat(log.end);
  const open = (event: MouseEvent<HTMLDivElement>) => {
    event.stopPropagation();
    toggle(log.id, event.currentTarget);
  };
  return <div className="auditLog">
    <Clickable className={cx("auditHeader wc-focus-ring", expandable && "auditClickable", expanded && "auditExpanded")} aria-expanded={expanded}
      onClick={expandable ? open : undefined}>
      <AuditIcon action={log.action} />
      <Actor log={log} guildId={context.guildId} />
      <div className="auditSummary">
        <AuditTitle log={log} guildId={context.guildId} leave={leave} />
        <Text variant="body-sm/normal" color="text-muted">{from === to ? from : `${from}\u2014${to}`}</Text>
      </div>
      {expandable && <ChevronSmallDownIcon size="sm" color="currentColor" className="auditChevron" aria-hidden />}
    </Clickable>
    {expanded && <div onClick={(event) => event.stopPropagation()}><ChangeDetails log={log} context={context} /></div>}
  </div>;
}
