import { useEffect, useState } from "react";
import { Avatar, Button, Popout, Text, TextArea, TextButton } from "@/components/common";
import { useReducedMotion } from "@/components/common/useReducedMotion";
import type { SoundboardSound, User } from "@/discord/types";
import { t } from "@/i18n";
import { BoostGemIcon, GiftIcon, NitroWheelIcon, PlayIcon, PlusSmallIcon, ReactionIcon, ScreenArrowIcon, SoundboardIcon, StopIcon, SuperReactionIcon, UploadIcon, UserSquareIcon } from "@/icons";
import { getFriendNickname } from "@/stores/relationship";
import { userAvatarURL } from "@/utils";
import { loadCatalog } from "@/views/audio/soundLibrary";
import { useSoundPreview } from "@/views/audio/soundPreview";
import { AccessoryEmoji } from "@/views/chat/accessories/emoji";
import { EmojiPicker } from "@/views/expression";
import { StickerAnimation } from "@/views/expression/StickerImage";
import type { Effects } from "@/views/gameProfile/commerce/data";
import { nitroSKU } from "@/views/nitroOrbs/checkout";
import { billingMoney } from "../data";
import { giftStyles } from "./giftImages";
import type { GiftPlan, GiftSKU, Wrapping } from "./giftSale";
import globe from "./art/1.json?url";
import box from "./art/2.json?url";
import cup from "./art/3.json?url";
import standard from "./art/4.json?url";
import cake from "./art/5.json?url";
import chest from "./art/6.json?url";
import coffee from "./art/7.json?url";
import wumpus from "./art/0793a123535de37d.svg";

const nitro = [[UploadIcon, "3BtVbk"], [ReactionIcon, "KjrZ8Z"], [SuperReactionIcon, "taMwg/"], [ScreenArrowIcon, "W180bY"],
  [BoostGemIcon, "cdfuUU"], [UserSquareIcon, "CNIZfy"]] as const;
const basic = [[UploadIcon, "Zs49/V"], [ReactionIcon, "KjrZ8Z"], [SuperReactionIcon, "taMwg/"], [NitroWheelIcon, "8ukxAW"]] as const;
export const giftTier = (sku: GiftSKU) => t(sku === nitroSKU ? "lG6a5x" : "t9uG/o");
export const giftDuration = (plan: GiftPlan) => plan.months === 12 ? t("IfYQVC", { years: 1 }) : t("erUSmA", { months: plan.months });
export function GiftTier({ plans, onSelect }: { plans: GiftPlan[]; onSelect(): void }) {
  const primary = plans[0].sku === nitroSKU;
  const year = plans.find((plan) => plan.months === 12), month = plans.find((plan) => plan.months === 1);
  return <section className={`giftTier ${primary ? "giftPremium" : "giftBasic"}`}>
    {primary && <><span className="giftPopular">{t("6bEcYr")}</span><img src={wumpus} alt="" /></>}
    <h3>{giftTier(plans[0].sku)}</h3>
    <div className="giftPlanPrices">
      {year && <strong>{t("rS8FA+", { price: billingMoney(year.amount, year.currency) })}</strong>}
      {month && <span>{t("AbOLNu", { price: billingMoney(month.amount, month.currency) })}</span>}
    </div>
    <ul>{(primary ? nitro : basic).map(([Icon, key]) => <li key={key}><Icon width={20} height={20} aria-hidden />{t(key)}</li>)}</ul>
    <Button variant="overlay-primary" onClick={onSelect} aria-label={`${t("3E5hXj")} - ${giftTier(plans[0].sku)}`}>{t("3E5hXj")}</Button>
  </section>;
}

export function GiftTo({ user, sent }: { user: User; sent: boolean }) {
  const recipientDisplayName = getFriendNickname(user.id) ?? user.global_name ?? user.username;
  return <div className="nitroGiftTo"><Avatar src={userAvatarURL(user)} size={32} aria-hidden />
    <span>{sent ? recipientDisplayName : t("xHzRub", { recipientDisplayName })}</span>
    <small>@{user.username}</small></div>;
}

const art = [globe, box, cup, standard, cake, chest, coffee];
export function GiftArt({ style, selected, size = 88 }: { style: number; selected: boolean; size?: number }) {
  const reduced = useReducedMotion();
  const [failed, setFailed] = useState(false);
  return failed || !art[style - 1] ? <GiftIcon width={size / 2} height={size / 2} /> : <StickerAnimation key={style} src={art[style - 1]}
    size={size} play={!reduced && selected} onError={() => setFailed(true)} />;
}

function GiftSounds({ value, choose }: { value?: string; choose(id?: string): void }) {
  const [sounds, setSounds] = useState<SoundboardSound[]>();
  const [failed, setFailed] = useState(false);
  const preview = useSoundPreview();
  useEffect(() => {
    let mounted = true;
    void loadCatalog().then(({ default_sounds }) => {
      if (mounted) setSounds(default_sounds.filter((sound) => sound.available !== false));
    }, () => { if (mounted) setFailed(true); });
    return () => { mounted = false; };
  }, []);
  if (failed || sounds?.length === 0) return null;
  const chosen = sounds?.find((sound) => sound.sound_id === value);
  if (chosen) return <Button variant="secondary" size="small" icon={SoundboardIcon} aria-label={`${t("N86XcP")}, ${chosen.name}`}
    onClick={() => choose()}>{chosen.name}</Button>;
  return <Popout position="bottom" align="left" onRequestClose={preview.stop} renderPopout={({ closePopout }) =>
    <GiftSoundPicker sounds={sounds ?? []} preview={preview} add={(id) => { preview.stop(); choose(id); closePopout(); }} />}>
    <Button size="small" variant="secondary" icon={SoundboardIcon} disabled={!sounds}>{t("aThJz8")}</Button>
  </Popout>;
}

