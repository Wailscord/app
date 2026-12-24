import { useEffect, useMemo, useState } from "react";
import { Button, Modal, Select, Text } from "@/components/common";
import type { Guild } from "@/discord/types";
import { t, tx } from "@/i18n";
import { ClydeIcon } from "@/icons";
import { getGuild, getGuildFolders, getGuildPositions, setting, useCurrentUser, useGuild, useGuilds, useUserSetting } from "@/stores";
import { useDataRestrictions } from "@/stores/dataRestrictions";
import { orderedFolders } from "@/stores/actions/guildFolderOrder";
import {
    dmDefaultRestricted, FriendSource, friendSources, messagePermissions, restrictedServers, setFriendSource,
    setMessageDefault, setServerPermission, spamFilter, useHideFriendRequestNotes, type DMSetting,
} from "@/stores/actions/privacy";
import { editUserSettings } from "@/stores/actions/settingsDraft";
import { guildIconURL } from "@/utils";
import { guildAcronym } from "@/views/guilds/ordering";
import { MessageAgeNotice, MessageCategoryNotice } from "./AgeNotice";
import { helpLink } from "./DataUsage";
import { saveSetting, settingError } from "./prefs";
import { useSettingsModal } from "./store";
import { Category, FieldSet, RadioSetting, ToggleSetting } from "./ui";
import "./privacy.css";
import { useFamilyCenter, familyIsManaged } from "@/stores/familyCenter";
import { FamilyManagedNotice } from "../familyCenter/FamilyManagedNotice";
import { AgeVerification } from "../familyCenter/AgeVerification";

export function SpamFilter() {
  useCurrentUser();
  useDataRestrictions((s) => s.teenDefaults);
  return <RadioSetting title={t("puwSkY")} subtitle={t("+sXN3T")} value={useUserSetting(spamFilter)}
    onChange={(v) => saveSetting(["textAndImages", "dmSpamFilterV2"], v)} options={[
      { value: "FRIENDS_AND_NON_FRIENDS", label: t("+w5yKk") },
      { value: "NON_FRIENDS", label: t("yAPg6r") },
      { value: "DISABLED", label: t("FEXKsv") },
    ]} />;
}

export function FriendRequests() {
  const managed = useFamilyCenter(familyIsManaged);
  const flags = useUserSetting(friendSources);
  const hidden = useHideFriendRequestNotes();
  function toggle(key: FriendSource, title: string, subtitle?: string) {
    const mask = FriendSource[key];
    return <ToggleSetting title={title} subtitle={subtitle} value={(flags & mask) === mask} disabled={managed}
      onChange={(value) => setFriendSource(key, value, editUserSettings).catch(settingError)} />;
  }
  return <Category title={t("5gxWrt")} subtitle={t("QVbF3l")} id="friend-requests">
    {managed && <FamilyManagedNotice />}
    <FieldSet title={t("wTdS6S")}>
      {toggle("everyone", t("7x9dyE"))}
      {toggle("friends", t("NfeuZ3"))}
      {toggle("servers", t("qsMfsH"), t("6DqAp0"))}
    </FieldSet>
    <ToggleSetting title={t("jK+wdr")} subtitle={t("RYh/pW")} value={!hidden}
      onChange={(value) => saveSetting(["privacy", "hideFriendRequestNotes"], !value)} />
  </Category>;
}

function ServerLabel({ guild }: { guild?: Guild }) {
  const icon = guild && guildIconURL(guild, 32);
  return <span className="privacyServerLabel">
    <span className="privacyServerIcon" aria-hidden>
      {!guild ? <ClydeIcon size="sm" color="white" /> : icon ? <img src={icon} width={24} height={24} alt="" /> : guildAcronym(guild.name).slice(0, 3)}
    </span>
    <span>{guild?.name ?? t("32u1Dx")}</span>
  </span>;
}

