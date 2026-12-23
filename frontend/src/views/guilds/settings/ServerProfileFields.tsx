import { useId, useRef, type KeyboardEvent } from "react";
import { Button, Popout, Text, TextInput, Tooltip } from "@/components/common";
import { t } from "@/i18n";
import { ImageFileUpIcon, PencilIcon, ReactionIcon, XSmallIcon } from "@/icons";
import { nameToSurrogate, surrogateToName } from "@/markdown/emoji";
import { MAX_TRAIT_LENGTH, type ProfileDraft, type ProfileTrait, type ServerProfile } from "@/stores/actions/serverProfileData";
import { guildDiscoverySplashURL, guildIconURL } from "@/utils/cdn";
import { AccessoryEmoji } from "@/views/chat/accessories/emoji";
import { EmojiPicker } from "@/views/expression/EmojiPicker";
import { ProfileDetails } from "../ProfileDetails";
import { guildAcronym } from "../ordering";

const colors = [
  ["Soul", "#ff1c90", "H7meyD"], ["Volcano", "#e81d1e", "ejPoi6"], ["Marsh", "#e86e1d", "o68s/w"],
  ["Thunder", "#e8c02f", "igtWMD"], ["Rising", "#71368a", "NxSRI/"], ["Zephyr", "#029FFC", "3+9YiW"],
  ["Cascade", "#4fe2ca", "AJuiEs"], ["Earth", "#406601", "0VKIPf"], ["Boulder", "#272727", "iQRq17"],
] as const;

export function profileIcon(id: string, icon: string | null) {
  return icon?.startsWith("data:") ? icon : guildIconURL({ id, icon }, 96, true);
}

export function profileBanner(id: string, hash: string | null) {
  return hash?.startsWith("data:") ? hash : guildDiscoverySplashURL({ id, discovery_splash: hash }, 512);
}

export function ProfileBannerPicker({ color, iconColor, banner, discoverable, disabled, chooseColor, upload }: {
  color: string | null; iconColor: string; banner?: string; discoverable: boolean; disabled: boolean;
  chooseColor(color: string | null): void; upload(file: File): void;
}) {
  const labelId = useId();
  const file = useRef<HTMLInputElement>(null);
  const selected = banner ? colors.length + 1 : colors.findIndex(([, value]) => value.toLowerCase() === color?.toLowerCase()) + 1;
  function focus(event: KeyboardEvent<HTMLDivElement>) {
    const buttons = event.currentTarget.querySelectorAll<HTMLButtonElement>("button");
    const index = Array.prototype.indexOf.call(buttons, event.target);
    let next: number;
    switch (event.key) {
      case "Home": next = 0; break;
      case "End": next = buttons.length - 1; break;
      case "ArrowUp": case "ArrowLeft": next = (index + buttons.length - 1) % buttons.length; break;
      case "ArrowDown": case "ArrowRight": next = (index + 1) % buttons.length; break;
      default: return;
    }
    event.preventDefault();
    buttons[next].focus();
    if (next <= colors.length) buttons[next].click();
  }
  return <div className="serverProfileField">
    <Text id={labelId} variant="body-md/medium" color="text-strong">{t("BSVog8")}</Text>
    <div role="radiogroup" aria-labelledby={labelId} className="serverProfileSwatches" onKeyDown={focus}>
      <Tooltip text={t("W4Nd7Q")}><button type="button" className="wc-focus-ring serverProfileGradient" style={{ color: iconColor }}
        role="radio" tabIndex={selected === 0 ? 0 : -1} disabled={disabled} aria-checked={!banner && color == null}
        aria-label={t("W4Nd7Q")} onClick={() => chooseColor(null)} /></Tooltip>
      {colors.map(([name, value, key], index) => <Tooltip key={name} text={name}>
        <button type="button" className="wc-focus-ring serverProfileGradient" role="radio" style={{ color: value }}
          tabIndex={selected === index + 1 ? 0 : -1} aria-checked={selected === index + 1} disabled={disabled}
          aria-label={t("ijeDN5", { name, color: t(key) })} onClick={() => chooseColor(value)} />
      </Tooltip>)}
      {discoverable && <button type="button" className="wc-focus-ring serverProfileUpload" role="radio" aria-checked={!!banner}
        aria-label={t("3UB9ad")} tabIndex={banner ? 0 : -1} disabled={disabled} onClick={() => file.current?.click()}>
        {banner ? <img alt="" src={banner} /> : <ImageFileUpIcon size="md" />}
        <PencilIcon size="sm" />
      </button>}
    </div>
    {discoverable && <input type="file" ref={file} hidden disabled={disabled} accept=".jpg,.jpeg,.jfif,.png,.gif,.webp,.avif" onChange={(event) => {
      const image = event.currentTarget.files?.[0];
      event.currentTarget.value = "";
      if (image) upload(image);
    }} />}
  </div>;
}

