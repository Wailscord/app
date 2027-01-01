import { useId, useMemo, useRef, useState, type RefObject } from "react";
import { Button, ContextMenu, MenuRadioItem, Popout, SearchBar, Switch, Text, TextButton } from "@/components/common";
import { InlineNotice } from "@/components/common/InlineNotice";
import type { Guild } from "@/discord/types";
import { getLocale, t, tx, type MessageKey } from "@/i18n";
import { ChevronSmallDownIcon, ChevronSmallUpIcon, ShieldLockIcon } from "@/icons";
import { activityDefault, orderedGuildIds, setAllServerActivity, type ActivityDefault } from "@/stores/actions/activityPrivacy";
import { restrictedServers, setServerPermission } from "@/stores/actions/privacy";
import { editUserSettings } from "@/stores/actions/settingsDraft";
import { useDataRestrictions } from "@/stores/dataRestrictions";
import { useExperimentBucket } from "@/stores/experiments";
import { useGuilds } from "@/stores/guild";
import { refreshed } from "@/stores/copyRefresh";
import { setting, useUserSetting } from "@/stores/userSettings";
import { openActivitySync } from "./ActivitySync";
import { arrangeServers, serverOrders, type ServerOrder } from "./activityServers";
import { ProtoToggle } from "./controls";
import { useSettingsNavigation } from "./navigation";
import { settingError, useProto } from "./prefs";
import { RegisteredGamesLink } from "./RegisteredGamesLink";
import { ServerIcon } from "./ServerIcon";
import { Category, NavigatorSetting, Panel, RadioSetting, RelatedSettings, StackedIcons } from "./ui";
import "./activityPrivacy.css";

const folded = 10;
const orderNames: Record<ServerOrder, MessageKey> = { server: "STMPJ2", joined: "CbaapP", on: "ZI51JZ", off: "+kxafn" };

function ServerRow({ guild, sharing, row }: { guild: Guild; sharing: boolean; row?: RefObject<HTMLLIElement | null> }) {
  const id = useId();
  return <li ref={row} tabIndex={row && -1} className="activityServer">
    <ServerIcon id={guild.id} size={48} />
    <div className="activityServerName">
      <Text id={id} variant="body-md/medium" color="text-strong" lineClamp={1}><bdi>{guild.name}</bdi></Text>
      <Text variant="body-sm/normal" color="text-subtle">{t("cI3aQA", { count: guild.member_count ?? 0 })}</Text>
    </div>
    <Switch aria-labelledby={id} checked={sharing} onChange={(allow) => setServerPermission(guild.id, "activity", allow, editUserSettings).catch(settingError)} />
  </li>;
}

function OverflowRow({ guilds, expanded, toggle }: { guilds: Guild[]; expanded: boolean; toggle(): void }) {
  const label = expanded ? t("BRjBVV") : t("MEMaup", { count: guilds.length });
  const names = guilds.slice(0, 3).map((guild) => guild.name);
  if (guilds.length > 3) names.push(t("bAzBIf", { numServers: guilds.length - 3 }));
  return <li className="activityServer">
    {!expanded && <StackedIcons front={{ squircle: true, node: <ServerIcon id={guilds[0].id} size={48} /> }} back={guilds[1] && { squircle: true, node: <ServerIcon id={guilds[1].id} size={48} /> }} />}
    <div className="activityServerName">
      <Text variant="body-md/semibold" color="text-strong">{label}</Text>
      {!expanded && <Text variant="body-sm/normal" color="text-muted" lineClamp={1}>{new Intl.ListFormat(getLocale()).format(names)}</Text>}
    </div>
    <Button variant="secondary" icon={expanded ? ChevronSmallUpIcon : ChevronSmallDownIcon} aria-label={label} aria-expanded={expanded} onClick={toggle} />
  </li>;
}

function ServerList({ guilds, query, restricted, id }: { guilds: Guild[]; query: string; restricted: ReadonlySet<string>; id: string }) {
  const [expanded, setExpanded] = useState(false);
  const revealed = useRef<HTMLLIElement>(null);
  const foldable = !query && guilds.length > folded;
  const visible = foldable && !expanded ? guilds.slice(0, folded) : guilds;
  function toggle() {
    setExpanded(!expanded);
    if (!expanded) requestAnimationFrame(() => { revealed.current?.focus(); revealed.current?.scrollIntoView({ block: "nearest" }); });
  }
  return <ul id={id} className="activityServers" aria-label={t("7hB4kg")}>
    {!guilds.length && <li className="activityServersEmpty"><Text variant="body-lg/medium" color="text-muted">{t(refreshed("Xe+fJM", "lY16sT"))}</Text></li>}
    {visible.map((guild, index) => <ServerRow key={guild.id} guild={guild} sharing={!restricted.has(guild.id)} row={foldable && expanded && index === folded ? revealed : undefined} />)}
    {foldable && <OverflowRow guilds={guilds.slice(folded)} expanded={expanded} toggle={toggle} />}
  </ul>;
}

