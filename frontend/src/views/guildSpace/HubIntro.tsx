import { useEffect, useState, type ComponentType } from "react";
import { Button, Text } from "@/components/common";
import { IllustratedModal } from "@/components/common/IllustratedModal";
import { t } from "@/i18n";
import { ExperimentalCheckpointIcon, GridVerticalIcon, RefreshIcon, type IconProps } from "@/icons";
import { DiscoveryContent, dismissDiscoveryContent, useDiscoveryContent } from "@/stores/discovery";
import { beginGuildSpaceEdit } from "@/stores/guildSpace";
import { openGuildSettings } from "@/views/guilds/settings";
import { settingError } from "@/views/settings/prefs";

function Point({ icon: Icon, title, text }: { icon: ComponentType<IconProps>; title: string; text: string }) {
  return <li><span><Icon size="sm" /></span><div>
    <Text variant="body-md/medium" color="text-strong">{title}</Text>
    <Text color="text-subtle">{text}</Text>
  </div></li>;
}

export function HubIntro({ guildId, published }: { guildId: string; published: boolean }) {
  const shown = useDiscoveryContent(DiscoveryContent.GUILD_SPACE_NUX_MODAL);
  const [open, setOpen] = useState(shown);
  useEffect(() => {
    if (!shown) return;
    setOpen(true);
    void dismissDiscoveryContent(DiscoveryContent.GUILD_SPACE_NUX_MODAL).catch(settingError);
  }, [shown]);
  if (!open) return null;
  const close = () => setOpen(false);
  return <IllustratedModal title={t("x9aorn")} subtitle={t("HXmZlY")} graphic={null} onClose={close} footer={<>
    {published && <Button variant="secondary" onClick={() => { close(); openGuildSettings(guildId, "engagement-guild-space"); }}>{t("154/bL")}</Button>}
    <Button onClick={() => { close(); beginGuildSpaceEdit(guildId); }}>{t("/Ld1Ju")}</Button>
  </>}>
    <ul className="hubIntro">
      <Point icon={GridVerticalIcon} title={t("BNSdWl")} text={t("2AoJt6")} />
      <Point icon={RefreshIcon} title={t("OTYC2K")} text={t("aQUPiQ")} />
      <Point icon={ExperimentalCheckpointIcon} title={t(published ? "GMgGSC" : "Hk5K1P")} text={t(published ? "FurWLH" : "vloG7/")} />
    </ul>
  </IllustratedModal>;
}
