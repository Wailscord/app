import { useEffect, useState, type ReactNode } from "react";
import { Button, ConfirmModal, ContextMenu, Text, TextButton, Tooltip, openContextMenu, type MenuEntry } from "@/components/common";
import type { ApplicationRecord } from "@/discord/games";
import { RelationshipType, type User } from "@/discord/types";
import { showToast } from "@/extensions/registry";
import { t, tx } from "@/i18n";
import { ChatIcon, UserCheckIcon, UserClockIcon, UserPlatformIcon, UserPlusIcon } from "@/icons";
import { openPrivateChannel } from "@/stores/actions";
import { unignoreUser } from "@/stores/actions/people";
import { acceptFriendRequest, addFriend, removeGameFriend, removeRelationship, respondToGameRequest } from "@/stores/actions/relationships";
import { getApplication, loadApplication, useApplications } from "@/stores/applications";
import { isGameFriend, useGameFriendship, useIsIgnored, useRelationship } from "@/stores/relationship";
import { useCurrentUser } from "@/stores/user";
import { displayName } from "@/utils";
import { applicationIconURL } from "@/utils/cdn";
import { openModal } from "@/views/menus/shared";
import { BodySection, type ProfileSurface } from "./BodySection";
import { confirmRemoveFriend } from "./UserContextMenu";

const LOCATION = "User Profile";

function run(action: Promise<unknown>) {
  void action.catch((error: unknown) => {
    if (!(error instanceof DOMException && error.name === "AbortError")) showToast(error instanceof Error ? error.message : String(error), { kind: "error" });
  });
}

function useGameApps(ids: readonly string[]) {
  useApplications((s) => s.revision);
  const key = ids.join(",");
  useEffect(() => { for (const id of key ? key.split(",") : []) void loadApplication(id).catch(() => undefined); }, [key]);
  return ids.flatMap((id) => getApplication(id) ?? []);
}

function GameName({ app }: { app: ApplicationRecord }) {
  return <span className="up-gameName">{app.icon && <img alt="" width={16} height={16} src={applicationIconURL(app.id, app.icon, 16)} />}{app.name}</span>;
}

function gameEntry(id: string, label: string, apps: readonly ApplicationRecord[], action: (app: ApplicationRecord) => void, color?: "danger"): MenuEntry[] {
  if (!apps.length) return [];
  if (apps.length === 1) return [{ type: "item", id, label, color, subtext: <GameName app={apps[0]} />, action: () => action(apps[0]) }];
  return [{ type: "item", id, label, color, children: apps.map((app) => ({ type: "item", id: app.id, label: <GameName app={app} />, action: () => action(app) })) }];
}

export function useGameFriendEntries(user: User): MenuEntry[] {
  const { friends, incoming } = useGameFriendship(user.id);
  const type = useRelationship(user.id)?.type, self = useCurrentUser()?.id === user.id;
  const added = useGameApps(friends), pending = useGameApps(incoming.map((request) => request.application_id));
  if (self || user.bot || type === RelationshipType.FRIEND) return [];
  const name = displayName(user);
  return [
    ...gameEntry("add-game-friend", t("X76oLM"), pending, (app) => {
      const request = incoming.find((row) => row.application_id === app.id);
      if (request) run(respondToGameRequest(request, true));
    }),
    ...gameEntry("remove-game-friend", t("RLcE6x"), added, (app) => openModal((close) =>
      <ConfirmModal title={t("GOFk9+", { name })} variant="danger" onConfirm={() => removeGameFriend(user.id, app.id)} onClose={close}>
        {tx("dsU5bl", { name, gameName: app.name })}
      </ConfirmModal>), "danger"),
  ];
}

function gameLabel(apps: readonly ApplicationRecord[]) {
  const names = apps.map(({ name }) => name), last = names.pop();
  if (last == null) return t("ujfP6f");
  if (names.length === 0) return last;
  return names.length === 1 ? t("G/lpQU", { item1: names[0], item2: last }) : t("PIMweg", { items: names.join(", "), last });
}

const states = {
  [RelationshipType.FRIEND]: { label: "G7jMpU", icon: UserCheckIcon },
  [RelationshipType.OUTGOING_REQUEST]: { label: "s/+byI", icon: UserClockIcon },
  [RelationshipType.INCOMING_REQUEST]: { label: "6QQCQ+", icon: UserClockIcon },
} as const;

