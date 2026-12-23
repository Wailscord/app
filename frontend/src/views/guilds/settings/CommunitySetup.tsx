import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Button, Checkbox, Heading, Modal, Text, Tooltip } from "@/components/common";
import type { Guild } from "@/discord/types";
import { t, tx } from "@/i18n";
import { AnalyticsIcon, CircleCheckIcon, CircleInformationIcon } from "@/icons";
import { contentLink } from "@/markdown/links";
import { proxied } from "@/platform/native";
import { riskyPermissions } from "@/stores/actions/rolePolicy";
import { getRoleRisks } from "@/stores/actions/roles";
import { enableCommunity } from "@/stores/actions/serverCommunity";
import { canEditServerProfile } from "@/stores/actions/serverEditor";
import { useAccess } from "@/stores/channelAccess";
import { assetURL } from "@/utils/cdn";
import { Permissions as P } from "@/utils/permissions";
import { SelectSetting } from "@/views/settings/ui";
import { permissionLabel } from "../permissionLabels";
import { useSettingsPermissions } from "./access";
import { useCommunityChannels } from "./communityChannels";
import type { ServerEditorProps } from "./ServerEditor";

const typesOfGuilds = "https://support.discord.com/hc/articles/14078261239831";
const $link = (children: ReactNode, key: string, href?: string) => <a key={key} {...contentLink(href)}>{children}</a>;
const featureHook = (children: ReactNode, key: string) => <strong key={key}>{children}</strong>;

function Requirement({ title, children }: { title: ReactNode; children: ReactNode }) {
  return <div className="communityRequirement"><CircleCheckIcon color="var(--icon-feedback-positive)" size="sm" />
    <div><Text>{title}</Text><Text variant="body-xs/normal" color="text-subtle">{children}</Text></div></div>;
}

function DefaultPermissions({ enabled, visible }: { enabled: bigint; visible: bigint }) {
  const list = (mask: bigint) => <ul>{riskyPermissions.map((key) => mask & P[key] ? <li key={key}>
    {key === "MENTION_EVERYONE" ? t("yCpsQw") : key === "CREATE_GUILD_EXPRESSIONS" ? t("vo2LdY") :
      key === "MANAGE_GUILD_EXPRESSIONS" ? t("cmp2W6") : permissionLabel(key)}
  </li> : null)}</ul>;
  return <div className="communityDefaults">
    <Text variant="body-sm/semibold">{t("xU8RDk")}</Text>{list(enabled)}
    <Text variant="body-sm/semibold">{t("Yo5qlq")}</Text>{list(visible & ~enabled)}
  </div>;
}

const steps = {
  intro: ["ElKTeb", "LhlgY9"], safety: ["QrjLYl", "JFfins"], basics: ["YtXpEh", "PDTjLN"],
  defaults: ["EzGuSr", "JFfins"], rules: ["Pj/s/a", "XGl4ba"],
} as const;

function Wizard({ guild, close }: { guild: Guild; close: () => void }) {
  const [{ original, risks }] = useState(() => ({ original: guild, risks: getRoleRisks(guild.id) }));
  const [index, setIndex] = useState(0);
  const [rules, setRules] = useState<string | null>("1");
  const [updates, setUpdates] = useState(original.public_updates_channel_id ?? null);
  const [accepted, setAccepted] = useState(false);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const mounted = useRef(false);
  useLayoutEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const channels = useCommunityChannels(guild.id);
  const options = [{ value: "", label: t("PoWNfe") }, { value: "1", label: t("Cla0re") }, ...channels];
  const sequence: (keyof typeof steps)[] = ["intro"];
  const verify = !original.verification_level, filter = original.explicit_content_filter !== 2;
  const mentions = original.default_message_notifications !== 1;
  if (verify || filter) sequence.push("safety");
  sequence.push("basics");
  if (mentions || risks?.enabled) sequence.push("defaults");
  sequence.push("rules");
  const step = sequence[index];
  const [title, next] = steps[step];
  const bodyRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => { bodyRef.current?.scrollTo({ top: 0 }); }, [step]);
  async function advance() {
    if (saving || !risks) return;
    if (step !== "rules") { setIndex(index + 1); return; }
    if (!accepted) return;
    setSaving(true);
    setError("");
    try {
      await enableCommunity(original, { rules, updates, accepted, reviewed: risks.enabled }, () => mounted.current);
      if (mounted.current) close();
    } catch {
      if (mounted.current) { setSaving(false); setError(t("iLdiqY")); }
    }
  }
  return <Modal title={t(title)} subtitle={step === "intro" ? t("CwC/ll") : step === "safety" ? t("i1STwu") : step === "basics" ? t("J/fYR8") : undefined}
    bodyRef={bodyRef} className="communityWizard" onClose={close} onClosing={() => saving ? false : undefined} footer={<>
      <Button variant="secondary" disabled={saving} onClick={() => { if (index) { setIndex(index - 1); setError(""); } else close(); }}>{t(index ? "13/7kX" : "ETE/oC")}</Button>
      <Button submitting={saving} disabled={!risks || step === "rules" && !accepted} onClick={() => void advance()}>{t(next)}</Button>
    </>}>
    <div className="communitySteps">
      {index > 0 && <progress aria-label={t(title)} value={index} max={sequence.length} />}
      {step === "intro" && <img alt="" src={proxied("https://cdn.discordapp.com/assets/content/3956ff6cb15230c8f21653fee2a8cea719aebeb9dceda42ac326d0e4bccff159.svg")} />}
      {step === "safety" && <>
        {verify && <Requirement title={t("rkA56+")}>{t("fHiGA0")}</Requirement>}
        {filter && <Requirement title={t("COu4bk")}>{t("b0MaDV")}</Requirement>}
      </>}
      {step === "basics" && <>
        <SelectSetting title={t("dYrhCO")} subtitle={t("+Af+Vw")} value={rules ?? ""} options={options} onChange={(id) => setRules(id || null)} />
        <SelectSetting title={t("vAyDGU")} subtitle={`${t("ZFeonu")} ${t("zdWNET")}${!updates && !guild.safety_alerts_channel_id ? " " + t("0H6Cdy") : ""}`}
          value={updates ?? ""} options={options} onChange={(id) => setUpdates(id || null)} />
      </>}
      {step === "defaults" && <>
        {mentions && <Requirement title={t("uPYswy")}>{t("pf6ptp")}</Requirement>}
        {!!risks?.enabled && <><Requirement title={tx("IYQeOA", {})}>{t("+Iyaif")}</Requirement><DefaultPermissions {...risks} /></>}
      </>}
      {step === "rules" && <><div><Text variant="body-md/semibold">{t("k+b2Cf")}</Text>
        <Text variant="body-sm/normal" color="text-subtle">{tx("BwbW/Q", { typesOfGuilds, communityGuidelines: "https://support.discord.com/hc/articles/360035969312", $link })}</Text></div>
        <Checkbox disabled={saving} checked={accepted} onChange={setAccepted}>{t("9AG3wI")}</Checkbox></>}
      {(error || !risks) && <Text role="alert" color="text-feedback-critical">{error || t("RW4lJz")}</Text>}
    </div>
  </Modal>;
}

