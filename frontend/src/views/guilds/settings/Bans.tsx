import { useLayoutEffect, useRef, useState } from "react";
import { Avatar, Button, ContextMenu, EmptyState, Heading, Modal, openContextMenu, SearchBar, Spinner, Text, type MenuEntry } from "@/components/common";
import { showToast } from "@/extensions/registry";
import { t, tx } from "@/i18n";
import { IdIcon } from "@/icons";
import { upsertUser, useCan, useGuild, useUserStore } from "@/stores";
import { openPrivateChannel } from "@/stores/actions/misc";
import { canReadBans, revokeBan, type GuildBan } from "@/stores/actions/moderation";
import { useAccess } from "@/stores/channelAccess";
import { useLurkingStore } from "@/stores/lurking";
import { getTheme, isDeveloperMode, useUserSetting } from "@/stores/userSettings";
import { assetURL, Permissions, userAvatarURL, userTag } from "@/utils";
import { copyText } from "@/views/menus/shared";
import { openUserProfileModal } from "@/views/profile";
import { hideInstantInvites, redactInvites, useStreamerMode } from "@/views/settings/streamerMode";
import { PageButtons } from "../review/PageButtons";
import { useBanList } from "./useBanList";
import "./moderation.css";

interface Props { guildId: string; onSafety?: () => void; leaveSettings: () => void }

export function Bans({ guildId, onSafety, leaveSettings }: Props) {
  const allowed = useAccess(() => canReadBans(guildId));
  const generation = useLurkingStore((s) => s.connected ? s.generation : null);
  const auth = useUserStore((s) => s.authSession);
  const [initial] = useState(auth);
  if (!allowed || !auth || auth !== initial || generation === null) return <Text role="alert">{t("RW4lJz")}</Text>;
  return <BanList key={`${guildId}:${generation}`} guildId={guildId} onSafety={onSafety} leaveSettings={leaveSettings} />;
}

interface DetailProps {
  guildId: string;
  ban: GuildBan;
  current: (ban: GuildBan) => boolean;
  removed: (ban: GuildBan) => void;
  close: () => void;
}

function BanDetails({ guildId, ban, current, removed, close }: DetailProps) {
  const manage = useCan(Permissions.BAN_MEMBERS, useGuild(guildId));
  const hidden = useStreamerMode(hideInstantInvites);
  const [revoking, setRevoking] = useState(false);
  const [error, setError] = useState("");
  const active = useRef(false);
  useLayoutEffect(() => { active.current = true; return () => { active.current = false; }; }, []);
  async function revoke() {
    setRevoking(true);
    setError("");
    try {
      await revokeBan(guildId, ban.user.id, () => active.current && current(ban));
      if (active.current) { removed(ban); close(); }
    } catch (e) {
      if (active.current) { setError(e instanceof Error ? e.message : t("iLdiqY")); setRevoking(false); }
    }
  }
  return <Modal title={userTag(ban.user)} onClose={close} dismissable={!revoking} footer={manage ? <>
    <Button variant="critical-secondary" submitting={revoking} onClick={() => void revoke()}>{t("UPcIa5")}</Button>
    <Button disabled={revoking} onClick={close}>{t("i4jeWR")}</Button>
  </> : undefined}>
    <div className="guildBanDetails">
      <Text variant="body-md/medium">{t("9Ki66N")}</Text>
      <Text variant="body-xs/medium" color="text-subtle">{ban.reason ? (hidden ? redactInvites(ban.reason) : ban.reason) : t("t+2Zci")}</Text>
      {error && <Text variant="body-sm/normal" color="text-feedback-critical" role="alert">{error}</Text>}
    </div>
  </Modal>;
}

