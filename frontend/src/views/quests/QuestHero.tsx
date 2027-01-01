import { useMemo, useState } from "react";
import { Browser } from "@wailsio/runtime";
import { Button, Clickable, Text, TextBadge } from "@/components/common";
import { useReducedMotion } from "@/components/common/useReducedMotion";
import { t, tx, type MessageKey } from "@/i18n";
import { CircleCheckIcon, CirclePlayIcon, ClockIcon, GameControllerIcon, LinkExternalSmallIcon } from "@/icons";
import { proxied } from "@/platform/native";
import { navigate } from "@/router";
import { Carousel } from "@/screens/AppShell/Carousel";
import { useExperimentBucket } from "@/stores/experiments";
import { useCurrentUser } from "@/stores/user";
import { questAsset, questDefaultTask, questLink, questProgress, questRewardName, questRewards, type Quest, type QuestHero as Hero } from "./data";
import { helpArticle, percent } from "./instructions";
import { ProgressRing, QuestRewardTile, useNow } from "./QuestParts";
import { Reward, hasNitro, isExpiredState, isVideoQuest, questState } from "./state";

const DEFAULT_VIDEO = "https://cdn.discordapp.com/assets/content/fbd6cf99b9be35ba1d953fd30b81a35c9bd8edf7808b576ef6fc7c65cbc1d9a6.webm";
const rewardKinds: Partial<Record<number, MessageKey>> = { [Reward.InGame]: "O/J2kr", [Reward.Collectible]: "Jg17Ut", [Reward.Orbs]: "ElYQFS" };

export function timeLeft(end: number, now: number): string {
  const total = Math.max(0, Math.floor((end - now) / 60_000)), days = Math.floor(total / 1440), hours = Math.floor(total % 1440 / 60), minutes = total % 60;
  return days ? t("Ux/De1", { days, hours }) : hours ? t("Lzd5Ie", { hours, minutes }) : t("odmpbP", { minutes });
}

function ShelfTile({ quest, onOpen }: { quest: Quest; onOpen: (id: string) => void }) {
  const user = useCurrentUser(), now = useNow(60_000), [hovered, setHovered] = useState(false), task = questDefaultTask(quest), ratio = task ? questProgress(quest, task) : 0;
  const kind = rewardKinds[questRewards(quest)[0]?.type ?? 0], name = questRewardName(quest, hasNitro(user)), Icon = isVideoQuest(quest) ? CirclePlayIcon : GameControllerIcon;
  return <Clickable className="quest-shelf-tile wc-focus-ring" aria-label={`${t("th2+0j")}, ${name}`} onClick={() => onOpen(quest.id)}
    onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)}>
    <div className="quest-shelf-pills"><TextBadge>{kind ? t(kind) : name}</TextBadge><Text tag="span" variant="body-xs/semibold" color="none" className="textBadge quest-shelf-time"><ClockIcon size="xxs" aria-hidden /><span>{timeLeft(Date.parse(quest.config.expires_at), now)}</span></Text></div>
    <div className="quest-shelf-ring"><ProgressRing ratio={ratio} size={120} text={percent(ratio)}><QuestRewardTile quest={quest} size={108} playing={hovered} /></ProgressRing></div>
    <div className="quest-shelf-details"><Text variant="body-md/semibold" color="text-strong" lineClamp={1}>{name}</Text>
      <div className="quest-shelf-meta"><CircleCheckIcon size="xs" aria-hidden /><Text tag="span" variant="body-sm/normal" color="text-muted" lineClamp={1}>{quest.config.messages.game_publisher}</Text>
        <Icon size="xs" aria-hidden /><Text tag="span" variant="body-sm/normal" color="text-muted">{percent(ratio)}</Text></div></div>
    <div className="quest-shelf-cta"><Button fullWidth tabIndex={-1} aria-hidden>{t("th2+0j")}</Button></div>
  </Clickable>;
}

function openSponsorLink(link: string | undefined) { if (link) void Browser.OpenURL(link); }