const examples: { icon: string; name: string; x: number; y: number; faded?: boolean; right?: boolean }[] = [
  { icon: "5e70ed2051446035.png", name: "Pokemon GO Paris", x: -230, y: -100 },
  { icon: "e2305dd90ed2d773.png", name: "Python", x: -180, y: -100, faded: true, right: true },
  { icon: "9cd9755971463bde.png", name: "Learn Latin", x: -280, y: -30, faded: true },
  { icon: "302a27a2e5cc3fb6.svg", name: "r/leagueoflegends", x: -320, y: -30, right: true },
  { icon: "0923b872f4cfee13.png", name: "Sneaker Fans", x: -250, y: 40 },
  { icon: "3e2d34d476b5a17c.png", name: "Hogwarts School", x: -270, y: 40, faded: true, right: true },
];

export function CommunitySetupPage({ guild, busy }: ServerEditorProps) {
  const [open, setOpen] = useState(false);
  const admin = !!(useSettingsPermissions(guild) & P.ADMINISTRATOR);
  const allowed = useAccess(() => canEditServerProfile(guild.id));
  return <section className="communityStart">
    <div className="communityGraphic">
      <div role="group" aria-label={t("JsBPb8")}>{examples.map(({ icon, name, x, y, faded, right }) => <div key={name} className="communityExample" data-faded={faded}
        style={{ top: `calc(50% + ${y}px)`, [right ? "right" : "left"]: `calc(50% + ${x}px)` }}><img alt="" width={24} height={24} src={assetURL(icon)} />
        <Text tag="span" variant="body-xs/semibold" color="text-strong">{name}</Text></div>)}</div>
      <img alt="" width={256} src={assetURL("fc0ec9c0404d2552.svg")} /></div>
    <Heading variant="heading-xl/semibold">{t("M/gBcA")}</Heading>
    <Text>{tx("52EgsM", { helpdeskArticle: typesOfGuilds, $link })}</Text>
    <Tooltip text={admin ? null : t("pjG+T3")}><span><Button disabled={!admin || !allowed || busy} onClick={() => setOpen(true)}>{t("ElKTeb")}</Button></span></Tooltip>
    <hr />
    <div><Text variant="body-sm/normal">{t("OzLWLE")}</Text>
      <Text variant="body-sm/normal">{tx("rjhrqC", { helpdeskArticle: "https://support.discord.com/hc/articles/360047132851", $link })}</Text></div>
    <div className="communityBenefits">
      <section><AnalyticsIcon color="var(--icon-feedback-positive)" /><Heading variant="heading-md/semibold">{t("oVQF2y")}</Heading>
        <Text variant="body-sm/normal">{tx("A6G7ak", { featureHook })}</Text></section>
      <section><AnalyticsIcon color="var(--brand-400)" /><Heading variant="heading-md/semibold">{t("0rJl9y")}</Heading>
        <Text variant="body-sm/normal">{tx("XsCNky", { featureHook, infoHook: (_, key) => <Tooltip key={key} text={t("kPJlTh")}>
          <span tabIndex={0} role="img" aria-label={t("kPJlTh")}><CircleInformationIcon size="xs" /></span></Tooltip> })}</Text></section>
      <section><CircleInformationIcon /><Heading variant="heading-md/semibold">{t("W2kLJC")}</Heading><Text variant="body-sm/normal">{t("hyNkHz")}</Text></section>
    </div>
    {open && allowed && admin && <Wizard guild={guild} close={() => setOpen(false)} />}
  </section>;
}