function emojiText({ emoji_id, emoji_name }: ProfileTrait) {
  return !emoji_id && emoji_name ? nameToSurrogate(emoji_name) || emoji_name : emoji_name;
}

export function ProfileTraits({ guildId, traits, disabled, change }: {
  guildId: string; traits: ProfileTrait[]; disabled: boolean; change(traits: ProfileTrait[]): void;
}) {
  function update(position: number, fields: Partial<ProfileTrait>) {
    const next = traits.slice();
    next[position] = { ...traits[position], ...fields };
    change(next);
  }
  return <div className="serverProfileField">
    <Text variant="body-md/medium" color="text-strong">{t("S6JNrh")}</Text>
    <Text variant="body-sm/normal" color="text-subtle">{t("l7Ig5Z")}</Text>
    <div className="serverProfileTraits">{traits.map((trait, position) => {
      const { label, emoji_id, emoji_animated } = trait;
      const name = emojiText(trait);
      const title = t("7WLVEB", { index: position + 1 });
      return <TextInput key={position} value={label} maxLength={MAX_TRAIT_LENGTH} aria-label={title} disabled={disabled}
        onChange={(value) => update(position, { label: value })}
        prefix={<Popout position="bottom" animation="none" renderPopout={({ closePopout }) => (
          <EmojiPicker guildId={guildId} channelId={null} relatedEmoji onClose={closePopout} onSelect={(emoji) => update(position, {
            emoji_id: emoji.id, emoji_name: emoji.id ? emoji.name : surrogateToName(emoji.name) ?? emoji.name, emoji_animated: emoji.animated,
          })} />
        )}>
          <button type="button" className="serverProfileEmoji wc-focus-ring" disabled={disabled} aria-label={t("29e6xo", { index: position + 1 })}>
            {name || emoji_id ? <AccessoryEmoji emoji={{ id: emoji_id ?? null, name: name ?? null, animated: !!emoji_animated }} /> : <ReactionIcon size="sm" />}
          </button>
        </Popout>}
        trailing={(label || name || emoji_id) ? <Button variant="icon-only" size="tiny" icon={XSmallIcon} disabled={disabled}
          aria-label={t("xVq7HE", { label: title })} onClick={() => update(position, { label: "", emoji_id: null, emoji_name: null, emoji_animated: false })} /> : undefined} />;
    })}</div>
  </div>;
}

export function ServerProfilePreview({ profile, draft, icon, iconColor, banner, editIcon }: {
  profile: ServerProfile; draft: ProfileDraft; icon?: string; iconColor: string; banner?: string; editIcon?: () => void;
}) {
  const guild = {
    ...profile, name: draft.name, icon: draft.icon, description: draft.description, approximate_presence_count: profile.online_count,
    game_application_ids: draft.game_application_ids, traits: draft.traits.map((trait) => ({ ...trait, emoji_name: emojiText(trait) })),
  };
  const image = icon ? <img src={icon} alt="" /> : guildAcronym(draft.name);
  return <div className="discovery-profile serverProfilePreview">
    <ProfileDetails guild={guild} collapsed art={<div className="community-art serverProfileGradient" style={{ color: draft.brand_color_primary ?? iconColor }}>
      {banner && <img className="community-cover" src={banner} alt="" />}
      {editIcon ? <button type="button" aria-label={t("r3JdsT")} className="community-icon wc-focus-ring" onClick={editIcon}>
        {image}<PencilIcon size="sm" />
      </button> : <div className="community-icon" aria-hidden>{image}</div>}
    </div>} />
  </div>;
}

export function PrivateProfilePreview({ hidden }: { hidden: boolean }) {
  return <article className="discovery-profile serverProfilePrivate" aria-hidden={hidden}>
    <div className="community-art serverProfileGradient"><div aria-hidden className="community-icon">?</div></div>
    <div className="discovery-profileDetails">
      <h3>{t("wZmueu")}</h3>
      <Text variant="body-sm/normal" color="text-subtle">{t("8mfCqY")}</Text>
    </div>
  </article>;
}