function useFriendState(user: User) {
  const type = useRelationship(user.id)?.type ?? RelationshipType.NONE;
  const { friends, incoming, outgoing } = useGameFriendship(user.id);
  const [hovered, setHovered] = useState(false);
  const apps = useGameApps(hovered ? friends : []);
  if (type === RelationshipType.FRIEND || type === RelationshipType.OUTGOING_REQUEST || type === RelationshipType.INCOMING_REQUEST) {
    const { label, icon } = states[type];
    return { label: t(label), tooltip: t(label), icon };
  }
  const onMouseEnter = () => setHovered(true);
  if (friends.length) return { label: gameLabel(apps), icon: UserPlatformIcon, onMouseEnter, tooltip: <>
    <Text variant="body-xs/semibold">{t("Uv/eTx")}</Text>
    {apps.map((app) => <Text key={app.id} variant="body-xs/normal" color="text-muted"><GameName app={app} /></Text>)}
  </> };
  if (!incoming.length && !outgoing) return;
  const label = t(incoming.length ? "0eWeav" : "MCgl9c");
  return { label, tooltip: label, icon: UserClockIcon };
}

export function FriendButton({ user, className, size = "xs" }: { user: User; className: string; size?: "xs" | "sm" }) {
  const state = useFriendState(user);
  const games = useGameFriendEntries(user);
  const type = useRelationship(user.id)?.type ?? RelationshipType.NONE;
  const [pending, setPending] = useState(false);
  async function add() {
    setPending(true);
    try { await addFriend(user.id, LOCATION); } finally { setPending(false); }
  }
  if (!state) return <Tooltip text={t("w5uwoI")}><button type="button" className={className} disabled={pending} aria-label={t("w5uwoI")} onClick={() => run(add())}>
    <UserPlusIcon size={size} color="currentColor" />
  </button></Tooltip>;
  const items: MenuEntry[] = [
    ...type === RelationshipType.FRIEND ? [{ type: "item" as const, id: "remove-friend", label: t("cvSt1J"), color: "danger" as const, action: () => confirmRemoveFriend(user) }] :
      type === RelationshipType.OUTGOING_REQUEST ? [] : [{ type: "item" as const, id: "add-friend", label: t(type === RelationshipType.INCOMING_REQUEST ? "wPI56w" : isGameFriend(user.id) ? "LAcY7m" : "w5uwoI"), action: () => run(add()) }],
    ...games,
  ];
  const Icon = state.icon;
  return <Tooltip text={state.tooltip}><button type="button" className={className} aria-label={state.label} aria-haspopup="menu" disabled={!items.length} onMouseEnter={state.onMouseEnter}
    onClick={(event) => openContextMenu(event, (close) => <ContextMenu items={items} onClose={close} aria-label={t("Jszi3G")} />)}>
    <Icon size={size} color="currentColor" />
  </button></Tooltip>;
}

export function MessageButton({ user, iconOnly, variant = "brand", onClose }: { user: User; iconOnly?: boolean; variant?: "brand" | "secondary"; onClose(): void }) {
  const open = () => { onClose(); run(openPrivateChannel(user.id, true, "User Profile")); };
  if (!iconOnly) return <Button autoFocus size="small" variant={variant} icon={ChatIcon} onClick={open}>{t("zROXEV")}</Button>;
  return <Tooltip text={t("zROXEV")}><button type="button" className="up-actionIcon wc-focus-ring" aria-label={t("zROXEV")} onClick={open}><ChatIcon size="sm" color="currentColor" /></button></Tooltip>;
}

export function FriendActions({ user, onClose }: { user: User; onClose(): void }) {
  const type = useRelationship(user.id)?.type ?? RelationshipType.NONE;
  const { friends, incoming, outgoing } = useGameFriendship(user.id);
  if (type === RelationshipType.INCOMING_REQUEST) return <MessageButton user={user} onClose={onClose} />;
  if (type !== RelationshipType.NONE || friends.length > 0 || incoming.length > 0 || outgoing) return <>
    <MessageButton user={user} onClose={onClose} />
    <FriendButton user={user} className="up-actionIcon wc-focus-ring" size="sm" />
  </>;
  return <>
    <Button autoFocus size="small" icon={UserPlusIcon} onClick={() => run(addFriend(user.id, LOCATION))}>{t("w5uwoI")}</Button>
    <MessageButton user={user} iconOnly onClose={onClose} />
  </>;
}

