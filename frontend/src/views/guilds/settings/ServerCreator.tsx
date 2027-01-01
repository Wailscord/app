import { useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Button, ConfirmModal, Heading, Spinner, TabBar, Text, Tooltip } from "@/components/common";
import { InlineNotice } from "@/components/common/InlineNotice";
import type { Guild } from "@/discord/types";
import { t, tx, type MessageKey } from "@/i18n";
import { useShopRequest } from "@/screens/AppShell/useShopRequest";
import { previewShop } from "@/stores/actions/rolePreview";
import type { CreatorData, CreatorPanelProps, CreatorSection } from "@/stores/actions/serverCreator";
import { useCreatorAccess, type CreatorAccess } from "@/stores/actions/serverCreatorAccess";
import { creatorSession, loadCreatorData, shopPreview } from "@/stores/actions/serverCreatorData";
import { creatorTeamsUrl } from "@/stores/actions/serverCreatorPayments";
import { getRole } from "@/stores/guild";
import { tiersComplete, useTierDrafts } from "@/stores/tierDrafts";
import { SetupProgress, SetupStep, SetupToggle } from "./SetupSteps";
import ServerCreatorBasic from "./ServerCreatorBasic";
import ServerCreatorEmoji from "./ServerCreatorEmoji";
import { CreatorEnrollment, CreatorNotices, creatorPolicyURL } from "./ServerCreatorEnrollment";
import ServerCreatorPayments from "./ServerCreatorPayments";
import ServerCreatorProducts from "./ServerCreatorProducts";
import ServerCreatorTiers from "./ServerCreatorTiers";
import "./serverCreator.css";

export interface CreatorProps {
  guild: Guild;
  root: CreatorSection;
  section: string;
  busy: boolean;
  close(): void;
  navigate(destination: string): void;
  onState: CreatorPanelProps["onState"];
}

type View = CreatorProps & { access: CreatorAccess };
type Tab = "basic" | "tiers" | "emoji" | "payment" | "products";
const subscriptions: [Tab, MessageKey][] = [["basic", "/CfKoD"], ["tiers", "pXbGYc"], ["emoji", "XBkDoA"], ["payment", "p2Rsdl"]];
const products: [Tab, MessageKey][] = [["basic", "w27QAR"], ["products", "wlZ1mh"], ["payment", "YBrFe6"]];

function Checklist({ guild, data, ready }: { guild: Guild; data: CreatorData; ready: boolean }) {
  const [collapsed, setCollapsed] = useState(false);
  const tiers = data.groups.flatMap((group) => group.subscription_listings).filter((row) => !row.soft_deleted && !row.archived);
  const groups: [MessageKey, [MessageKey, boolean][]][] = [
    ["p2Rsdl", [["zbO7fU", ready]]],
    ["/CfKoD", [["zvuI3S", true], ["cVcEYK", !!data.settings.description], ["88XnXE", !!data.settings.cover_image_asset]]],
    ["pXbGYc", [["pCxWKL", tiers.some((tier) => !!tier.subscription_plans[0] && !!tier.image_asset && tier.description != null && tier.name != null)],
      ["+amv5Z", tiers.some((tier) => !!getRole(guild.id, tier.role_id)?.color)], ["/P03C6", tiers.some((tier) => !!tier.role_benefits.benefits.length)]]],
  ];
  const items = groups.flatMap(([, rows]) => rows);
  const completed = items.filter(([, done]) => done).length, unfinished = completed < items.length;
  return <aside className="creatorChecklist">
    <SetupToggle title={t("2Xbd/G")} collapsed={collapsed} onToggle={() => setCollapsed(!collapsed)} />
    {unfinished && <SetupProgress label={t("2Xbd/G")} max={items.length} value={completed} color="var(--creator-revenue-progress-bar)" />}
    {!collapsed && <>
      {unfinished && groups.map(([title, rows]) => <section key={title}>
        <Text tag="h3" variant="body-md/medium" color="text-strong">{t(title)}</Text>
        <ul className="setupSteps">{rows.map(([key, done]) => <SetupStep key={key} done={done}>{t(key)}</SetupStep>)}</ul>
      </section>)}
      <section><Text tag="h3" variant="body-md/medium" color="text-strong">{t("FO0AIS")}</Text>
        <Text>{tx("CgyVP+", { mustReadArticlesUrl: "https://discord.com/creators/5-must-read-articles-for-beginners" })}</Text>
        <Text>{tx("wfTzye", { creatorToAdmin101Url: "https://discord.com/creators/creator-to-server-admin-101" })}</Text>
        <Text>{tx("IpGL+4", { creatorToAdmin201Url: "https://discord.com/creators/creator-to-server-admin-201" })}</Text>
      </section>
    </>}
  </aside>;
}