function ServerActivity() {
  const guilds = useGuilds();
  const raw = useUserSetting(() => setting("privacy", "activityRestrictedGuildIds"));
  const folders = useUserSetting(() => setting("guildFolders"));
  const restricted = useMemo(() => new Set(restrictedServers("activity")), [raw]);
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<{ order: ServerOrder; restricted: ReadonlySet<string> }>({ order: "server", restricted });
  const [sharing] = useProto(["status", "showCurrentGame"], false);
  const id = useId();
  const rows = useMemo(() => arrangeServers(guilds, orderedGuildIds(), sort.order, sort.restricted), [guilds, folders, sort]);
  const shown = query ? rows.filter((guild) => guild.name.toLowerCase().includes(query.toLowerCase())) : rows;
  return <div className="activityServerControls">
    {!sharing && <InlineNotice type="warning" role="status">{t("xxI0/W")}</InlineNotice>}
    <div className="activityServerSearch"><SearchBar query={query} onChange={setQuery} onClear={() => setQuery("")} placeholder={t("H+nRYw")} aria-label={t("5h0QOP")} />
    {shown.length > 0 && <div className="activityServerActions">
      <Popout align="left" renderPopout={({ closePopout }) => <ContextMenu inline aria-label={t("LxVjvJ")} onClose={closePopout}>
        {serverOrders.map((order) => <MenuRadioItem key={order} id={order} label={t(orderNames[order])} checked={sort.order === order}
          action={() => setSort({ order, restricted })} />)}
      </ContextMenu>}>
        <button type="button" className="activityServerSort wc-focus-ring" aria-haspopup="menu" aria-label={`${t("LxVjvJ")}: ${t(orderNames[sort.order])}`}>
          <Text tag="span" variant="body-sm/medium" color="text-subtle">{t(orderNames[sort.order])}</Text><ChevronSmallDownIcon size="xs" color="var(--text-subtle)" />
        </button>
      </Popout>
      <TextButton textVariant="body-sm/medium" onClick={() => setAllServerActivity(restricted.size > 0, editUserSettings).catch(settingError)}>{t(restricted.size ? "7lxcLO" : "zh6UEs")}</TextButton>
    </div>}</div>
    <div role="region" aria-live="polite" className="hiddenVisually">{t("EvzDff", { count: shown.length })}</div>
    <ServerList guilds={shown} query={query} restricted={restricted} id={id} />
  </div>;
}

function DefaultActivity() {
  useDataRestrictions((state) => state.teenDefaults);
  const value = useUserSetting(activityDefault);
  function change(next: ActivityDefault) {
    const previous = activityDefault();
    editUserSettings({ privacy: { defaultGuildsActivityRestrictedV2: next } }).catch(settingError);
    openActivitySync(previous, next);
  }
  return <RadioSetting title={t("/LHVbt")} subtitle={t("L5IdzV")} value={value} onChange={change} options={[
    { value: "ACTIVITY_STATUS_OFF", label: t("m3oL7Q") },
    { value: "ACTIVITY_STATUS_ON_FOR_LARGE_GUILDS", label: t("5+lnTA") },
    { value: "ACTIVITY_STATUS_ON", label: t("egr+VZ") },
  ]} />;
}

export function ActivityPrivacyPage() {
  const { navigate } = useSettingsNavigation();
  const customStatus = useExperimentBucket("2026-11-notify-friends-on-custom-status-update") === 1;
  return <Panel>
    <Category title={t("WmsPis")} id="activity-sharing">
      <ProtoToggle path={["status", "showCurrentGame"]} title={t(refreshed("WhdCGP", "UnjCH+"))} subtitle={t("UQ9RHJ")} fallback={false} />
      <ProtoToggle path={["privacy", "recentGamesEnabled"]} title="Share your recent game activity" />
      <ProtoToggle path={["notifications", "notifyFriendsOnComeOnline"]} title={t("A0FVCV")} subtitle={t("vHX6RG")} />
      {customStatus && <ProtoToggle path={["notifications", "notifyFriendsOnCustomStatusUpdate"]} title={t("AOUyrx")} subtitle={t("bZ094C")} />}
      <ProtoToggle path={["notifications", "notifyServerMembersOnGoLive"]} title={t("9l5u6A")} subtitle={t("QcmgBF")} />
      <RegisteredGamesLink related />
    </Category>
    <Category title={t("bwqjL9")} id="activity-where">
      <DefaultActivity />
      <ServerActivity />
      <RelatedSettings>
        <NavigatorSetting icon={ShieldLockIcon} title={t(refreshed("OAuOHD", "y1q1RR"))} subtitle={t("J0SFL2")} onClick={() => navigate("data-privacy")} />
      </RelatedSettings>
    </Category>
    <Category title={t("89YBr5")} subtitle={t("uGDpgH")} id="game-joining">
      <ProtoToggle path={["privacy", "allowActivityPartyPrivacyFriends"]} title={t("khuuzv")} subtitle={t("8EWsJ8")} />
      <ProtoToggle path={["privacy", "allowActivityPartyPrivacyVoiceChannel"]} title={t("Uz5Ipi")} subtitle={t("CZI2Gb")} />
      <Text variant="body-sm/normal" color="text-muted">{tx("Mf0720", {
        privacySettingsHook: (children, key) => <Text key={key} tag="span" variant="body-sm/semibold" color="text-muted">{children}</Text>,
      })}</Text>
    </Category>
  </Panel>;
}
