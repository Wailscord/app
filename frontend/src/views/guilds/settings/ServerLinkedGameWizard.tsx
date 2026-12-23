import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Button, Modal, Select, Spinner, Text, TextInput, type SelectOption } from "@/components/common";
import type { ApplicationRecord, GameRecord } from "@/discord/games";
import type { Channel } from "@/discord/types";
import { t } from "@/i18n";
import { ExperimentalGameControllerLinkIcon, TextIcon } from "@/icons";
import { linkableChannel, loadOrganizationChoices, type OrganizationChoices } from "@/stores/actions/serverLinkedGame";
import {
  channelChoices, initialLinks, linkRestriction, newChannel, validLinks,
  type ChannelLink, type ChannelLinks, type LinkableOrganization, type LinkedGame,
} from "@/stores/actions/serverLinkedGamePolicy";
import { useGameRecord } from "@/stores/actions/statusGames";
import { applicationGrantId, loadApplicationAuthorization, useApplicationAuthorization } from "@/stores/applicationAuthorization";
import { connectionApplication, getApplication, useApplications } from "@/stores/applications";
import { useGameApplicationCommands } from "@/stores/gameApplications";
import { useChannelTree, useGuildChannels } from "@/stores/channel";
import { snowflake } from "@/utils/snowflake";
import type { ServerEditorProps } from "./ServerEditor";
import { GameIcon, LinkedChannels, LinkedRoles, LinkedSection, OrganizationIdentity } from "./ServerLinkedGameDetails";

export function OrganizationNotice({ title = t("qt/+EX"), subtitle = t("ZUEGFn"), close }: {
  title?: string; subtitle?: string; close(): void;
}) {
  return <Modal title={title} subtitle={subtitle} onClose={close} size="small"
    footer={<Button onClick={close}>{t("NX+WJN")}</Button>} />;
}

interface SelectionProps {
  org: LinkableOrganization;
  links: ChannelLinks;
  channels: Channel[];
  displayNoun: string;
}

function ChooseChannels({ org, links, channels, count, displayNoun, change }: SelectionProps & {
  count: number; change(lobbyId: string, value: ChannelLink): void;
}) {
  return <div className="linkedGameSteps">
    {org.channels.map(({ lobby_id: id, name }) => {
      const link = links.get(id);
      const { existing, canCreate } = channelChoices(id, links, channels, count);
      const options: SelectOption<string>[] = [{ value: "new", disabled: !canCreate,
        label: <span className="linkedGameNew">{t("1GilEt")}{!canCreate && <Text tag="span" variant="body-sm/normal">{t("I53Adw")}</Text>}</span> }];
      if (existing.length) options.push({ value: "group", disabled: true, label: t("9m3V15") });
      for (const channel of existing) options.push({ value: channel.id,
        label: <span className="linkedGameChannel"><TextIcon size="sm" />{channel.name ?? channel.id}</span> });
      return <div className="linkedGameField" key={id}>
        <Text variant="body-md/medium" color="text-strong">{name}</Text>
        <Select aria-label={name} fullWidth options={options} placeholder={t("QhvmZM")}
          value={link?.type === 2 ? "new" : link?.existing_channel_id}
          onChange={(value) => change(id, value === "new" ? newChannel(name) : { type: 1, existing_channel_id: value })} />
        {link?.type === 2 && <TextInput autoFocus maxLength={100} fullWidth value={link.new_channel_name} prefix={<TextIcon size="sm" />}
          aria-label={t("phi7L5", { chatName: name })} placeholder={t("mWRWZh")} onChange={(value) => change(id, newChannel(value))} />}
      </div>;
    })}
    <Text variant="body-sm/normal" color="text-muted">{t("NouFcC", { displayNoun })}</Text>
  </div>;
}

function Review({ org, links, channels, displayNoun, game, app }: SelectionProps & { game: GameRecord; app: ApplicationRecord }) {
  const values = { gameName: game.name, displayNoun };
  const rows = [];
  for (const { lobby_id: id, name } of org.channels) {
    const link = links.get(id);
    if (!link) continue;
    const channelName = link.type === 2 ? link.new_channel_name : channels.find((row) => row.id === link.existing_channel_id)?.name;
    if (channelName) rows.push({ id, chatName: name, channelName });
  }
  return <div className="linkedGameSteps">
    <div className="linkedGameIdentity"><OrganizationIdentity org={org} game={game} app={app} /></div>
    {org.roles.length > 0 && <LinkedSection title={t("a5Zg5w")} description={t("rIarAg", values)}><LinkedRoles roles={org.roles} /></LinkedSection>}
    {rows.length > 0 && <LinkedSection title={t("DoLpwh")} description={t("0asS+9", values)}><LinkedChannels links={rows} /></LinkedSection>}
  </div>;
}

