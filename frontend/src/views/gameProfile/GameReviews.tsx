import type { ReactNode } from "react";
import { Text, Tooltip } from "@/components/common";
import type { GameRecord } from "@/discord/games";
import { getLocale, t, useLocale, type MessageKey } from "@/i18n";
import { SteamNeutralIcon } from "@/icons";
import { proxied } from "@/platform/native";
import { SectionTitle } from "./ProfileShelf";
import { openGameLink } from "./StoreButtons";
import { showsOpenCritic, steamReviews, type SteamReview } from "./reviews";
import { mobileStoreLink, steamStoreURL, type GameLink, type MobileStore } from "./storeLinks";

const TIERS: Partial<Record<number, { label: MessageKey; color: string; image: string }>> = {
  1: { label: "aZej2g", color: "#fc430a", image: "35c42952234dc88292af091e1f0a5eb2189dbe0e40253245f51637c4ff587173" },
  2: { label: "MLxnSg", color: "#9e00b4", image: "8d450a540daa7b1a93e760d85891273058b41ed329141c86dae484c23817e0bb" },
  3: { label: "3f19KA", color: "#4aa1ce", image: "9008eb4e7484a2c84cc11e8dff3831398fedd2de795ebf7c70436fd747bab475" },
  4: { label: "jtVgSh", color: "#80b06a", image: "1538fd1d5a67d65aebc33a9b47ab87cafbd83433f31f064f8deba3f89104ac8f" },
};

function ReviewRow({ url, label, children }: { url: string; label: string; children: ReactNode }) {
  return <button type="button" role="link" className="gameProfileReview wc-focus-ring" aria-label={label} onClick={() => openGameLink(url)}>{children}</button>;
}

function SteamRow({ url, review }: { url: string; review: SteamReview }) {
  const { title, tooltip, rating, count, summary } = review;
  const rated = summary.tone !== "none" && rating != null && count != null;
  const total = count?.toLocaleString(getLocale()) ?? "";
  return <ReviewRow url={url} label={t("YNC5Di")}>
    <span className="gameProfileReviewName"><SteamNeutralIcon size="sm" /><Text tag="span" variant="heading-xs/medium" color="text-strong">{t(title)}</Text></span>
    <Tooltip labelChild={false} text={rated ? t(tooltip, { rating, rating_count: total }) : t("CLMt8J")}>
      <span className="gameProfileReviewRating">
        <Text tag="span" variant="body-xs/medium" color="currentColor" className="gameProfileReviewLabel" data-tone={summary.tone}>{t(summary.label)}</Text>
        {rated && <Text tag="span" variant="body-xs/medium" color="text-subtle">{t("sgIoin", { rating_count: total })}</Text>}
      </span>
    </Tooltip>
  </ReviewRow>;
}

interface MobileReview extends GameLink { rating: number; count: number }

function mobileReviews(game: GameRecord) {
  return (["app_store", "google_play"] satisfies MobileStore[]).flatMap((key): MobileReview[] => {
    const { rating, rating_count: count } = game.reviews?.[key] ?? {};
    const link = rating != null && count != null ? mobileStoreLink(game, key) : undefined;
    return link && rating != null && count != null ? [{ ...link, rating, count }] : [];
  });
}

function MobileRow({ review }: { review: MobileReview }) {
  const store = t(review.label);
  const rating = new Intl.NumberFormat(getLocale(), { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(review.rating);
  const Icon = review.icon;
  return <ReviewRow url={review.url} label={t("63jSRx", { store, rating, rating_count: review.count })}>
    <span className="gameProfileReviewName"><Icon size="sm" /><Text tag="span" variant="heading-xs/medium" color="text-strong">{store}</Text></span>
    <span className="gameProfileReviewRating">
      <Text tag="span" variant="body-xs/medium" color="text-strong" className="gameProfileReviewLabel">{t("zdL4/T", { rating })}</Text>
      <Text tag="span" variant="body-xs/medium" color="text-subtle">{t("u1m2hs", { rating_count: review.count })}</Text>
    </span>
  </ReviewRow>;
}

function CriticAverage({ rating, color }: { rating: number; color: string }) {
  const length = 2 * Math.PI * 16, share = Math.min(Math.max(rating, 0), 100) / 100;
  return <Tooltip text={t("Ub4YR1")} labelChild={false}><span className="gameProfileCritic gameProfileCriticScore">
    <svg width={30} height={30} viewBox="0 0 36 36" style={{ transform: `rotate(${(1 - share) * 180}deg)` }} aria-hidden>
      <circle r={16} cx={18} cy={18} fill="none" stroke={color} strokeWidth={2.4} strokeDasharray={`${share * length} ${(1 - share) * length}`} />
    </svg>
    <Text tag="span" variant="body-xs/semibold" color="text-overlay-light">{Math.floor(rating)}</Text>
  </span></Tooltip>;
}

function OpenCriticRow({ game, url }: { game: GameRecord; url: string }) {
  const critic = game.reviews?.opencritic;
  const tier = TIERS[critic?.tier ?? 0];
  const rating = critic?.top_critic_rating ?? -1;
  const scored = rating > 0 && (critic?.top_critic_rating_count ?? -1) > 0;
  return <ReviewRow url={url} label={t("aLNBAw")}>
    <Text tag="span" variant="heading-xs/medium" color="text-strong">{t("UxvER+")}</Text>
    <span className="gameProfileCriticScores">
      {tier && <Tooltip text={t(tier.label)} labelChild={false}><span className="gameProfileCritic">
        <img src={proxied(`https://cdn.discordapp.com/assets/content/${tier.image}.png`)} alt={t(tier.label)} width={32} height={32} draggable={false} />
      </span></Tooltip>}
      {tier && scored && <CriticAverage rating={rating} color={tier.color} />}
      {!tier && !scored && <Text tag="span" variant="body-xs/medium" color="text-subtle">{t("0xYzpO")}</Text>}
    </span>
  </ReviewRow>;
}

export function GameReviews({ game }: { game: GameRecord }) {
  useLocale();
  const steamURL = steamStoreURL(game);
  const steam = steamReviews(game);
  const mobile = mobileReviews(game);
  const criticURL = showsOpenCritic(game, mobile.length) ? game.opencritic_url : undefined;
  if (!steam.length && !mobile.length && !criticURL) return null;
  return <section className="gameProfileSection" aria-label={t("GaAQXP")}>
    <SectionTitle>{t("GaAQXP")}</SectionTitle>
    <div className="gameProfileReviews">
      {steamURL && steam.map((review) => <SteamRow key={review.title} url={steamURL} review={review} />)}
      {mobile.map((review) => <MobileRow key={review.label} review={review} />)}
      {criticURL && <OpenCriticRow game={game} url={criticURL} />}
    </div>
  </section>;
}
