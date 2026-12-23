import { useId, useRef, useState, type ComponentType, type ReactNode, type RefObject } from "react";
import { Anchor, Button, Popout, Select, Text, TextBadge, Tooltip } from "@/components/common";
import { canStyleTyping, defaultTypingStyle, extraTypingPresets, type TypingEmoji, type TypingStyle } from "@/discord/typingStyle";
import {
  DiceIcon, NitroWheelIcon, PlusLargeIcon, RetryIcon, type IconProps,
  EmojiAngryFaceWithHornsIcon, EmojiColdFaceIcon, EmojiCowboyHatFaceIcon, EmojiCryingFaceIcon,
  EmojiDisguisedFaceIcon, EmojiFaceVomitingIcon, EmojiFaceWithMonocleIcon, EmojiFaceWithSpiralEyesIcon,
  EmojiMeltingFaceIcon, EmojiMoneyMouthFaceIcon, EmojiNerdFaceIcon, EmojiPartyingFaceIcon,
  EmojiSalutingFaceIcon, EmojiSkullIcon, EmojiSmilingFaceWithHornsIcon, EmojiSmilingFaceWithSunglassesIcon,
  EmojiSquintingFaceWithTongueIcon, EmojiUpsideDownFaceIcon, EmojiWoozyFaceIcon, EmojiZanyFaceIcon,
  EmojiRollingOnTheFloorLaughingIcon, EmojiSmilingFaceWithHeartsIcon,
} from "@/icons";
import { t, tx, type MessageKey } from "@/i18n";
import { useTypingStyleDraft } from "@/stores/actions/typingStyle";
import { useExperimentBucket } from "@/stores/experiments";
import { useGuildStore } from "@/stores/guild";
import { typingEmojiPool } from "@/stores/typingEmoji";
import { useCurrentUser } from "@/stores/user";
import { TypingStyleEmoji, TypingStyleRow, typingSuggestionLabels } from "@/views/composer/TypingStyle";
import { EmojiPicker, type PickedEmoji } from "@/views/expression/EmojiPicker";
import { openNitroPurchase } from "@/views/nitroOrbs";
import { hidePersonalInformation, useStreamerMode } from "./streamerMode";
import { Category } from "./ui";
import "./typingStyleEditor.css";

const animationLabels = ["PoWNfe", "gyL/ce", "EgekTm", "8t5EiI"] as const;
const emptySlots = [
  EmojiAngryFaceWithHornsIcon, EmojiColdFaceIcon, EmojiCowboyHatFaceIcon, EmojiCryingFaceIcon,
  EmojiDisguisedFaceIcon, EmojiFaceVomitingIcon, EmojiFaceWithMonocleIcon, EmojiFaceWithSpiralEyesIcon,
  EmojiMeltingFaceIcon, EmojiMoneyMouthFaceIcon, EmojiNerdFaceIcon, EmojiPartyingFaceIcon,
  EmojiSalutingFaceIcon, EmojiSkullIcon, EmojiSmilingFaceWithHornsIcon, EmojiSmilingFaceWithSunglassesIcon,
  EmojiSquintingFaceWithTongueIcon, EmojiUpsideDownFaceIcon, EmojiWoozyFaceIcon, EmojiZanyFaceIcon,
  EmojiRollingOnTheFloorLaughingIcon, EmojiSmilingFaceWithHeartsIcon,
];

function sampleThree<T>(pool: readonly T[]): T[] {
  const swaps = new Map<number, T>();
  const result: T[] = [];
  for (let remaining = pool.length; result.length < 3; remaining--) {
    const index = Math.floor(Math.random() * remaining);
    result.push(swaps.get(index) ?? pool[index]);
    swaps.set(index, swaps.get(remaining - 1) ?? pool[remaining - 1]);
  }
  return result;
}

function EmojiSlot({ index, emoji, placeholder: Placeholder, firstSlot, onSelect }: {
  index: number;
  emoji?: TypingEmoji;
  placeholder: ComponentType<IconProps>;
  firstSlot: RefObject<HTMLButtonElement | null>;
  onSelect(emoji: PickedEmoji): void;
}) {
  const ref = useRef<HTMLButtonElement>(null);
  const button = index === 0 ? firstSlot : ref;
  const name = useGuildStore(({ guilds }) => {
    if (!emoji || "unicode_emoji" in emoji) return emoji?.unicode_emoji;
    for (const guild of guilds.values()) {
      const match = guild.emojis?.find((item) => item.id === emoji.custom_emoji_id);
      if (match) return match.name;
    }
  });
  const label = emoji ? t("lEsZ+N", { slot: index + 1, total: 3, emojiName: name || t("sMOuuS") })
    : t("O0Pe85", { slot: index + 1, total: 3 });
  return <Popout position="bottom" align="right" onRequestClose={() => button.current?.focus({ preventScroll: true })}
    renderPopout={({ closePopout }) => <div className="typingStylePicker" role="dialog" aria-label={t("lPHwuQ")}>
      <EmojiPicker guildId={null} channelId={null} typingIndicator onClose={closePopout} onSelect={onSelect} />
    </div>}>
    <button ref={button} type="button" className="typingStyleSlot wc-focus-ring" aria-label={label} aria-haspopup="dialog">
      {emoji ? <TypingStyleEmoji emoji={emoji} className="typingStyleSlotImage" /> : <Placeholder size="refresh_sm" />}
    </button>
  </Popout>;
}

