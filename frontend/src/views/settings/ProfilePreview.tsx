import { useMemo, type ReactNode } from "react";
import { Avatar, Button, ContextMenu, Heading, MenuItem, Popout, Text, cx } from "@/components/common";
import type { CurrentUser, DisplayNameStyles } from "@/discord/types";
import { Slot } from "@/extensions/Slot";
import { t } from "@/i18n";
import { NitroWheelIcon, PencilIcon } from "@/icons";
import { Markdown, parseBio } from "@/markdown";
import type { UserProfile } from "@/stores/actions/misc";
import type { ShopItem } from "@/stores/actions/shop";
import { useGuild } from "@/stores/guild";
import type { ServerTag } from "@/stores/primaryGuild";
import { rgbHex, type ProfileTheme } from "@/utils/profileColors";
import { profileThemeStyle } from "@/utils/profileTheme";
import { DMNameplate, useDMNameplateEligible } from "@/views/guilds/DMIdentity";
import { TagLabel } from "@/views/guilds/ServerTag";
import { useProfileLayers } from "@/views/profile/ProfileLayers";
import { openNitroPurchase } from "@/views/nitroOrbs";
import { NameTheme, StyledName } from "@/views/profile/StyledName";
import { useProfileTheme } from "@/views/profile/useProfileData";
import { useLocalPrefs } from "./prefs";
import { useProfileImagePreview } from "./useProfileImagePreview";
import "@/views/profile/profile.css";
import "./account.css";

export interface PreviewProfile {
  user: CurrentUser;
  tag?: ServerTag;
  username: string;
  guildId?: string;
  name: string;
  bio?: string;
  pronouns?: string;
  avatar: string;
  decoration?: string;
  animateDecoration?: boolean;
  mainUser?: CurrentUser;
  layers?: Partial<Record<1 | 3, ShopItem | null>>;
  banner?: string;
  bannerAlt?: string;
  themeColors: ProfileTheme | null;
  accent: number;
  styles?: DisplayNameStyles | null;
  equipped?: UserProfile;
}

export type PreviewTarget = "avatar" | "banner" | "decoration";
export interface PreviewEditing { avatarLocked: boolean; bannerLocked: boolean; open(target: PreviewTarget): void }

function EditableAvatar({ editing, name, children }: { editing: PreviewEditing; name: string; children: ReactNode }) {
  if (editing.avatarLocked) return <button type="button" className="settingsPreviewEdit wc-focus-ring" aria-label={name} onClick={openNitroPurchase}>{children}<NitroWheelIcon size="custom" width={20} height={20} /></button>;
  return <Popout position="right" align="top" renderPopout={({ closePopout }) => <ContextMenu inline onClose={closePopout} aria-label={t("ldIeAd")}>
    <MenuItem id="change-avatar" label={t("4OynCD")} action={() => editing.open("avatar")} />
    <MenuItem id="change-avatar-decoration" label={t("BVcYCx")} action={() => editing.open("decoration")} />
  </ContextMenu>}>
    <button type="button" className="settingsPreviewEdit wc-focus-ring" aria-label={t("ldIeAd")} aria-haspopup="menu">{children}<PencilIcon size="custom" width={20} height={20} /></button>
  </Popout>;
}

function BannerOverlay({ locked, open }: { locked: boolean; open(): void }) {
  const Icon = locked ? NitroWheelIcon : PencilIcon;
  return <button type="button" className="settingsPreviewBanner wc-focus-ring" onClick={locked ? openNitroPurchase : open}>
    <Icon size="xs" color="currentColor" /><Text tag="span" variant="body-sm/medium" color="currentColor">{t(locked ? "O1sT5v" : "N0bC3P")}</Text>
  </button>;
}

export function ProfilePreview({ profile, mode, compact, example, editing }: {
  profile: PreviewProfile; mode?: "light" | "dark"; compact?: boolean; example?: boolean; editing?: PreviewEditing;
}) {
  const { user, username, guildId, name, bio, pronouns, themeColors, accent, tag, styles } = profile;
  const guildName = useGuild(guildId)?.name;
  const avatar = useProfileImagePreview(profile.avatar);
  const banner = useProfileImagePreview(profile.banner);
  const viewer = useProfileTheme(themeColors);
  const desaturate = useLocalPrefs((s) => s.desaturateUserColors);
  const theme = useMemo(() => mode && themeColors ? profileThemeStyle(themeColors[0], themeColors[1], mode, desaturate) : viewer,
    [mode, themeColors, desaturate, viewer]);
  const nodes = useMemo(() => bio && !mode ? parseBio(bio) : null, [bio, mode]);
  const { layers, style } = useProfileLayers(profile.equipped, "preview", theme.style, undefined, profile.layers);
  const face = <Avatar src={avatar} decoration={profile.decoration} size={80} aria-label={name} />;
  return <div className="settingsProfilePreview">
    {!mode && !compact && <Text variant="body-md/medium">{guildName ? t("Tc0slG", { guildName }) : t("Zb06yP")}</Text>}
    <div role={editing ? undefined : "img"} aria-label={editing ? undefined : t("ayozFl")} className={cx("settingsProfileOuter up-outer up-themeContainer user-profile-popout", theme.className)} style={style}>
      <div className="up-inner">
        <div className="up-header">
          <div className="settingsProfileBanner up-banner" style={{ backgroundColor: rgbHex(accent), backgroundImage: banner ? `url("${banner}")` : undefined }}
            role={profile.bannerAlt ? "img" : undefined} aria-label={profile.bannerAlt} />
          {editing && <BannerOverlay locked={editing.bannerLocked} open={() => editing.open("banner")} />}
          <div className="up-avatar">{editing ? <EditableAvatar editing={editing} name={name}>{face}</EditableAvatar> : face}</div>
        </div>
        <div className="settingsProfileBody">
          <Heading variant="heading-xl/semibold"><NameTheme value={theme.theme ?? mode}>
            <StyledName name={name} styles={styles} effects={!guildId} preview animated />
          </NameTheme></Heading>
          <div className="up-usernameAndPronounsRow">
            <Text variant="body-sm/normal">{username}</Text>
            {tag && <TagLabel tag={tag} />}
            {pronouns && <><div className="up-dotSpacer" /><Text variant="body-sm/normal" color="text-subtle">{pronouns}</Text></>}
          </div>
          {nodes && <div className="settingsProfileBio"><Markdown nodes={nodes} /></div>}
          {!mode && !compact && <Slot name="user.profile.sections" props={{ user: profile.mainUser ?? user, guildId }} />}
          {example && <Button fullWidth onClick={() => {}}>{t("hZkfwY")}</Button>}
        </div>
      </div>
      {layers}
    </div>
  </div>;
}

export function NameplatePreview({ profile }: { profile: PreviewProfile }) {
  const { user, name, avatar, decoration, tag, styles, guildId } = profile;
  const active = useDMNameplateEligible(user, true);
  const plate = active && user.collectibles?.nameplate;
  const src = useProfileImagePreview(avatar);
  return <div>
    <Text variant="body-md/medium" className="settingsPreviewTitle">{t("x5CoXR")}</Text>
    <div className="settingsNameplatePreview" data-empty={!plate} role="img" aria-label={plate ? t("YJig7C", { a11y_text: plate.label }) : t("SZeUdR")}>
      <DMNameplate user={user} active={active} animate />
      <Avatar src={src} size={32} decoration={decoration} aria-hidden />
      <StyledName className="settingsNameplateName" name={name} styles={styles} effects={!guildId} preview animated />
      {tag && <TagLabel tag={tag} />}
    </div>
  </div>;
}
