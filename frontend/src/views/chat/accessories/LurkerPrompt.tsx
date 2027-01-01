import { useEffect, useState } from "react";
import { Button, Heading, Text } from "@/components/common";
import { t } from "@/i18n";
import { joinPreviewedGuild } from "@/stores/actions/lurking";
import { isLurkingGuild, useGuildStore } from "@/stores/guild";
import { assetURL } from "@/utils/cdn";
import "./lurkerPrompt.css";

export function LurkerPrompt({ guildId, onClose }: { guildId: string; onClose: () => void }) {
  const [joining, setJoining] = useState(false);
  const previewing = useGuildStore(() => isLurkingGuild(guildId));
  useEffect(() => { if (joining && !previewing) onClose(); }, [joining, previewing, onClose]);
  async function join() {
    setJoining(true);
    try { await joinPreviewedGuild(guildId); onClose(); }
    catch { setJoining(false); }
  }
  return <div className="lurkerPrompt" role="dialog" aria-label={t("GXvlU9")} onClick={(event) => event.stopPropagation()}>
    <img alt="" src={assetURL("dc0be2895b8884fd.svg")} />
    <div>
      <Heading variant="heading-sm/semibold">{t("GXvlU9")}</Heading>
      <Text variant="body-sm/normal" color="text-default">{t("d7b1p6")}</Text>
      <footer><Button submitting={joining} onClick={() => void join()}>{t("9VLmlZ")}</Button>
        <button type="button" className="lurkerPrompt-cancel wc-focus-ring" onClick={onClose}>{t("2m+Sqk")}</button></footer>
    </div>
  </div>;
}
