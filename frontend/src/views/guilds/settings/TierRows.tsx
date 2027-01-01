import type { ReactNode } from "react";
import { Text } from "@/components/common";
import type { Emoji } from "@/discord/types";
import { CheckmarkLargeIcon, CirclePlusIcon } from "@/icons";
import { surrogateToName } from "@/markdown/emoji";
import type { Benefit } from "@/stores/actions/serverCreatorTiersPolicy";
import { getChannel } from "@/stores/channel";
import { AccessoryEmoji } from "@/views/chat/accessories/emoji";
import { benefitChannelName } from "@/views/roleSubscriptions/benefits";
import { SubscribeSparkleIcon } from "@/views/roleSubscriptions/SubscribeSparkleIcon";
import "./tierRows.css";

export const emojiCode = ({ id, name }: Emoji) => id ? `:${name}:` : surrogateToName(name ?? "") ?? name;

export const benefitName = (benefit: Benefit) => benefit.ref_type === 2 ? benefit.name : benefitChannelName(benefit.template ?? getChannel(benefit.ref_id));

export function BenefitMark({ benefit, size }: { benefit: Benefit; size: number }) {
  return benefit.emoji_id || benefit.emoji_name ? <AccessoryEmoji emoji={{ id: benefit.emoji_id ?? null, name: benefit.emoji_name ?? null }} size={size} /> :
    <SubscribeSparkleIcon size="custom" width={size} height={size} color="var(--creator-revenue-locked-channel-icon)" />;
}

export function AddRow({ children, disabled, onClick }: { children: ReactNode; disabled: boolean; onClick(): void }) {
  return <button className="creatorTierAdd wc-focus-ring" type="button" disabled={disabled} onClick={onClick}>
    <CirclePlusIcon size="custom" width={24} height={24} /><Text tag="span" variant="body-md/normal" color="text-strong">{children}</Text></button>;
}

export function TierBadge({ text, draft }: { text: string; draft?: boolean }) {
  return <Text tag="span" variant="body-xs/semibold" color="none" className="creatorTierBadge" data-draft={draft}>{text}</Text>;
}

export function CheckRow({ icon, checked, disabled, onChange, children }: {
  icon: ReactNode; checked: boolean; disabled?: boolean; onChange(checked: boolean): void; children: ReactNode;
}) {
  return <label className="creatorTierCheck" data-disabled={disabled}>
    <span className="creatorTierCheckIcon">{icon}</span>
    <span className="creatorTierText">{children}</span>
    <input type="checkbox" className="hiddenVisually" checked={checked || disabled} disabled={disabled} onChange={(event) => onChange(event.currentTarget.checked)} />
    <span className="creatorTierCheckBox" aria-hidden><CheckmarkLargeIcon size="md" color="var(--white)" /></span>
  </label>;
}