interface GameProps extends Pick<ServerEditorProps, "guild" | "busy"> {
  setSaving(saving: boolean): void;
  onLinked(data: LinkedGame): void;
}

function Wizard({ guild, game, app, busy, setSaving, onLinked, close }: GameProps & {
  game: GameRecord; app: ApplicationRecord; close(): void;
}) {
  const [choices, setChoices] = useState<OrganizationChoices>();
  const current = useRef(false);
  const [failed, setFailed] = useState(false);
  const [org, setOrg] = useState<LinkableOrganization>();
  const [links, setLinks] = useState<ChannelLinks>(() => new Map());
  const [step, setStep] = useState<"organization" | "channels" | "review">("organization");
  const count = useGuildChannels(guild.id).length;
  const channels = useChannelTree(guild.id).flatMap((group) => group.channels.filter(linkableChannel));
  useLayoutEffect(() => {
    current.current = true;
    let mounted = true;
    void loadOrganizationChoices(guild.id, app.id, () => mounted).then((value) => {
      if (mounted) setChoices(value);
    }, () => { if (mounted) setFailed(true); });
    return () => { mounted = false; current.current = false; setSaving(false); };
  }, [guild.id, app.id, setSaving]);
  const displayNoun = choices?.displayNoun ?? "GUILD";
  const values = { gameName: game.name, displayNoun };
  if (failed) return <OrganizationNotice close={close} />;
  if (choices && !choices.organizations.length) return <OrganizationNotice close={close} title={t("Jua0d6", values)} subtitle={t("uJQ/fg", values)} />;
  const first = step === "organization", last = step === "review";
  const hasChannels = !org || org.channels.length > 0;
  const number = first ? 1 : last && hasChannels ? 3 : 2;
  const total = hasChannels ? 3 : 2;
  const title = first ? t("GdDUCS", values) : last ? t("5Y95WX") : t("z/blIz", values);
  const subtitle = first ? t("mI9ID5", values) : last ? undefined : t("KHLp70");
  const ready = !!org && (first || validLinks(org, links, channels, count));
  async function next() {
    if (!org || !choices || !ready || busy) return;
    if (!last) { setStep(first && hasChannels ? "channels" : "review"); return; }
    setSaving(true);
    try {
      const data = await choices.link(org.game_organization_id, links);
      if (current.current) onLinked({ ...data, game: data.game ?? game });
    } catch { if (current.current) setFailed(true); }
    finally { if (current.current) setSaving(false); }
  }
  return <Modal title={title} subtitle={subtitle} dismissable={!busy} onClose={close} size="small" footer={<>
    {first ? <Button variant="secondary" onClick={close}>{t("4gTnU0")}</Button> :
      <Button variant="secondary" disabled={busy} onClick={() => setStep(last && hasChannels ? "channels" : "organization")}>{t("13/7kX")}</Button>}
    <Button disabled={!ready} submitting={busy} onClick={() => void next()}>{last ? t("PzMRNg", values) : t("PDTjLN")}</Button>
  </>}>
    <div className="linkedGameStepLabel">
      <Text variant="body-xs/medium" color="text-subtle">{t("fHz6eR", { number, total })}</Text>
      <progress value={number} max={total + 1} aria-label={t("fHz6eR", { number, total })} />
    </div>
    {first && <div className="linkedGameChoices">{!choices ? <Spinner /> : choices.organizations.map((item) => {
      const restriction = linkRestriction(item);
      const selected = org === item;
      return <button key={item.game_organization_id} type="button" className="linkedGameIdentity wc-focus-ring" aria-pressed={selected}
        disabled={!!restriction} onClick={() => {
          if (!selected) setLinks(initialLinks(item, channels));
          setOrg(item);
        }}><OrganizationIdentity choice org={item} app={app} restriction={restriction && t(restriction, values)} /></button>;
    })}</div>}
    {org && step === "channels" && <ChooseChannels org={org} channels={channels} displayNoun={displayNoun} count={count} links={links}
      change={(id, value) => setLinks((current) => new Map(current).set(id, value))} />}
    {org && last && <Review org={org} game={game} app={app} channels={channels} links={links} displayNoun={displayNoun} />}
  </Modal>;
}

