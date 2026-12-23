import { useState } from "react";
import { Anchor, Text } from "@/components/common";
import type { Channel } from "@/discord/types";
import { t, tx, type TagHandler } from "@/i18n";
import { ClydeIcon, ExperimentalConfettiIcon, XSmallIcon } from "@/icons";
import { getGuild, useCan } from "@/stores";
import { readJSON, writeJSON } from "@/stores/core";
import { assetURL, Permissions } from "@/utils";
import { openGuildSettings } from "@/views/guilds/settings";
import { useSoundPreview } from "@/views/audio/soundPreview";
import { loadCatalog } from "@/views/audio/soundLibrary";
import "./forumGuide.css";

const DISMISSED = "report-to-mod-education-dismissed";
const EXPANDED = "report-to-mod-education-expanded";
const link: TagHandler = (children, key, href) => <Anchor key={key} href={href}>{children}</Anchor>;

function Education({ guildId }: { guildId: string }) {
  const manager = useCan(Permissions.MANAGE_GUILD, getGuild(guildId));
  return <div className="modQueue-body">
    <div>
      <Text variant="body-md/medium">{t("fP8DVx")}</Text>
      <Text variant="body-lg/semibold">{t("i7CH/I")}</Text>
      <ol>
        <li>{t("+Izoz7")}</li>
        <li>{t("iu/RkU")}<ul>{(["QogKbP", "V4orHT", "VrrQXe", "pSuM5e", "/RLXlI"] as const).map((key) => <li key={key}>{t(key)}</li>)}</ul></li>
        <li>{t("j4AmYy")}</li>
        <li>{tx("/g+PvX", { termsOfService: "https://discord.com/terms", communityGuidelines: "https://discord.com/guidelines",
          helpArticle: "https://support.discord.com/hc/articles/360044103651", $link: link })}</li>
      </ol>
      <Text variant="body-lg/semibold">{t("qJWXsz")}</Text>
      <ul>
        <li>{tx("FUBV1P", { survey: "https://discord.sjc1.qualtrics.com/jfe/form/SV_3WvT7SqlWpCJ4HQ", $link: link })}</li>
        <li>{tx("W4MIAG", { feedback: "https://forms.gle/RbDhW46PMmR39XUP7", $link: link })}</li>
      </ul>
      <Text>{t("J3HKmx")}</Text>
      {manager && <Text>{tx("9x2vbP", { optOutHook: (children, key) => <button key={key} type="button" className="forumGuide-link"
        onClick={(event) => { event.stopPropagation(); openGuildSettings(guildId, "safety"); }}>{children}</button> })}</Text>}
      <Text>{t("KcCY25")}</Text>
    </div>
    <img src={assetURL("c42cecffc003efa2.svg")} alt={t("UxV/3+")} width={72} height={72} />
  </div>;
}

export function ModQueueNotice({ channel, empty }: { channel: Channel; empty: boolean }) {
  const [dismissed, setDismissed] = useState(() => readJSON<unknown>(DISMISSED, false) === true);
  const [open, setOpen] = useState(() => readJSON<unknown>(EXPANDED, false) === true);
  const preview = useSoundPreview();
  const guildId = channel.guild_id;
  async function playAirhorn() {
    const sound = (await loadCatalog().catch(() => undefined))?.default_sounds.find(({ name }) => name.toLowerCase() === "airhorn");
    if (sound) preview.toggle({ id: sound.sound_id, volume: sound.volume });
  }
  if (!guildId) return null;
  return <>
    {!dismissed && <section className="forumGuide modQueue">
      <div className="forumGuide-header">
        <button type="button" className="modQueue-title" aria-expanded={open} onClick={() => { writeJSON(EXPANDED, !open); setOpen(!open); }}>
          <ClydeIcon size="custom" width={28} height={28} /><Text tag="span" variant="body-sm/semibold" color="text-muted">{t("uvGmCx")}</Text>
          <Text tag="span" variant="body-md/semibold" color="text-strong">{t("95qQRB")}</Text>
        </button>
        <button type="button" className="forumGuide-button" aria-label={t("cpT0Cq")} onClick={() => { writeJSON(DISMISSED, true); setDismissed(true); }}><XSmallIcon size="xs" /></button>
      </div>
      {open && <Education guildId={guildId} />}
    </section>}
    {empty && <div className="forumEmpty"><ExperimentalConfettiIcon size="custom" width={48} height={48} />
      <Text variant="heading-sm/medium">{t("h6QNky")}</Text>
      <Text color="text-subtle">{tx("8N4c58", { airhornHook: (children, key) => <button key={key} type="button" className="forumGuide-link"
        aria-label={t("tuMUJ2", { emojiName: "", soundName: "airhorn" })} onClick={() => void playAirhorn()}>{children}</button> })}</Text></div>}
  </>;
}
