import { Text, Tooltip } from "@/components/common";
import { t } from "@/i18n";
import { CircleCheckIcon, LinkExternalSmallIcon, LinkIcon, XNeutralIcon } from "@/icons";
import { contentLink } from "@/markdown/links";
import { ConnectionDetails } from "@/views/connections/ConnectionDetails";
import { containsInvite, hideInstantInvites, hidePersonalInformation, useStreamerMode } from "@/views/settings/streamerMode";
import { publicConnection } from "./publicConnection";
import "./profileConnections.css";

export function ProfileConnections({ accounts }: { accounts: unknown[] | undefined }) {
  const hideInfo = useStreamerMode(hidePersonalInformation);
  const hideInvites = useStreamerMode(hideInstantInvites);
  if (hideInfo || !Array.isArray(accounts) || !accounts.length) return null;

  const rows = [];
  const seen = new Set<string>();
  for (const value of accounts) {
    const account = publicConnection(value);
    if (!account) continue;
    const { type, id, name, provider, href, verified, details } = account;
    const key = `${type}:${id}`;
    if (seen.has(key) || (hideInvites && (containsInvite(name) || containsInvite(id)))) continue;
    seen.add(key);
    const platform = type === "twitter" ? "X" : provider[0];
    const Icon = type === "twitter" ? XNeutralIcon : provider[1] ?? LinkIcon;
    const label = <Text tag="bdi" variant="body-sm/normal" color="none" className="up-connectionName" selectable title={name}>{name}</Text>;
    rows.push(<li key={key} className="up-connection">
      <Tooltip text={platform}><span className="up-connectionMark" role="img" aria-label={t("rtm15P", { name: platform })}>
        <Icon size="sm" color={`var(--platform-${type}, currentColor)`} />
      </span></Tooltip>
      <div className="up-connectionInfo">
        <div className="up-connectionRow">
          {href ? <a {...contentLink(href)} aria-label={`${platform}, ${name}, ${t("q5jLJB")}`}>
            {label}<LinkExternalSmallIcon size="xs" color="currentColor" />
          </a> : label}
          {(verified || details?.twitterVerified) && <Tooltip text={t(details?.twitterVerified ? "Jebrww" : "6H6h1r")}><span className="up-connectionVerified" role="img">
            <CircleCheckIcon size="xs" color={details?.twitterVerified ? "var(--platform-twitter)" : "var(--icon-muted)"} />
          </span></Tooltip>}
        </div>
        {details && <ConnectionDetails details={details} />}
      </div>
    </li>);
  }
  if (!rows.length) return null;
  return <section className="up-profileSection">
    <Text variant="body-xs/medium" color="text-subtle">{t("3fe7U5")}</Text>
    <ul className="up-connectionList">{rows}</ul>
  </section>;
}