function LinkUnavailable({ gameName, close }: { gameName: string; close(): void }) {
  return <OrganizationNotice title={t("R0RpRX")} subtitle={t("yoPvEj", { gameName })} close={close} />;
}

function LinkAccount({ applicationId, game, close, onStarted }: { applicationId: string; game: GameRecord; close(): void; onStarted(): void }) {
  const { canStartAuthorization, authorizationResolved, startAuthorization } = useGameApplicationCommands(applicationId);
  const request = useRef<AbortController | null>(null);
  const [status, setStatus] = useState<"idle" | "busy" | "error">("idle");
  useLayoutEffect(() => () => request.current?.abort(), []);
  if (authorizationResolved && !canStartAuthorization) return <LinkUnavailable gameName={game.name} close={close} />;
  if (status === "error") return <OrganizationNotice title={t("R0RpRX")} close={close} />;
  async function link() {
    if (request.current) return;
    const { signal } = request.current = new AbortController();
    setStatus("busy");
    try {
      await startAuthorization({ signal });
      if (!signal.aborted) onStarted();
    } catch (error) {
      if (!signal.aborted) setStatus(error instanceof DOMException && error.name === "AbortError" ? "idle" : "error");
    } finally { request.current = null; }
  }
  return <Modal title={t("a1DdcF", { displayNoun: "GUILD", gameName: game.name })} subtitle={t("fWZFoB", { displayNoun: "GUILD" })} size="small" onClose={close}
    footer={<Button icon={ExperimentalGameControllerLinkIcon} submitting={status === "busy" || !authorizationResolved} onClick={() => void link()}>{t("qD9GKX")}</Button>} />;
}

function GameRow({ game, ...props }: GameProps & { game: GameRecord }) {
  const id = game.linked_applications?.find((row) => row.type === 2)?.id;
  const applicationId = snowflake(id) ? id : null;
  const app = useApplications(() => applicationId ? getApplication(applicationId) : undefined);
  const authorization = useApplicationAuthorization(applicationId);
  const [finished, setFinished] = useState(false);
  const grant = applicationGrantId(applicationId);
  const [dialog, setDialog] = useState<"error" | "unavailable" | "account" | { grant: string }>();
  const linking = useRef(false);
  const close = () => setDialog(undefined);
  useEffect(() => {
    if (!applicationId) return;
    let active = true;
    void loadApplicationAuthorization(applicationId).then(() => { if (active) setFinished(true); });
    return () => { active = false; };
  }, [applicationId]);
  useLayoutEffect(() => {
    if (linking.current && grant) {
      linking.current = false;
      setDialog({ grant });
    } else if (typeof dialog === "object" && grant !== dialog.grant) setDialog(undefined);
  }, [dialog, grant]);
  const official = app && connectionApplication(app);
  const loading = !!applicationId && !authorization.fetched && !finished;
  function select() {
    if (!applicationId || !official && app) setDialog("unavailable");
    else if (!authorization.fetched || !app) setDialog("error");
    else if (grant) setDialog({ grant });
    else setDialog(official?.connection_entrypoint_url ? "account" : "unavailable");
  }
  return <div className="linkedGameSelection">
    <GameIcon game={game} size={40} />
    <Text color="text-strong" variant="body-md/semibold">{game.name}</Text>
    <Button submitting={loading} onClick={select} disabled={props.busy || props.guild.linked_game_organization != null}>{t("81y3Y1")}</Button>
    {typeof dialog === "object" && app && grant === dialog.grant && <Wizard {...props} game={game} app={app} close={close} />}
    {dialog === "account" && applicationId && <LinkAccount applicationId={applicationId} game={game} close={close}
      onStarted={() => { linking.current = true; close(); }} />}
    {dialog === "unavailable" && <LinkUnavailable gameName={game.name} close={close} />}
    {dialog === "error" && <OrganizationNotice title={t("R0RpRX")} close={close} />}
  </div>;
}

export function GameChoice({ gameId, ...props }: GameProps & { gameId: string }) {
  const game = useGameRecord(gameId);
  return game ? <GameRow key={game.linked_applications?.find((row) => row.type === 2)?.id} {...props} game={game} /> : null;
}
