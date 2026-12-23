import { useLayoutEffect, useRef, useState } from "react";
import { Button, ContextMenu, Heading, MenuItem, Modal, Spinner, Text, TextBadge, Tooltip, type MenuPosition } from "@/components/common";
import { t } from "@/i18n";
import { MoreHorizontalIcon } from "@/icons";
import { proxied } from "@/platform/native";
import { canUnlink } from "@/stores/actions/guildIntegrations";
import { DiscordAPIError } from "@/stores/actions/messages";
import { useLinkedGameEnabled } from "@/stores/actions/linkedGameAccess";
import { canManageLinkedGame, canUnlinkOrganization, loadLinkedGame, supportedGameId, unlinkOrganization } from "@/stores/actions/serverLinkedGame";
import { gameLobby, organizationKey, organizationRole, sameOrganization, type LinkedGame } from "@/stores/actions/serverLinkedGamePolicy";
import { useChannelTree } from "@/stores/channel";
import { channelBarrier, useAccess } from "@/stores/channelAccess";
import { useSortedRoles } from "@/stores/guild";
import { useLurkingStore } from "@/stores/lurking";
import { can } from "@/stores/permission";
import { useUserStore } from "@/stores/user";
import { Permissions } from "@/utils/permissions";
import type { ServerEditorProps } from "./ServerEditor";
import { LinkedChannels, LinkedRoles, LinkedSection, OrganizationIdentity } from "./ServerLinkedGameDetails";
import { GameChoice, OrganizationNotice } from "./ServerLinkedGameWizard";
import "./serverLinkedGame.css";

const benefits = [
  ["I3pNto", "a8657a9c456c0aefdec707d59e7313ad51068b73d6f0fef93709143f102f26ec"],
  ["mhny0J", "4d9566d8a1024c5d82716f48abf416a06846af5693bdffb3d73c4c00afcf83f0"],
  ["2aSwl1", "269d3b470672819a9d2a378e0e915fa616c4481680b7f0d7969fbded4fee21ae"],
] as const;

function Benefits() {
  return <>
    <hr />
    <section>
      <Heading level={3} variant="heading-sm/semibold">{t("Tt5YbA")}</Heading>
      <ul className="linkedGameCards">
        {benefits.map(([label, hash]) => <li key={label}>
          <img alt="" width={177} height={118} src={proxied(`https://cdn.discordapp.com/assets/content/${hash}.svg`)} />
          <Text variant="body-sm/normal" color="text-subtle">{t(label, { displayNoun: "GUILD" })}</Text>
        </li>)}
      </ul>
    </section>
    <Text variant="body-sm/normal" color="text-muted">{t("xUI+dP")}</Text>
  </>;
}

interface PanelProps extends ServerEditorProps { setSaving(value: boolean): void }

function UnlinkMenu({ guild, data, busy, setSaving }: PanelProps & { data: LinkedGame }) {
  const [menu, setMenu] = useState<MenuPosition>();
  const [dialog, setDialog] = useState<"confirm" | { error?: string }>();
  const mounted = useRef(false);
  useLayoutEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; setSaving(false); };
  }, [setSaving]);
  const close = () => setDialog(undefined);
  const values = { displayNoun: data.application_config.display_noun };
  const title = t("4VXCFe", values);
  async function unlink() {
    if (busy) return;
    setSaving(true);
    try {
      await unlinkOrganization(guild.id, data.game_organization, () => mounted.current);
      if (mounted.current) close();
    } catch (error) {
      if (mounted.current) setDialog({ error: error instanceof DiscordAPIError && (error.code ?? 0) > 0 ? error.message : undefined });
    } finally {
      if (mounted.current) setSaving(false);
    }
  }
  return <>
    <Tooltip text={t("UKOtz+")}><Button variant="icon-only" icon={MoreHorizontalIcon} aria-label={t("UKOtz+")}
      aria-haspopup="menu" aria-expanded={!!menu} disabled={busy} onClick={(event) => {
        const { right, top } = event.currentTarget.getBoundingClientRect();
        setMenu({ x: right, y: top });
      }} /></Tooltip>
    {menu && <ContextMenu aria-label={t("ogxXGq")} position={menu} onClose={() => setMenu(undefined)}>
      <MenuItem id="unlink" color="danger" label={t("2PrGj3", values)} action={() => setDialog("confirm")} />
    </ContextMenu>}
    {dialog === "confirm" && <Modal title={title} subtitle={t("V6/xW+", values)} size="small" onClose={close} dismissable={!busy} footer={<>
      <Button variant="secondary" disabled={busy} onClick={close}>{t("4gTnU0")}</Button>
      <Button variant="danger" submitting={busy} onClick={() => void unlink()}>{title}</Button>
    </>} />}
    {typeof dialog === "object" && <OrganizationNotice subtitle={dialog.error} close={close} />}
  </>;
}