function GiftSoundPicker({ sounds, preview, add }: { sounds: SoundboardSound[]; preview: ReturnType<typeof useSoundPreview>; add(id: string): void }) {
  return <section className="giftSoundPicker" aria-label={t("aThJz8")}>
    <Text variant="body-md/semibold">{t("aThJz8")}</Text>
    <Text variant="body-sm/normal">{t("stGFA3")}</Text>
    {preview.error && <Text role="alert" variant="body-sm/normal" color="text-feedback-critical">{t("6w+Dyr")}</Text>}
    <ul>{sounds.map((sound) => {
      const emoji = sound.emoji_name ? { id: sound.emoji_id ?? null, name: sound.emoji_name } : undefined;
      return <li key={sound.sound_id}>
        <button type="button" className="wc-focus-ring" aria-label={`${t("QqqXLY")} ${sound.name}`} onClick={() => add(sound.sound_id)}>
          {emoji && <AccessoryEmoji emoji={emoji} />}
          <span className="giftSoundName">{sound.name}</span>
          <span className="giftSoundAdd" aria-hidden><PlusSmallIcon size="sm" />{t("QqqXLY")}</span>
        </button>
        <Button size="tiny" variant="icon-only" icon={preview.playing === sound.sound_id ? StopIcon : PlayIcon}
          aria-label={t("/8fYO5", { emojiName: emoji?.name ?? "", soundName: sound.name })}
          onClick={() => preview.toggle({ id: sound.sound_id, volume: sound.volume })} />
      </li>;
    })}</ul>
  </section>;
}

export function GiftEffects({ channelId, value: { emoji, soundId }, change }: { channelId?: string; value: Effects; change(value: Effects): void }) {
  return <div className="giftEffects">
    {emoji ? <Button variant="secondary" aria-label={t("IhMxgu")} onClick={() => change({ soundId, emoji: undefined })}>
      <AccessoryEmoji emoji={{ ...emoji, id: emoji.id ?? null }} />{t("IhMxgu")}</Button> :
      <Popout position="top" animation="none" spacing={4} renderPopout={({ closePopout }) => <EmojiPicker gift guildId={undefined} channelId={channelId}
        onSelect={(item) => { change({ soundId, emoji: { id: item.id ?? undefined, name: item.name } }); closePopout(); }} onClose={closePopout} />}>
        <Button size="small" icon={ReactionIcon} variant="secondary">{t("Hl2Ige")}</Button>
      </Popout>}
    <GiftSounds value={soundId} choose={(soundId) => change({ emoji, soundId })} />
  </div>;
}

export function GiftOptions({ plans, selected, select, channelId, recipient, value, change, busy }: {
  plans: GiftPlan[]; selected: GiftPlan; select(plan: GiftPlan): void; channelId?: string; recipient?: User;
  value: Wrapping; change(value: Wrapping): void; busy: boolean;
}) {
  const [note, setNote] = useState(value.message ?? t("ZkOo1U"));
  const { style } = value;
  return <fieldset className="giftOptions" disabled={busy}>
    {!recipient && <Text variant="body-md/medium" className="giftNoRecipient"><GiftIcon size="sm" aria-hidden />{t("DrgnS+")}</Text>}
    <div className="giftPlanList" role="radiogroup" aria-label={t("u95Dt4")}>
      {plans.map((plan) => <label key={plan.id} className={plan.id === selected.id ? "chosen" : ""}>
        <input type="radio" name="nitroGiftPlan" value={plan.id} checked={plan.id === selected.id} onChange={() => select(plan)} />
        <strong>{giftDuration(plan)}</strong><span>{billingMoney(plan.amount, plan.currency)}</span>
      </label>)}
    </div>
    <Text variant="body-sm/normal" color="text-muted">{t("ori2Jm", { currencyAmount: billingMoney(selected.amount, selected.currency) })}</Text>
    <div>{recipient ? t("GHZfIJ") : t("v54NrN")}</div>
    <div className="giftWrapList">{giftStyles.map((id, i) => <button key={id} type="button" className="wc-focus-ring" aria-pressed={style === id}
      aria-label={`${t("Rx4DRy")} ${i + 1}`} onClick={() => change({ ...value, style: id })}>
      <GiftArt style={id} selected={style === id} />
    </button>)}</div>
    {recipient && <>
      <GiftEffects channelId={channelId} value={value} change={(effects) => change({ ...value, ...effects })} />
      {value.message !== undefined && <TextArea rows={2} maxLength={190} showCharacterCount value={value.message} label={t("B3miE8")}
        onChange={(message) => { setNote(message); change({ ...value, message }); }} />}
      <TextButton variant={value.message === undefined ? "primary" : "critical"} onClick={() => change({ ...value, message: value.message === undefined ? note : undefined })}>
        {t(value.message === undefined ? "RoS6FI" : "MhoLHy")}</TextButton>
    </>}
  </fieldset>;
}