export function DirectMessages() {
  const guilds = useGuilds();
  const order = useUserSetting(() => setting("guildFolders"));
  const [selected, setSelected] = useState("0");
  const options = useMemo(() => {
    const folders = orderedFolders(guilds.map((g) => g.id), getGuildFolders(), getGuildPositions());
    const rows = [{ value: "0", label: <ServerLabel /> }];
    for (const { guildIds } of folders) {
      for (const id of guildIds) rows.push({ value: id, label: <ServerLabel guild={getGuild(id)} /> });
    }
    return rows;
  }, [guilds, order]);
  useEffect(() => useSettingsModal.subscribe(({ query }, prev) => {
    if (!prev.query.trim() && query.trim()) setSelected((id) => id === "0" && options[1] ? options[1].value : id);
    if (prev.query.trim() && !query.trim()) setSelected("0");
  }), [options]);
  const id = getGuild(selected) ? selected : "0";
  const managed = useFamilyCenter(familyIsManaged);
  const privacy = useUserSetting(() => setting("privacy"));
  const count = useMemo(() => {
    if (id !== "0" || managed) return 0;
    const restricted = new Set(restrictedServers("messages"));
    const defaultRestricted = dmDefaultRestricted();
    let total = 0;
    for (const guild of guilds) if (restricted.has(guild.id) !== defaultRestricted) total++;
    return total;
  }, [guilds, privacy, id, managed]);
  return <>
    {id === "0" && <MessageCategoryNotice />}
    <Select fullWidth aria-label={t("Y5GYcX")} options={options} value={id} onChange={setSelected} />
    {count > 0 && <Text variant="body-sm/normal" color="text-subtle" className="privacyExceptions">
      {tx("uyBKps", { count, countHook: (children, key) => <Text tag="span" key={key} variant="body-sm/normal" color="text-default">{children}</Text> })}
    </Text>}
    <MessageControls key={id === "0" && managed ? "managed" : id} guildId={id === "0" ? null : id} />
    {id === "0" && <MessageAgeNotice />}
  </>;
}

interface DefaultChange { key: DMSetting; allow: boolean }

function ApplyDefault({ change, close }: { change: DefaultChange; close: () => void }) {
  const messages = change.key === "messages";
  function apply(existing: boolean) {
    setMessageDefault(change.key, change.allow, existing, editUserSettings).catch(settingError);
    close();
  }
  return <Modal title={t(messages ? "uUr+GR" : "yAfu1p")} size="small" onClose={close} footer={<>
    <Button variant="secondary" onClick={() => apply(true)}>{t("p89ACt")}</Button>
    <Button onClick={() => apply(false)}>{t("gm1Vej")}</Button>
  </>}>
    <Text variant="body-md/normal">{t(messages ? "hjGJBp" : "Ry2z74")}</Text>
  </Modal>;
}

function MessageControls({ guildId }: { guildId: string | null }) {
  const [change, setChange] = useState<DefaultChange>();
  const [verify, setVerify] = useState(false);
  const guild = useGuild(guildId);
  useCurrentUser();
  useDataRestrictions();
  useUserSetting(() => setting("privacy"));
  const { messages, requests, locked, forced, confirmAge } = messagePermissions(guildId);
  const flags = friendSources();
  const friends = (flags & FriendSource.servers) !== 0 && (flags & FriendSource.everyone) !== FriendSource.everyone;
  const hub = guild?.features.includes("HUB");
  const note = guildId == null ? (friends ? "XXGmuB" : "wbYDfT") : hub ? "V0ka0Q" : friends ? "F9WY3f" : "G7c3Xo";
  function edit(key: DMSetting, allow: boolean) {
    if (key === "requests" && !allow && confirmAge) return setVerify(true);
    if (guildId) setServerPermission(guildId, key, allow, editUserSettings).catch(settingError);
    else setChange({ key, allow });
  }
  return <>
    <ToggleSetting title={t(friends ? "PMsfcH" : "RAQUSN")} subtitle={t(note)} value={messages}
      disabled={locked} onChange={(allow) => edit("messages", allow)} />
    <ToggleSetting title={t("3o2ojh")} subtitle={tx(hub ? "WpnWLc" : "wkm9a3", { $link: helpLink, helpdeskArticle: "7924992471191" })}
      value={requests} disabled={!messages || locked || forced} onChange={(allow) => edit("requests", allow)} />
    {verify && !locked && <AgeVerification onClose={() => setVerify(false)} />}
    {change && !locked && <ApplyDefault change={change} close={() => setChange(undefined)} />}
  </>;
}

export function ServerPermissions({ guildId }: { guildId: string }) {
  const activity = useUserSetting(() => !restrictedServers("activity").includes(guildId));
  const joining = useUserSetting(() => !restrictedServers("joining").includes(guildId));
  return <>
    <MessageControls guildId={guildId} />
    <ToggleSetting title={t("WhdCGP")} subtitle={t("UQ9RHJ")} value={activity}
      onChange={(allow) => setServerPermission(guildId, "activity", allow, editUserSettings).catch(settingError)} />
    <ToggleSetting title={t("T+nevN")} subtitle={tx("jXKQCu", { $link: helpLink, helpdeskArticle: "7931156448919" })} value={joining}
      onChange={(allow) => setServerPermission(guildId, "joining", allow, editUserSettings).catch(settingError)} />
  </>;
}
