import { useMemo } from "react";
import { Avatar, Heading, Text, cx } from "@/components/common";
import { useReducedMotion } from "@/components/common/useReducedMotion";
import type { CurrentUser, User } from "@/discord/types";
import { t, type MessageKey } from "@/i18n";
import { CheckmarkSmallIcon, CirclePlusIcon, ReactionIcon } from "@/icons";
import { proxied } from "@/platform/native";
import { Kind, type ShopItem, type ShopProduct } from "@/stores/actions/shop";
import { useExperimentBucket } from "@/stores/experiments";
import { useCurrentUser } from "@/stores/user";
import { displayName } from "@/utils/names";
import { userAvatarURL } from "@/utils/cdn";
import { DMNameplate } from "@/views/guilds/DMIdentity";
import { useUserProfile } from "@/views/profile/profileStore";
import { StyledName } from "@/views/profile/StyledName";
import { useAvatarPalette } from "@/views/profile/useAvatarPalette";
import { ProfilePreview, type PreviewProfile } from "@/views/settings/ProfilePreview";
import { previewWearable } from "@/views/settings/profileWear";
import { ShopPreview } from "./ShopPreview";

const content = "https://cdn.discordapp.com/assets/content/";
const nitroCredit = new Set(["1298745361602449479", "1333912750274904064"]);
export const isNitroCredit = (product: ShopProduct) => nitroCredit.has(product.sku_id);
const badgePart: ShopItem["type"][] = [Kind.decoration, Kind.effect, Kind.nameplate, Kind.frame];

const members: Record<"mallow" | "phibi" | "locke" | "boom" | "cherry", { name: MessageKey; src: string }> = {
  mallow: { name: "SbKDHi", src: "6dcafe1231097505560fd098f0e6698990f0082369d34c35d8c3ee9615709f84.png" },
  phibi: { name: "LMSo+F", src: "17ae2ee3b8476755370ca9fa4d776d0bb811e50962409a7ae2dedd1b96c95eab.png" },
  locke: { name: "g5Dumi", src: "a82a9daadc5c7842f183c0f61966b07d3aeeea478b7c8a4b8af48334eb1ce15f.png" },
  boom: { name: "ncslie", src: "e264a2b0b8d963edd255c223abf1c0554f00a2f3a38640e509a38bc03d73b606.png" },
  cherry: { name: "p5Z3Ol", src: "afc2e8306ce540dccac7da1ca0871684d0bf67e77967ff0f679be84a0a6e51b7.png" },
};

function usePreviewProfile(user: CurrentUser, product: ShopProduct, active: ShopItem | undefined): PreviewProfile {
  const { profile } = useUserProfile(user.id, undefined);
  const avatar = userAvatarURL(user, true, 80);
  const palette = useAvatarPalette(avatar);
  const pronouns = profile?.user_profile?.pronouns;
  return useMemo(() => {
    let preview: PreviewProfile = {
      user, username: user.username, name: displayName(user), avatar, equipped: profile, styles: user.display_name_styles,
      pronouns: typeof pronouns === "string" ? pronouns : undefined, bio: active?.type === Kind.decoration ? undefined : user.bio ?? undefined,
      themeColors: user.premium_type === 2 ? palette : null, accent: user.accent_color ?? palette[0],
    };
    for (const kind of badgePart) {
      const item = active?.type === kind ? active : product.items?.find((entry) => entry.type === kind);
      if (item) preview = previewWearable(preview, kind as 0 | 1 | 2 | 3, { item, name: product.name, premium: false, owned: true, expires: Infinity });
    }
    return preview;
  }, [user, avatar, profile, pronouns, palette, product, active]);
}

function Neighbor({ member, tone }: { member: keyof typeof members; tone?: "Blue" | "Green" }) {
  const { name, src } = members[member];
  return <div className={cx("shopNeighbor", tone && `shopNeighbor${tone}`)} aria-hidden>
    <Avatar src={proxied(content + src)} size={32} status="online" />
    <Text tag="span" variant="body-md/medium" color="currentColor">{t(name)}</Text>
  </div>;
}

