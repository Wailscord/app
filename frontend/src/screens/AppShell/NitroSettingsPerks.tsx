import { useCallback, type Key, type ReactNode } from "react";
import { Anchor, Text } from "@/components/common";
import { t, tx, type MessageKey } from "@/i18n";
import { CircleErrorIcon } from "@/icons";
import { proxied } from "@/platform/native";
import { api } from "@/stores/actions/messages";
import { useExperimentBucket } from "@/stores/experiments";
import { boostOnly, planTier, SubscriptionStatus, tierNames, type NitroSubscription } from "@/views/nitroSubscription/model";
import { openSettings } from "@/views/settings/store";
import { useLightTheme } from "./NitroPerkCard";
import { useShopRequest } from "./useShopRequest";

const helpdeskArticle = "https://support.discord.com/hc/articles/115000435108";

interface Favorite { title: MessageKey; body: MessageKey; art: string; light?: string }

const favorites: Favorite[] = [
  { title: "R2IV/Q", body: "R5Xag2", art: "/assets/d8edaaf5cb32248f.svg" },
  { title: "RSXQYO", body: "ymCPxp", art: "/assets/3bcdc01b26c7f691.svg" },
  { title: "jqhAdL", body: "HI+cfm", art: "/assets/010eae6a6dbacc63.svg" },
  { title: "OuItFi", body: "mPyrE6", art: "https://cdn.discordapp.com/assets/content/bca160c31fc5390dd2b41d90060edcc912a45f6ab3beab44ea79e16bf1f6530f.png" },
  { title: "lGcW+c", body: "/fDyO+", art: "/assets/bd6751720573fb38.svg", light: "/assets/c292e42489e70696.svg" },
  { title: "NaGpTf", body: "A8O/Qw", art: "/assets/1eb1b74667b4c0f0.svg", light: "/assets/983b60e4fcaf973b.svg" },
  { title: "uZt5q/", body: "ZK3ZoX", art: "/assets/99b308eabe7fcfd2.svg", light: "/assets/fa48f6b36050a179.svg" },
  { title: "tzdIwI", body: "hJG8ZN", art: "/assets/0838bda6ecd20d91.svg", light: "/assets/5b4fec8511c3676a.svg" },
  { title: "5cYMu0", body: "vxk9va", art: "/assets/42e77ef3b6c4c1bb.svg", light: "/assets/ab48ff2bd2dce6a1.svg" },
];

export function FavoritePerks() {
  const light = useLightTheme();
  const largeUploads = useExperimentBucket("2026-09-nitro-file-upload-rollout") === 1;
  const premiumMaxSize = largeUploads ? "1GB" : "500MB";
  return <section id="nitro-best">
    <Text tag="h2" variant="heading-xxl/semibold" color="text-strong">{t("RGadQR")}</Text>
    <div className="nitro-favorites">{favorites.map(({ title, body, art, light: lightArt }) => <article key={title}>
      <img alt="" loading="lazy" src={proxied(light && lightArt || art)} />
      <Text tag="h3" variant="heading-md/semibold" color="text-strong">{t(title, { premiumMaxSize })}</Text>
      <Text tag="p" variant="body-sm/normal" color="text-subtle">{t(body, { premiumMaxSize })}</Text>
    </article>)}</div>
  </section>;
}

export function SmallerPlanNotice() {
  const { data } = useShopRequest(useCallback((signal: AbortSignal) =>
    api<NitroSubscription[]>("GET", "/users/@me/billing/subscriptions", undefined, undefined, undefined, signal), []));
  const subscription = data?.find((row) => row.type === 1 && row.status !== SubscriptionStatus.ENDED);
  const tier = subscription && planTier(subscription);
  if (!subscription || !tier && !boostOnly(subscription)) return null;
  const link = (children: ReactNode, key: Key | undefined, target: unknown) => typeof target === "string"
    ? <Anchor key={key} href={target}>{children}</Anchor>
    : <button key={key} type="button" className="nitro-notice-link wc-focus-ring" onClick={() => openSettings("subscriptions")}>{children}</button>;
  return <div className="nitro-notice" role="note"><CircleErrorIcon width={20} height={20} aria-hidden />
    <Text variant="body-sm/medium">{tier === "classic" ? tx("tYuv+T", { helpdeskArticle, $link: link })
      : tx("xHRgU2", { subscriptionName: t(tier ? tierNames[tier] : "Uj0md3"), $link: link })}</Text></div>;
}