function StyleControl({ title, description, action, children }: {
  title: string;
  description: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  const titleId = useId();
  const descriptionId = useId();
  return <div className="typingStyleControl" role="group" aria-labelledby={titleId} aria-describedby={descriptionId}>
    <div className="typingStyleControlText">
      <div className="typingStyleControlTitle">
        <Text id={titleId} variant="body-md/medium" color="text-strong">{title}</Text>
        <Tooltip text={t("5AFxuK")}><NitroWheelIcon size="xs" color="var(--icon-strong)" /></Tooltip>
      </div>
      <div><Text tag="span" id={descriptionId} variant="body-sm/normal" color="text-subtle">{description}</Text>{action}</div>
    </div>
    <div className="typingStyleControlInput">{children}</div>
  </div>;
}

function StylePreview({ name, style, entitled, reset, surprise }: {
  name: string;
  style: TypingStyle;
  entitled: boolean;
  reset(): void;
  surprise(): void;
}) {
  const dice = <Tooltip text={t("q4045h")}>
    <Button size="small" variant={entitled ? "icon-only" : "secondary"} icon={DiceIcon} onClick={surprise} />
  </Tooltip>;
  return <div className="typingStylePreview">
    <div className="typingStyleChat">
      <div className="typingStyleIndicator"><TypingStyleRow style={style} name={name} /></div>
      <div className="typingStyleChatInput">
        <div className="typingStyleMockInput" inert>
          <PlusLargeIcon size="refresh_sm" />
          <Text color="text-muted" lineClamp={1}>{t("4c+CAx", { channel: `@${name}` })}</Text>
        </div>
        {entitled && <div className="typingStyleActions">
          <Tooltip text={t("UnIf+S")}><Button variant="icon-only" size="small" icon={RetryIcon} onClick={reset} /></Tooltip>
          {dice}
        </div>}
      </div>
    </div>
    {!entitled && <div className="typingStyleUpsell">
      <Text className="typingStyleUpsellText" variant="body-sm/medium" color="text-strong">{t("2Fj3+5")}</Text>
      <div className="typingStyleActions">
        {dice}
        <Button className="typingStyleNitro" size="small" icon={NitroWheelIcon} onClick={openNitroPurchase}>{t("hIVbiP")}</Button>
      </div>
    </div>}
  </div>;
}

function option(key: MessageKey, index: number) {
  return { value: String(index), label: t(key) };
}

export function TypingStyleEditor() {
  const user = useCurrentUser();
  const hideInfo = useStreamerMode(hidePersonalInformation);
  const { style, change, failed } = useTypingStyleDraft();
  const presetCount = useExperimentBucket(extraTypingPresets) === 1 ? typingSuggestionLabels.length : 8;
  const firstSlot = useRef<HTMLButtonElement>(null);
  const [placeholders] = useState(() => sampleThree(emptySlots));
  if (!user) return null;

  const name = user.global_name || (hideInfo ? t("FDIKss") : user.username);
  const entitled = canStyleTyping(user);
  const filled = style.emojis.length === 3;
  const suggestions = [];
  for (let i = 0; i < typingSuggestionLabels.length; i++) {
    if (i < presetCount || i === style.typing_suggestion) suggestions.push(option(typingSuggestionLabels[i], i));
  }

  function select(index: number, picked: PickedEmoji) {
    const emoji: TypingEmoji = picked.id == null ? { unicode_emoji: picked.name }
      : { custom_emoji_id: picked.id, animated: picked.animated };
    const emojis = placeholders.map((_, slot) => slot === index ? emoji : style.emojis[slot] ?? emoji);
    change({ ...style, emojis });
  }

  function resetEmojis() {
    change({ ...style, emojis: [], animation: 0 });
    firstSlot.current?.focus();
  }

  function surprise() {
    change({
      emojis: sampleThree(typingEmojiPool()),
      typing_suggestion: Math.floor(Math.random() * presetCount),
      animation: 1 + Math.floor(Math.random() * 3),
    });
  }

  const animationTitle = t("iVKTbA");
  const textTitle = t("yFm1cC");
  return <Category id="typing-indicator" title={t("pT+BVM")} badge={<TextBadge>{t("oW0eUd")}</TextBadge>}
    subtitle={tx("k6c2yP", {
      helpCenterUrl: "https://support.discord.com/hc/articles/42962943077271",
      $link: (children, key, href) => <Anchor key={key} href={href}>{children}</Anchor>,
    })}>
    <div className="typingStyleEditor">
      <div className="typingStylePreviewSection">
        <Text variant="body-md/medium" color="text-strong">{t("SKNnqq")}</Text>
        <StylePreview name={name} style={style} entitled={entitled} reset={() => change(defaultTypingStyle)} surprise={surprise} />
        {failed && <Text variant="body-sm/normal" color="text-feedback-critical" role="alert">{t("84MExs")}</Text>}
      </div>
      <StyleControl title={t("l8CZ7+")} description={t("DZ5my8")} action={filled &&
        <button type="button" className="typingStyleReset anchor anchorUnderlineOnHover body-sm/normal wc-focus-ring" aria-label={t("2TomgB")} onClick={resetEmojis}>{t("UnIf+S")}</button>}>
        {placeholders.map((icon, index) => <EmojiSlot key={index} index={index} firstSlot={firstSlot}
          emoji={style.emojis[index]} placeholder={icon} onSelect={(picked) => select(index, picked)} />)}
      </StyleControl>
      <StyleControl title={animationTitle} description={t("SpKoKG")}>
        <Select aria-label={animationTitle} options={animationLabels.map(option)} value={String(style.animation)} disabled={!filled}
          fullWidth onChange={(value) => change({ ...style, animation: Number(value) })} />
      </StyleControl>
      <StyleControl title={textTitle} description={t("aNEBmV")}>
        <Select aria-label={textTitle} options={suggestions} value={String(style.typing_suggestion)}
          fullWidth onChange={(value) => change({ ...style, typing_suggestion: Number(value) })} />
      </StyleControl>
    </div>
  </Category>;
}