function RequestCard({ children, modal, respond }: { children: ReactNode; modal?: boolean; respond(accept: boolean): Promise<unknown> }) {
  const [busy, setBusy] = useState(false);
  function answer(accept: boolean) {
    setBusy(true);
    run(respond(accept).finally(() => setBusy(false)));
  }
  return <div className="up-overlay up-card up-friendRequest" role="group">
    <Text variant="body-sm/normal">{children}</Text>
    <div>
      <Button size="small" variant={modal ? "secondary" : "brand"} disabled={busy} onClick={() => answer(true)}>{t("Zcibdf")}</Button>
      <Button size="small" variant="secondary" disabled={busy} onClick={() => answer(false)}>{t("xuio0C")}</Button>
    </div>
  </div>;
}

export function IncomingRequests({ user, modal }: { user: User; modal?: boolean }) {
  const relationship = useRelationship(user.id);
  const { incoming } = useGameFriendship(user.id);
  const friend = relationship?.type === RelationshipType.INCOMING_REQUEST ? relationship : undefined;
  const origin = friend?.origin_application_id;
  const apps = useGameApps([...origin ? [origin] : [], ...incoming.map((request) => request.application_id)]);
  const username = displayName(user, null, relationship);
  const from = (key: "V15uUI" | "syHjLL", app: ApplicationRecord) => tx(key, { username, applicationName: app.name,
    applicationIcon: () => app.icon ? <img key="icon" alt="" width={16} height={16} src={applicationIconURL(app.id, app.icon, 16)} /> : null });
  const game = apps.find((app) => app.id === origin);
  return <>
    {friend && <RequestCard modal={modal} respond={(accept) => accept ? acceptFriendRequest(friend, LOCATION) : removeRelationship(user.id, LOCATION)}>
      {game ? from("V15uUI", game) : tx("uIomXw", { username })}</RequestCard>}
    {incoming.map((request) => {
      const app = apps.find((entry) => entry.id === request.application_id);
      return app && <RequestCard key={app.id} modal={modal} respond={(accept) => respondToGameRequest(request, accept)}>{from("syHjLL", app)}</RequestCard>;
    })}
  </>;
}

export function RelationshipNotice({ userId }: { userId: string }) {
  const type = useRelationship(userId)?.type, ignored = useIsIgnored(userId);
  const blocked = type === RelationshipType.BLOCKED;
  if (!blocked && (!ignored || type === RelationshipType.INCOMING_REQUEST)) return null;
  return <div className="up-overlay up-relationNotice" role="status">
    {blocked && <Text variant="body-sm/semibold">{t("oC/fU6")}</Text>}
    {ignored && <><Text variant="body-sm/semibold">{t("HXz5An")}</Text><Text tag="span" variant="body-sm/semibold" aria-hidden className="up-relationDot" />
      <TextButton textVariant="body-sm/semibold" onClick={() => run(unignoreUser(userId, "UserProfileRemediatedNotice"))}>{tx("PrtAqy", { unignoreHook: (text) => text })}</TextButton></>}
  </div>;
}

const linked = (apps: readonly ApplicationRecord[]): ReactNode => apps.map((app, index) => <span key={app.id}>{index > 0 && ", "}<GameName app={app} /></span>);

export function GameFriendSection({ userId, surface }: { userId: string; surface: ProfileSurface }) {
  const apps = useGameApps(useGameFriendship(userId).friends);
  const last = apps.at(-1);
  if (!last) return null;
  const first = () => linked(apps.slice(0, 1)), final = () => linked([last]);
  return <BodySection title={t("Uv/eTx")} surface={surface}>
    <Text variant="body-sm/normal">{apps.length === 1 ? tx("wQ6urw", { applicationName: first }) :
      apps.length === 2 ? tx("C98CSN", { applicationName: first, applicationName2: final }) :
        tx("UxpwAh", { applications: () => linked(apps.slice(0, -1)), applicationNameLast: final })}</Text>
  </BodySection>;
}
