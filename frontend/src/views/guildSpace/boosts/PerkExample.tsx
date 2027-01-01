import { useState, type CSSProperties, type ReactNode } from "react";
import { Avatar, Text, TextInput } from "@/components/common";
import { standardBadges } from "@/discord/serverTag";
import type { RoleColors } from "@/discord/types";
import { t } from "@/i18n";
import { LinkIcon } from "@/icons";
import { TagBadge } from "@/icons/TagBadge";
import { proxied } from "@/platform/native";
import { GradientPicker, gradients, SampleAuthor } from "@/views/guilds/settings/GradientPicker";
import { boostSKUs } from "./model";

function SampleMessage({ avatar, name, style, children }: { avatar: string; name: ReactNode; style?: CSSProperties; children?: ReactNode }) {
  return <div className="boostSample">
    <Avatar size={40} src={proxied(`https://discord.com/assets/${avatar}.png`)} aria-hidden />
    <div>
      <div><Text tag="span" variant="body-md/medium" color="none" style={style}>{name}</Text>{children}</div>
      <Text variant="body-md/normal">{t("6OSasb")}</Text>
    </div>
  </div>;
}

function RoleStyleExample() {
  const [colors, setColors] = useState<RoleColors>(() => {
    const [, primary_color, secondary_color] = gradients[Math.floor(Math.random() * gradients.length)];
    return { primary_color, secondary_color, tertiary_color: null };
  });
  return <div className="boostExampleBody">
    <SampleMessage avatar="63ba020bd94f5aa7" name={<SampleAuthor colors={colors} name="Cherry" />} />
    <GradientPicker colors={colors} disabled={false} position="bottom" onChange={setColors} />
  </div>;
}

function TagExample() {
  const [badge, setBadge] = useState(standardBadges[0]);
  return <div className="boostExampleBody">
    <SampleMessage avatar="078dd9c18a53308b" name="Roka" style={{ color: "var(--brand-400)" }}>
      <span className="boostSampleTag"><TagBadge badge={badge} size={12} /><Text tag="span" variant="body-xs/semibold">GGEZ</Text></span></SampleMessage>
    <div className="boostSwatches" role="group" aria-label={t("pb7lpK")}>{standardBadges.slice(0, 10).map((id, index) => <button key={id} type="button" className="boostBadge wc-focus-ring"
      aria-label={`${t("pb7lpK")} ${index + 1}`} aria-pressed={id === badge} onClick={() => setBadge(id)}><TagBadge badge={id} size={32} /></button>)}</div>
  </div>;
}

function VanityExample() {
  const [code, setCode] = useState("");
  return <div className="boostExampleBody">
    <div className="boostSample" aria-hidden><LinkIcon size="sm" color="var(--icon-muted)" />
      <Text tag="span" variant="body-sm/medium" color="text-muted">discord.gg/<Text tag="span" variant="body-sm/medium" color="text-link">{code || "wumpus"}</Text></Text></div>
    <TextInput autoFocus aria-label={t("5XZKy/")} value={code} maxLength={25} placeholder="wumpus" onChange={(value) => setCode(value.replaceAll(/[^\w-]/g, ""))} />
    <Text variant="body-xs/normal" color="text-muted" className="boostExampleNote">{t("u5iNbz")}</Text>
  </div>;
}

export function perkExample(skuId: string): ReactNode {
  if (skuId === boostSKUs.roleStyles) return <RoleStyleExample />;
  if (skuId === boostSKUs.tag) return <TagExample />;
  return skuId === boostSKUs.vanity ? <VanityExample /> : undefined;
}
