import { useState, type CSSProperties, type ReactNode } from "react";
import { Avatar, Text, TextInput } from "@/components/common";
import { standardBadges } from "@/discord/serverTag";
import { t } from "@/i18n";
import { LinkIcon } from "@/icons";
import { TagBadge } from "@/icons/TagBadge";
import { proxied } from "@/platform/native";
import { roleGradientCSS } from "@/utils/colors";
import { boostSKUs } from "./model";

const gradients = [
  ["#aa3b3b", "#ff4848"], ["#d4843d", "#ffde90"], ["#369876", "#71ff9e"], ["#4cadd0", "#b2f9ff"], ["#9e6bff", "#9fc1ff"], ["#ff5dd6", "#ff9cbf"],
  ["#907575", "#ffcec6"], ["#9b8666", "#ffe1b4"], ["#749472", "#b3e1b9"], ["#8799ae", "#f1f7ff"], ["#826bc2", "#b7a7f1"], ["#965f7f", "#ffaadc"],
] as const;

function SampleMessage({ avatar, name, style, children }: { avatar: string; name: string; style: CSSProperties; children?: ReactNode }) {
  return <div className="boostSample">
    <Avatar size={40} src={proxied(`https://discord.com/assets/${avatar}.png`)} aria-hidden />
    <div>
      <div><Text tag="span" variant="body-md/medium" color="none" style={style}>{name}</Text>{children}</div>
      <Text variant="body-md/normal">{t("6OSasb")}</Text>
    </div>
  </div>;
}

function RoleStyleExample() {
  const [selected, setSelected] = useState(4);
  const [primaryColor, secondaryColor] = gradients[selected];
  return <div className="boostExampleBody">
    <SampleMessage avatar="63ba020bd94f5aa7" name="Cherry" style={{ background: roleGradientCSS({ primaryColor, secondaryColor, tertiaryColor: null }), backgroundClip: "text", color: "transparent" }} />
    <div className="boostSwatches" role="group" aria-label={t("XpWmJz")}>{gradients.map(([start, end], index) => <button key={start} type="button" className="wc-focus-ring"
      aria-label={`${start}, ${end}`} aria-pressed={index === selected} style={{ background: `linear-gradient(180deg, ${start}, ${end})` }} onClick={() => setSelected(index)} />)}</div>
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
