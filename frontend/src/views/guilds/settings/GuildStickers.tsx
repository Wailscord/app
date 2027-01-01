import { assetURL } from "@/utils/cdn";
import { useEffect, useState } from "react";
import { Button, Heading, Spinner, Text } from "@/components/common";
import type { Guild } from "@/discord/types";
import { t, tx } from "@/i18n";
import { contentLink } from "@/markdown/links";
import { fetchGuildStickers, getGuildStickerAccess } from "@/stores/actions/guildStickers";
import { openBoostPerks } from "@/views/guildSpace/boosts/BoostPerks";
import { levelBoosts } from "@/views/guildSpace/boosts/model";
import { BoostBanner, BoostButton, useBoostsLeft } from "./BoostUpsell";
import { StickerDialog } from "./StickerDialog";
import { StickerTiers } from "./StickerTiers";
import "./guildStickers.css";

const help = "https://support.discord.com/hc/articles/4403089981975";

function GetBoosted({ guild }: { guild: Guild }) {
  const left = useBoostsLeft(guild);
  return <div className="stickerGetBoosted" style={{ backgroundImage: `url(${assetURL("e392b6b2f35db628.svg")}), linear-gradient(90deg, var(--guild-boosting-blue-for-gradients), var(--guild-boosting-purple-for-gradients))` }}>
    <Heading variant="heading-xl/semibold">{t("hzCkyg")}</Heading>
    <Text variant="body-md/normal">{t("jcesAE")}</Text>
    <div>
      <BoostButton guild={guild} variant="overlay-primary" required={levelBoosts[1] - left} text={t("Q5dbTi")} />
      <Button variant="overlay-primary" onClick={() => openBoostPerks(guild.id)}>{t("hvVgAZ")}</Button>
    </div>
  </div>;
}

function SlotsBanner({ guild, count, slots }: { guild: Guild; count: number; slots: number[] }) {
  const tier = guild.premium_tier ?? 0, level = tier + 1;
  if (level > 3 || count < slots[tier]) return null;
  const lost = count > slots[tier];
  return <BoostBanner guild={guild} tier={level} title={lost ? t("ZtAY1f", { level }) : t("zT9SxY")}
    text={t(lost ? "13hOWm" : "YaW9wI", { level, numAdditional: slots[level] - slots[tier] })} />;
}

export function GuildStickers({ guild }: { guild: Guild }) {
  const [editor, setEditor] = useState<{ stickerId?: string }>();
  const [loading, setLoading] = useState(true);
  const [revision, retry] = useState(0);
  const [error, setError] = useState("");
  const id = guild.id;
  useEffect(() => {
    let live = true;
    setLoading(true);
    setError("");
    fetchGuildStickers(id).then(() => {
      if (live) setLoading(false);
    }, (e: unknown) => {
      if (live) {
        setLoading(false);
        setError(e instanceof Error ? e.message : t("4sILBU"));
      }
    });
    return () => { live = false; };
  }, [id, revision]);
  const access = getGuildStickerAccess(id);
  if (!access) return <Text role="alert">{t("RW4lJz")}</Text>;
  return <div className="guildStickers">
    <Heading variant="heading-lg/semibold">{t("R5nQkS")}</Heading>
    {(guild.premium_tier ?? 0) === 0 && !access.stickers.length ? <GetBoosted guild={guild} /> : <div>
      <SlotsBanner guild={guild} count={access.stickers.length} slots={access.slots} />
      <div className="guildStickerInstructions">
        <Text variant="body-md/medium">{t("9N2OWD")}</Text>
        <Text variant="body-sm/normal">{t("hxLviw", { fileSize: access.fileSize })}</Text>
        <Text variant="body-sm/normal">{tx("UBj0aX", { articleUrl: help, $link: (children, key) => <a key={key} {...contentLink(help)}>{children}</a> })}</Text>
      </div>
    </div>}
    <hr />
    {loading ? <Spinner /> : error ? <div className="guildStickerHeader">
      <Text role="alert" color="text-feedback-critical">{error}</Text>
      <Button variant="secondary" size="small" onClick={() => retry((n) => n + 1)}>{t("w3ND8L")}</Button>
    </div> : <StickerTiers guild={guild} access={access} open={(sticker) => setEditor({ stickerId: sticker?.id })} />}
    {editor && <StickerDialog guildId={id} accountId={access.accountId} stickerId={editor.stickerId} close={() => setEditor(undefined)} />}
  </div>;
}