function BanMenu({ guildId, ban, current, close, leaveSettings }: Omit<DetailProps, "removed"> & Pick<Props, "leaveSettings">) {
  const developer = useUserSetting(isDeveloperMode);
  const { user } = ban;
  const allowed = useAccess(() => canReadBans(guildId));
  useLayoutEffect(() => { if (!allowed) close(); }, [allowed, close]);
  const available = () => current(ban) && canReadBans(guildId);
  const items: MenuEntry[] = [];
  if (!user.system && !(user.bot && user.discriminator === "0000")) {
    items.push({ type: "item", id: "user-profile", label: t("LYju5J"), action: () => {
      if (!available()) return;
      upsertUser(user);
      openUserProfileModal(user.id);
    } });
    items.push({ type: "item", id: "message-user", label: t("OAJQlP"), action: () => {
      if (!available()) return;
      void openPrivateChannel(user.id, true, "User Context Menu").then(() => {
        if (available()) leaveSettings();
      }, (error: unknown) => {
        if (available()) showToast(error instanceof Error ? error.message : t("4sILBU"), { kind: "error" });
      });
    } });
  }
  if (developer) items.push({ type: "item", id: "devmode-copy-id", icon: IdIcon, label: t("/AXYnE"), action: () => {
    if (available()) copyText(user.id);
  } });
  return <ContextMenu items={items} onClose={close} aria-label={t("liqwPJ")} />;
}

function BanList({ guildId, onSafety, leaveSettings }: Props) {
  const list = useBanList(guildId);
  const [query, setQuery] = useState("");
  const [detail, select] = useState<GuildBan>();
  const light = useUserSetting(getTheme) === "light";
  if (detail && !list.current(detail)) select(undefined);
  return <div className="guildBans">
    <Heading variant="heading-lg/semibold">{t("7OY0gJ")}</Heading>
    <Text variant="body-sm/normal" className="guildBanDescription">{tx("JcZ36i", { onModerationClick: "safety", $link: (children, key) =>
      onSafety ? <button type="button" className="guildSafetyLink wc-focus-ring" key={key} onClick={onSafety}>{children}</button> : children })}</Text>
    <form className="guildSettingsFilter" onSubmit={(event) => {
      event.preventDefault();
      if (!list.loading) list.filter(query);
    }}>
      <SearchBar className="guildSettingsName" query={query} placeholder={t("MiqUmf")} onChange={(value) => {
        setQuery(value);
        if (!value.trim()) list.filter("");
      }} />
      <Button type="submit" disabled={list.loading} submitting={list.loading}>{t("5h0QOP")}</Button>
    </form>
    {list.error && <div className="guildSettingsRow">
      <Text role="alert" color="text-feedback-critical">{list.error}</Text>
      <Button size="small" variant="secondary" onClick={list.retry}>{t("w3ND8L")}</Button>
    </div>}
    <div ref={list.scroller} className="guildBanRows scroller-base scroller-thin" aria-busy={list.loading}>
      {list.rows.map((ban) => <button key={ban.user.id} type="button" className="guildBanRow wc-focus-ring" onClick={() => select(ban)}
        onContextMenu={(event) => openContextMenu(event, (close) => <BanMenu guildId={guildId} ban={ban} current={list.current} close={close} leaveSettings={leaveSettings} />)}>
        <Avatar size={40} src={userAvatarURL(ban.user, false, 80)} />
        <span className="guildSettingsMember">
          <Text tag="span" variant="body-md/semibold" color="text-strong">{ban.user.global_name ?? ban.user.username}</Text>
          {ban.user.global_name && <Text tag="span" variant="body-sm/medium">{ban.user.username}</Text>}
        </span>
      </button>)}
      {list.loading && !list.rows.length && <Spinner />}
      {!list.rows.length && !list.loading && !list.error && <EmptyState title={t("ZEiY1D")} image={assetURL(light ? "b0363003f5348212.svg" : "626d8d0fc1024e29.svg")}>{t("zfCsAw")}</EmptyState>}
    </div>
    {list.pages > 1 && <footer className="memberPages"><PageButtons visible={9} page={list.position} pages={list.pages} jump={list.jump} /></footer>}
    {detail && list.current(detail) && <BanDetails guildId={guildId} ban={detail} current={list.current} removed={list.removed} close={() => select(undefined)} />}
  </div>;
}