export function QuestHeroBanner({ hero, quests, series, onOpen }: { hero: Hero; quests: ReadonlyMap<string, Quest>; series: boolean; onOpen: (id: string) => void }) {
  const reduced = useReducedMotion(), image = questAsset(hero.id, hero.hero_image), video = questAsset(hero.id, hero.hero_video), sponsor = questAsset(hero.id, hero.sponsor_image);
  const featured = useMemo(() => (hero.quest_ids ?? []).map((id) => quests.get(id)).filter((quest) => quest !== undefined), [hero, quests]);
  const shelf = featured.filter((quest) => !isExpiredState(questState(quest))), shelfImage = questAsset(hero.id, hero.shelf_image);
  const link = questLink(hero.cta?.url), showShelf = !series && shelf.length > 1, first = featured.at(0);
  return <>
    <section className="quest-hero theme-dark theme-midnight" aria-label={t("jnijWz")}>
      <div className="quest-hero-background" aria-hidden>
        {video && !reduced ? <video src={video} autoPlay muted loop playsInline /> : image && [0, 1, 2].map((layer) => <span key={layer}><img src={image} alt="" /></span>)}
      </div>
      {link && <button className="quest-hero-link wc-focus-ring" aria-label={hero.cta?.button_label} onClick={() => openSponsorLink(link)} />}
      <div className="quest-hero-top">{sponsor && <img src={sponsor} alt="" />}<Text variant="body-sm/normal" color="text-strong" className="quest-hero-sponsored">{t("OJjFi5")}</Text></div>
      <div className="quest-hero-copy"><Text tag="h2" variant="display-lg" color="text-strong">{hero.label_title}</Text><Text variant="body-md/normal" color="text-strong" className="quest-hero-subtitle">{hero.label_subtitle}</Text></div>
      <div className="quest-hero-buttons">
        {link && <Button variant="overlay-primary" onClick={() => openSponsorLink(link)}>{hero.cta?.button_label}</Button>}
        {!showShelf && !series && first && <Button variant="overlay-secondary" onClick={() => onOpen(first.id)}>{t("th2+0j")}</Button>}
      </div>
    </section>
    {showShelf && <Carousel className="quest-shelf" variant="secondary">
      {link && <Clickable className="quest-shelf-tile quest-shelf-intro wc-focus-ring" aria-label={hero.cta?.button_label} onClick={() => openSponsorLink(link)}>
        {shelfImage && <img src={shelfImage} alt="" />}<div className="quest-shelf-cta"><Button fullWidth tabIndex={-1} aria-hidden>{hero.cta?.button_label}</Button></div></Clickable>}
      {shelf.map((quest) => <ShelfTile key={quest.id} quest={quest} onOpen={onOpen} />)}
    </Carousel>}
  </>;
}

export function DefaultBanner() {
  const reduced = useReducedMotion(), withoutOrbs = useExperimentBucket("2026-06-orbs-holdout") > 0;
  if (useExperimentBucket("2026-07-quest-home-default-banner-removal") > 0) return null;
  return <section className="quest-hero quest-hero-default theme-dark theme-midnight" data-orbs={!withoutOrbs || undefined} aria-label={t("jnijWz")}>
    {withoutOrbs ? <img src={questAsset("", "assets/content/fff9144c814ffc3126fdcaf5ec5bc68eff6d09e23ac8af5a3fbe61b05970cda0.png")} alt="" /> : <video src={proxied(DEFAULT_VIDEO)} autoPlay={!reduced} muted loop playsInline aria-hidden />}
    <div className="quest-hero-copy"><Text tag="h2" variant="display-lg" color="text-strong">{withoutOrbs ? tx("lmMBfy") : t("BCBIlp")}</Text><Text variant="body-md/normal" color="text-strong" className="quest-hero-subtitle">{t(withoutOrbs ? "oWCrBq" : "U9FY0J")}</Text></div><div className="quest-hero-buttons">
      {withoutOrbs ? <Button variant="overlay-primary" icon={LinkExternalSmallIcon} iconPosition="end" onClick={() => void Browser.OpenURL(helpArticle("22225719947543"))}>{t("hvVgAZ")}</Button> : <>
        <Button variant="overlay-primary" onClick={() => navigate("/shop?tab=orbs")}>{t("3bdWzt")}</Button>
        <Button variant="overlay-secondary" onClick={() => void Browser.OpenURL("https://discord.com/terms/paid-services-terms#14")}>{t("7kTAgJ")}</Button></>}
    </div>
  </section>;
}