function MemberList({ profile }: { profile: PreviewProfile }) {
  const animate = !useReducedMotion();
  const { user, name, avatar, decoration, styles } = profile;
  const label = user.collectibles?.nameplate?.label ?? "";
  return <div className="shopMemberList" role="img" aria-label={t("95pCSf", { a11y_text: label })}>
    <Neighbor member="mallow" tone="Blue" />
    <Text variant="body-sm/semibold" className="shopMemberGroup">{t("yzW/fZ")} - 3</Text>
    <Neighbor member="phibi" />
    <div className="shopNeighbor shopNeighborSelf">
      <DMNameplate user={user} active animate={animate} />
      <Avatar src={avatar} size={32} status="online" decoration={decoration} aria-hidden />
      <StyledName name={name} styles={styles} preview animated />
    </div>
    <Neighbor member="locke" />
    <Text variant="body-sm/semibold" className="shopMemberGroup">{t("NG43/6")} - 12</Text>
    <Neighbor member="boom" tone="Green" />
    <Neighbor member="cherry" tone="Green" />
  </div>;
}

function DecorationChat({ profile }: { profile: PreviewProfile }) {
  const sent = useMemo(() => new Date().toLocaleTimeString([], { timeStyle: "short" }), []);
  return <div className="shopDecorationChat" role="img" aria-label={t("TN+ZvB")}>
    <div className="shopDecorationMessage" aria-hidden>
      <Avatar src={profile.avatar} size={40} decoration={profile.decoration} />
      <div>
        <div><StyledName name={profile.name} styles={profile.styles} preview animated /><Text tag="span" variant="body-xs/normal" color="text-muted">{sent}</Text></div>
        <Text variant="body-md/normal">{t("d5YwK5")}</Text>
      </div>
    </div>
    <div className="shopDecorationInput" aria-hidden><CirclePlusIcon size="md" /><ReactionIcon size="md" /></div>
  </div>;
}

function NitroCreditPerks() {
  const uploads = useExperimentBucket("2026-09-nitro-file-upload-rollout") === 1;
  const perks = [t("E1NP2x"), t("kpMomJ"), uploads ? t("IDAfOy", { maxFileSize: "1GB" }) : t("xT1Vfn"), t("myyAEr"), t("zTk8Ul")];
  return <div className="shopNitroCredit">
    <img src={proxied(`${content}81644099db353c3ea7cefa334f8d298d06b768a68a349de663d2151fd01eddc7.png`)} alt="" />
    <Heading level={3} variant="heading-xl/semibold" color="currentColor">Nitro</Heading>
    <ul>{perks.map((perk) => <li key={perk}><CheckmarkSmallIcon size="md" /><Text tag="span" variant="body-sm/medium" color="currentColor">{perk}</Text></li>)}</ul>
  </div>;
}

function Profile({ user, product, active }: { user: CurrentUser; product: ShopProduct; active: ShopItem }) {
  const profile = usePreviewProfile(user, product, active);
  if (active.type === Kind.nameplate) return <MemberList profile={profile} />;
  if (active.type !== Kind.decoration) return <ProfilePreview profile={profile} compact />;
  return <div className="shopDecorationPreview"><ProfilePreview profile={profile} compact /><DecorationChat profile={profile} /></div>;
}

export function ShopProductPreview({ product, slide, user: other }: { product: ShopProduct; slide: number; user?: User }) {
  const me = useCurrentUser(), user = other ?? me;
  const active = product.items?.[slide] ?? product.items?.[0];
  if (isNitroCredit(product)) return <NitroCreditPerks />;
  if (!user || !active || !badgePart.includes(active.type)) return <ShopPreview product={product} active />;
  return <Profile user={user} product={product} active={active} />;
}