function Management(props: PanelProps & { data: LinkedGame }) {
  const { guild, data, navigate, busy } = props;
  const org = data.game_organization;
  const roles = useSortedRoles(guild.id).filter((role) => organizationRole(role, org));
  const tree = useChannelTree(guild.id);
  const unlinkable = useAccess(() => canUnlinkOrganization(guild.id, org));
  const editRoles = useAccess(() => can(Permissions.MANAGE_ROLES, guild));
  const editLinks = useAccess(() => tree.some(({ channels }) => channels.some(canUnlink)));
  const links = [];
  for (const { channels } of tree) for (const channel of channels) {
    const lobby = gameLobby(channel);
    if (lobby?.application_id === org.application_id && lobby.game_organization_id === org.game_organization_id && !channelBarrier(channel, guild.id)) {
      links.push({ id: channel.id, channelName: channel.name ?? channel.id, chatName: lobby.lobby_name });
    }
  }
  return <div className="linkedGameManagement">
    <div className="linkedGameIdentity">
      <OrganizationIdentity org={org} game={data.game} app={data.application} />
      {unlinkable && <UnlinkMenu {...props} />}
    </div>
    {roles.length > 0 && <><hr /><LinkedSection title={t("WAlYvN")} description={t("YS7wFr")}
      open={editRoles && !busy ? () => navigate("roles") : undefined}><LinkedRoles roles={roles} /></LinkedSection></>}
    {links.length > 0 && <><hr /><LinkedSection title={t("/HzaEf")} description={t("6w1vpt")}
      open={editLinks && !busy ? () => navigate("integrations-links") : undefined}><LinkedChannels links={links} /></LinkedSection></>}
  </div>;
}

function LinkedPanel(props: ServerEditorProps) {
  const { guild, onState } = props;
  const [unlinking, setUnlinking] = useState(false);
  const [linking, setLinking] = useState(false);
  const [data, setData] = useState<LinkedGame | null>();
  const [success, setSuccess] = useState(false);
  const gameId = useUserStore(supportedGameId);
  const key = linking ? undefined : organizationKey(guild.linked_game_organization);
  const displayNoun = data?.application_config.display_noun ?? "GUILD";
  useLayoutEffect(() => { onState({ dirty: false, busy: linking || unlinking }); }, [onState, linking, unlinking]);
  useLayoutEffect(() => () => onState({ dirty: false, busy: false }), [onState]);
  useLayoutEffect(() => {
    if (key && data && sameOrganization(key, data.game_organization)) return;
    setSuccess(false);
    setData(undefined);
    if (!key) return;
    let mounted = true;
    void loadLinkedGame(guild.id, key, () => mounted).then((value) => {
      if (mounted) setData(value);
    }, () => { if (mounted) setData(null); });
    return () => { mounted = false; };
  }, [guild.id, key?.application_id, key?.game_organization_id]);
  return <div className="serverLinkedGame">
    <div className="linkedGameHeader"><Heading level={2} variant="heading-lg/semibold">{t("SwOlOR")}</Heading><TextBadge>{t("oW0eUd")}</TextBadge></div>
    <Text color="text-subtle">{t("gR14cL", { displayNoun })}</Text>
    {key && data === undefined ? <div className="linkedGameLoader"><Spinner /></div> :
      data ? <Management {...props} busy={props.busy || unlinking} setSaving={setUnlinking} data={data} /> :
      <div className="linkedGameUnlinked">
        <section>
          <Heading level={3} variant="heading-sm/semibold">{t("FzPkj2")}</Heading>
          {gameId && <GameChoice guild={guild} busy={props.busy || linking} setSaving={setLinking}
            gameId={gameId} onLinked={(value) => { setData(value); setSuccess(true); }} />}
        </section>
        {guild.linked_game_organization == null && <Benefits />}
      </div>}
    {success && data && <OrganizationNotice title={t("LicF4i", { gameOrganizationName: data.game_organization.name })}
      subtitle={t("kD0uzP", { displayNoun, gameName: data.game?.name ?? data.application.name })} close={() => setSuccess(false)} />}
  </div>;
}

export default function ServerLinkedGame(props: ServerEditorProps) {
  const { guild } = props;
  const generation = useLurkingStore((state) => state.generation);
  const enabled = useLinkedGameEnabled(guild.id);
  const allowed = useAccess(() => canManageLinkedGame(guild.id));
  const connected = useLurkingStore((state) => state.connected);
  return enabled && allowed && connected ? <LinkedPanel key={`${generation}:${guild.id}`} {...props} /> : null;
}