function useCreatorSession({ guild, root, access }: View) {
  const mounted = useRef(false);
  useLayoutEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  return useMemo(() => creatorSession(guild.id, root, access, () => mounted.current), [guild.id, root, access]);
}

function Panel({ view, tab, data, update, reload, onState, manageEmoji }: {
  view: View; tab: Tab; data: CreatorData;
} & Pick<CreatorPanelProps, "update" | "reload" | "onState" | "manageEmoji">) {
  const session = useCreatorSession(view);
  const props: CreatorPanelProps = { ...data, guild: view.guild, section: view.root, session, busy: view.busy,
    readOnly: view.access.readOnly, onState, update, reload, manageEmoji };
  switch (tab) {
    case "basic": return <ServerCreatorBasic {...props} />;
    case "products": return <ServerCreatorProducts {...props} />;
    case "payment": return <ServerCreatorPayments {...props} />;
    case "emoji": return <ServerCreatorEmoji {...props} />;
    case "tiers": return <ServerCreatorTiers {...props} openTemplate={view.section === "subscriptions-template"} />;
  }
}

function Editor({ view, initial, reload }: { view: View; initial: CreatorData; reload(): void }) {
  const { root, guild, access, onState, close } = view;
  const session = useCreatorSession(view);
  const [data, setData] = useState(initial);
  const update = useCallback((patch: Partial<CreatorData>) => setData((value) => ({ ...value, ...patch })), []);
  const ready = !!data.application && guild.features.includes("ROLE_SUBSCRIPTIONS_ENABLED");
  const [tab, select] = useState<Tab>(root === "promo" ? "basic" : !ready ? "payment" : root === "products" ? "products"
    : view.section === "subscriptions-emoji" ? "emoji" : "tiers");
  const [confirm, setConfirm] = useState<Tab>();
  const [editor, setEditor] = useState({ dirty: false, busy: false });
  const [previewing, setPreviewing] = useState(false);
  const [failed, setFailed] = useState(false);
  const busy = view.busy || editor.busy || previewing;
  useLayoutEffect(() => { onState({ dirty: editor.dirty, busy: editor.busy || previewing }); }, [editor, previewing, onState]);
  useLayoutEffect(() => () => onState({ dirty: false, busy: false }), [onState]);
  const tabs = (root === "products" ? products : subscriptions).filter(([id]) => id !== "payment" || access.owner);
  function change(id: string) {
    const next = tabs.find(([key]) => key === id)?.[0];
    if (!next || next === tab || busy || !ready && next !== "payment") return;
    if (editor.dirty) setConfirm(next);
    else select(next);
  }
  const complete = useTierDrafts(() => tiersComplete(guild.id));
  const previewable = ready && !busy && !access.pending && (!editor.dirty || root === "subscriptions" && tab === "tiers" && complete);
  async function preview() {
    if (!previewable || root === "promo") return;
    setPreviewing(true); setFailed(false);
    try {
      const shop = await shopPreview(session, guild, root, data);
      if (previewShop(guild.id, shop)) close();
      else setFailed(true);
    } catch { setFailed(true); }
    finally { setPreviewing(false); }
  }
  const team = data.application?.team;
  return <div className="creatorLayout"><div className="creatorMain">
    <header><Heading variant="heading-lg/semibold">{t(root === "promo" ? "N6Tg9A" : root === "products" ? "X6h2gz" : "KzCF/6")}</Heading>
      {root === "subscriptions" && <Text variant="body-sm/normal">{t("KyGv0k")}</Text>}
      {root === "products" && <Text variant="body-sm/normal">{tx("xiYuDt", { monetizationPolicyLink: creatorPolicyURL,
        serverProductsSupportLink: "https://creator-support.discord.com/hc/articles/10423011974551#docs-internal-guid-918e991a-7fff-03d5-8326-5d065e5edeb1" })}</Text>}
    </header>
    <CreatorNotices access={access} guild={guild} session={session} reload={reload} />
    {access.owner && team && [3, 5, 6].includes(team.payout_account_status ?? 0) &&
      <div className="creatorNotice"><InlineNotice type="warning" role="note">{tx("Yo0ZB2", { url: `${creatorTeamsUrl}/${team.id}/payout-settings` })}</InlineNotice></div>}
    {root !== "promo" && <div className="creatorTabs">
      <TabBar selected={tab} onSelect={change} aria-label={t(root === "products" ? "X6h2gz" : "+1H47t")}
        items={tabs.map(([id, label]) => ({ id, disabled: busy || !ready && id !== "payment",
          label: !ready && id !== "payment" ? <Tooltip text={t("NVDuUX")}><span>{t(label)}</span></Tooltip> : t(label) }))} />
      {ready && <Tooltip text={root === "subscriptions" ? t("1wCH4M") : null}><span>
        <Button variant="secondary" size="small" disabled={!previewable} submitting={previewing} onClick={preview}>{t("vM81yY")}</Button></span></Tooltip>}
    </div>}
    {failed && <Text color="text-feedback-critical" role="alert">{t("+gWbn7")}</Text>}
    <Panel key={tab} view={view} tab={tab} data={data} update={update} reload={reload} onState={setEditor} manageEmoji={() => change("emoji")} />
  </div>
  {root === "subscriptions" && <Checklist guild={guild} data={data} ready={ready} />}
  {confirm && <ConfirmModal title={t("pvRCSu")} variant="danger" confirmText={t("6GQDFu")} cancelText={t("4gTnU0")}
    onClose={() => setConfirm(undefined)} onConfirm={() => { select(confirm); setConfirm(undefined); }}>{t("DRi46S")}</ConfirmModal>}
  </div>;
}

function Ready({ view }: { view: View }) {
  const session = useCreatorSession(view);
  const load = useCallback(() => loadCreatorData(session, view.guild.id, view.root), [session, view.guild.id, view.root]);
  const { data, retry, failed } = useShopRequest(load);
  if (failed) return <div className="guildSettingsRow"><Text role="alert">{t("+gWbn7")}</Text><Button onClick={retry}>{t("w3ND8L")}</Button></div>;
  if (!data) return <Spinner aria-label={t("pfChQr")} />;
  return <Editor view={view} initial={data} reload={retry} />;
}

function Enrollment({ view }: { view: View }) {
  const session = useCreatorSession(view);
  return <CreatorEnrollment {...view} session={session} />;
}

export default function ServerCreator(props: CreatorProps) {
  const access = useCreatorAccess(props.guild.id);
  if (!access?.[props.root]) return null;
  const view = { ...props, access };
  const key = `${access.owner}:${access.pending}:${access.readOnly}:${access.restricted}`;
  return <main className="serverCreator" data-section={props.root}>
    {access.enabled ? <Ready key={key} view={view} /> : <Enrollment key={key} view={view} />}
  </main>;
}
