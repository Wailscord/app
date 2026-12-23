import { useState } from "react";
import { Button, Heading, Modal, Text, Tooltip } from "@/components/common";
import type { Guild } from "@/discord/types";
import { showToast } from "@/extensions/registry";
import { t } from "@/i18n";
import { savePrimaryGuild } from "@/stores/actions/account";
import { useGuild } from "@/stores/guild";
import { activePrimaryGuild, serverTagOption } from "@/stores/primaryGuild";
import { useCurrentUser } from "@/stores/user";
import { guildIconURL } from "@/utils/cdn";
import { guildAcronym } from "./ordering";
import { openModal } from "@/views/menus/shared";
import { openSettings } from "@/views/settings/store";
import { TagLabel } from "./ServerTag";
import { TagPreview } from "./settings/ServerTag";
import "./adoptTag.css";

function AdoptTagModal({ guildId, close }: { guildId: string; close(): void }) {
  const guild = useGuild(guildId);
  const me = useCurrentUser();
  const [busy, setBusy] = useState(false);
  const tag = me && serverTagOption(guild, me.id);
  if (!guild || !me || !tag) return null;
  const adopted = activePrimaryGuild(me)?.identity_guild_id === guildId;
  const icon = guildIconURL(guild, 32);
  async function adopt(userId: string) {
    setBusy(true);
    try {
      await savePrimaryGuild(userId, guildId, () => true);
      close();
    } catch {
      showToast(t("4sILBU"), { kind: "error" });
      setBusy(false);
    }
  }
  const button = <Button fullWidth submitting={busy} disabled={adopted || busy} onClick={() => void adopt(me.id)}>{t("jwEaiX")}</Button>;
  return <Modal aria-label={t("OvKPi0")} className="adoptTag" onClose={close}>
    <div className="adoptTag-main">
      <div className="adoptTag-heading">
        <Heading level={1} variant="heading-lg/semibold">{t("OvKPi0")}</Heading>
        <Text variant="body-md/normal">{t("kHxfDw")}</Text>
      </div>
      <div className="adoptTag-server">
        {icon ? <img src={icon} width={32} height={32} alt="" /> : <span className="adoptTag-acronym" aria-hidden>{guildAcronym(guild.name)}</span>}
        <Text tag="span" variant="body-md/semibold" color="text-strong" lineClamp={1}>{guild.name}</Text>
        <span className="adoptTag-tag"><TagLabel tag={tag} size={16} /></span>
      </div>
      <div className="adoptTag-actions">
        {adopted ? <Tooltip text={t("WlENZt")}><span>{button}</span></Tooltip> : button}
        <Button fullWidth variant="secondary" onClick={() => { close(); openSettings("profiles"); }}>{t("s5vZlQ")}</Button>
      </div>
    </div>
    <div className="adoptTag-preview"><TagPreview label={<TagLabel tag={tag} />} /></div>
  </Modal>;
}

export function openAdoptTag(guild: Guild) {
  openModal((close) => <AdoptTagModal guildId={guild.id} close={close} />);
}
