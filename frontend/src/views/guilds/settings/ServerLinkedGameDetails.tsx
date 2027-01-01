import type { ReactNode } from "react";
import { Text } from "@/components/common";
import type { ApplicationRecord, GameRecord } from "@/discord/games";
import { tx } from "@/i18n";
import { ChevronLargeRightIcon, GameControllerIcon, GroupIcon, TextControllerIcon } from "@/icons";
import { proxied } from "@/platform/native";
import type { Organization } from "@/stores/actions/serverLinkedGamePolicy";
import { applicationIconURL } from "@/utils/cdn";
import { intToHex } from "@/utils/colors";
import { discordMediaURL } from "@/utils/externalURL";
import { boardGameAsset } from "@/views/profile/boardMedia";
import "@/views/profile/profile.css";

export function GameIcon({ game, app, size }: { game?: GameRecord | null; app?: ApplicationRecord; size: number }) {
  const src = game && boardGameAsset(game.id, game.media?.icon, size) ||
    (app?.icon && /^[\w-]+$/.test(app.icon) ? applicationIconURL(app.id, app.icon, size * 2) : undefined);
  return src ? <img src={src} width={size} height={size} alt="" /> : <GameControllerIcon size="custom" width={size} height={size} />;
}

export function OrganizationIdentity({ org, app, game, restriction, choice }: {
  org: Organization; app: ApplicationRecord; game?: GameRecord | null; restriction?: string; choice?: boolean;
}) {
  const icon = discordMediaURL(org.icon_url);
  return <>
    {icon ? <img src={proxied(icon)} width={48} height={48} alt={org.name} /> : <GameIcon app={app} size={48} />}
    <span className="linkedGameDetails">
      <Text tag="span" variant="body-md/semibold" color="text-strong">{org.name}</Text>
      <Text tag="span" className="linkedGameMeta" data-choice={choice} variant="body-sm/medium" color="text-subtle">
        {!choice && <span><GameIcon app={app} game={game} size={16} />{game?.name ?? app.name}</span>}
        {org.member_count != null && <span><GroupIcon size="sm" />{org.member_count}{org.max_members != null && `/${org.max_members}`}</span>}
        {org.member_count != null && restriction && <span>•</span>}
        {restriction && <span>{restriction}</span>}
      </Text>
    </span>
  </>;
}

export function LinkedSection({ title, description, open, children }: {
  title: string; description: string; open?: () => void; children: ReactNode;
}) {
  const header = <span className="linkedGameDetails">
    <Text tag="span" variant="body-md/semibold" color="text-strong">{title}</Text>
    <Text tag="span" variant="body-sm/normal" color="text-subtle">{description}</Text>
  </span>;
  return <section className="linkedGameSection">
    {open ? <button type="button" className="linkedGameSectionLink wc-focus-ring" onClick={open}>
      {header}<ChevronLargeRightIcon />
    </button> : header}
    {children}
  </section>;
}

export function LinkedRoles({ roles }: { roles: { id: string; name: string; color?: number }[] }) {
  return <ul className="linkedGameRoles">
    {roles.map((role) => <li key={role.id} className="up-role">
      <span className="up-roleDot" style={{ backgroundColor: intToHex(role.color ?? 0) ?? "var(--primary-300)" }} />
      <Text tag="bdi" variant="body-sm/medium" color="text-strong">{role.name}</Text>
    </li>)}
  </ul>;
}

function channelHook(children: ReactNode) {
  return <Text tag="span" className="linkedGameChannel" variant="body-md/medium"><TextControllerIcon size="sm" /><span>{children}</span></Text>;
}

export function LinkedChannels({ links }: { links: { id: string; channelName: string; chatName?: string | null }[] }) {
  return <ul className="linkedGameChannels">
    {links.map(({ id, channelName, chatName }) => <Text tag="li" key={id} color="text-subtle">
      {chatName == null ? channelHook(channelName) : tx("zw+ian", {
        channelName, chatName, channelHook,
        chatHook: (children) => <Text tag="span" variant="body-md/medium" color="text-strong">{children}</Text>,
      })}
    </Text>)}
  </ul>;
}
