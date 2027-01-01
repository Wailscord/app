import { useLayoutEffect, useRef, useState } from "react";
import { Anchor, Button, Modal, Select, Text, TextInput, Tooltip, TextButton } from "@/components/common";
import { canOpenGameProfile } from "@/discord/games";
import { t, tx, type MessageKey } from "@/i18n";
import { isMock } from "@/platform/native";
import { assetURL } from "@/utils/cdn";
import { CircleInformationIcon, CircleQuestionIcon, NitroWheelIcon } from "@/icons";
import { useShopRequest } from "@/screens/AppShell/useShopRequest";
import { useGameRecord } from "@/stores/actions/statusGames";
import { codedLinkSession } from "@/stores/codedLinks";
import { renameGameServer, useOwnedGameServers, type OwnedGameServer } from "@/stores/ownedGameServers";
import { useCurrentUser } from "@/stores/user";
import { billingMoney } from "@/views/billing/data";
import { HostingCheckout, type HostingOrder } from "@/views/billing/HostingCheckout";
import { gameAssetURL } from "@/views/gameProfile/media";
import { openNitroPurchase } from "@/views/nitroOrbs";
import { hostingRegions, shopDiscount, type HostedGame, type HostingPlan } from "./catalog";
import { editableOwner, hostingOrder, validServerName } from "./order";
import { hostingMemberships, type HostingMembership } from "./owner";

export type SetupTarget = { game: HostedGame; owner?: undefined; subscription?: undefined } |
  { game: HostedGame; owner: OwnedGameServer; subscription: HostingMembership };

function Field({ label, hint }: { label: MessageKey; hint: MessageKey }) {
  return <div className="hostingLabel"><Text variant="heading-xs/semibold" color="text-muted">{t(label)}</Text>
    <Tooltip text={t(hint)}><span tabIndex={0}><CircleQuestionIcon size="xs" /></span></Tooltip></div>;
}

function Specs({ game, plan, cover }: { game: string; plan: HostingPlan; cover?: string }) {
  return <div className="hostingSpecs">
    {cover && <img className="hostingBackdrop" src={cover} alt="" />}
    <div className="hostingTitle"><span className="gameServerTile">{cover ? <img src={cover} alt="" /> : game}</span>
      <div><Text variant="body-sm/semibold">{game}</Text><Text variant="body-xs/medium" color="text-muted">{plan.name}</Text></div>
    </div>
    <div className="hostingMetrics">
      <div>{plan.players ?? "\u2014"}<Text variant="body-xs/medium" color="text-muted">{t("i5lFSU")}</Text></div>
      <div>{plan.memory ?? "\u2014"} <small>{plan.unit}</small><Text variant="body-xs/medium" color="text-muted">{t("3+gt2d")}</Text></div>
      <div>{plan.cpu ?? "\u2014"}<Text variant="body-xs/medium" color="text-muted">{t("jlz/q6")}</Text></div>
    </div>
    <Text className="hostingProvider" variant="body-sm/medium">{tx("fcJiY8", { provider: isMock ? t("z5lesv") :
      <img key="provider" src={assetURL("2980fac538c392b2.svg")} alt={t("z5lesv")} /> })}</Text>
  </div>;
}

function Notice({ message }: { message: string }) {
  return <div className="hostingNotice" role="alert"><CircleInformationIcon size="md" /><Text variant="body-sm/medium">{message}</Text></div>;
}

export function HostingSetup({ target, onClose, onComplete }: { target: SetupTarget; onClose(): void; onComplete(): void }) {
  const { game, owner, subscription } = target;
  const record = useGameRecord(game.gameId), user = useCurrentUser();
  const discount = shopDiscount(user);
  const inventory = useOwnedGameServers(), available = useShopRequest(hostingRegions);
  const [name, setName] = useState(owner?.name ?? "");
  const [region, setRegion] = useState(owner?.region_id);
  const [sku, setSku] = useState(owner?.sku_id ?? game.plans[0].id);
  const [order, setOrder] = useState<HostingOrder>();
  const [busy, setBusy] = useState(false), [error, setError] = useState(false);
  const active = useRef(false);
  const [login] = useState(codedLinkSession);
  useLayoutEffect(() => { active.current = true; return () => { active.current = false; }; }, []);
  const current = () => active.current && !login.aborted;
  if (order) return <HostingCheckout order={order} onClose={onClose} onBack={() => setOrder(undefined)} onComplete={onComplete} />;
  const plan = game.plans.find((p) => p.id === sku);
  const allowed = !!record && canOpenGameProfile(record, user?.nsfw_allowed);
  const full = !owner && inventory.status === "ready" && inventory.servers.length >= inventory.maxServers;
  const changing = !!owner && owner.sku_id !== sku;
  const initial = game.plans.findIndex((p) => p.id === owner?.sku_id);
  const locked = !!subscription && (subscription.status !== 1 || subscription.pending || initial < 0);
  const cta = !owner ? t("3PatSz") : !changing ? t("R3BPH+") :
    t(game.plans.findIndex((p) => p.id === sku) > initial ? "yUWVlo" : "UGbET9");
  const live = owner && editableOwner(owner);
  const rename = live && name.trim() !== live.name;
  const valid = validServerName(name);
  const canBuy = available.data && !available.data.disabled && (owner ? changing && !locked :
    !full && available.data.regions.some((r) => r.id === region && r.enabled === true));
  const enabled = inventory.status === "ready" && allowed && valid && !busy && (owner ? live && (changing ? canBuy : rename) : canBuy);
  async function submit() {
    if (!current() || !enabled || !plan || !region) return;
    setBusy(true); setError(false);
    try {
      if (live && rename) {
        const members = await hostingMemberships(current);
        if (!current() || !live.subscription_id || !members.has(live.subscription_id) || editableOwner(live) !== live) throw new Error();
        await renameGameServer(live, name);
        if (!current()) return;
        if (!changing) { onClose(); return; }
      }
      const next = hostingOrder(game, plan, name.trim(), region, owner, current);
      if (!next.canSubmit()) throw new Error();
      setOrder(next);
    } catch { if (current()) setError(true); }
    finally { if (current()) setBusy(false); }
  }
  return <Modal title={t("RLGW9z")} size="large" paddingSize="lg" className="hostingSetup" onClose={onClose} dismissable={!busy}
    footer={<Button submitting={busy} disabled={!enabled} onClick={submit}>{cta}</Button>}>
    {full && <Notice message={t("Yi+FzV", { maxInstances: inventory.maxServers })} />}
    <div className="hostingRow">
      <div className="hostingFields">
        <div><Field label="rOMEZd" hint="THJY1n" />
          <TextInput aria-label={t("rOMEZd")} value={name} onChange={setName} placeholder={t("ElVYr3")} maxLength={32} disabled={full || busy}
            error={name.trim() && !valid ? t("jYZD44", { forbiddenCharacters: "/, \\" }) : undefined} /></div>
        <div><Field label="nB5OZ4" hint="61N+P6" />
          {owner ? <TextInput aria-label={t("nB5OZ4")} value={owner.region_name ?? owner.region_id} disabled /> :
            <Select aria-label={t("nB5OZ4")} value={region} onChange={setRegion} placeholder={t("k+RTIm")} disabled={full || busy || !available.data}
              options={available.data?.regions.map((r) => ({ value: r.id, disabled: r.enabled !== true, label:
                <span className="hostingOption">{r.name}{r.enabled !== true && <small>{t("aCyHe2")}</small>}</span> })) ?? []} />}
        </div>
        <div><Field label="I143Ml" hint="/wD5IM" />
          <Select aria-label={t("I143Ml")} value={sku} onChange={setSku} placeholder={t("JdMW0i")} disabled={full || busy || locked}
            options={game.plans.map((p) => ({ value: p.id, label: <span className="hostingOption">{p.name}
              <small>{t("AbOLNu", { price: billingMoney(discount ? p.nitro ?? p.amount : p.amount, p.currency) })}</small></span> }))} />
          {!discount && plan?.nitro != null && <div className="hostingDiscount"><NitroWheelIcon size="sm" /><Text variant="body-xs/medium">{tx("Sv8iic", {
            price: billingMoney(plan.nitro, plan.currency), subscribeNowHook: (children, key) =>
              <button type="button" className="wc-focus-ring" key={key} onClick={openNitroPurchase}>{children}</button>,
          })}</Text></div>}
        </div>
      </div>
      {plan && allowed && <Specs game={game.name} plan={plan} cover={gameAssetURL(game.gameId, record.media?.cover, 256)} />}
    </div>
    <Text variant="body-xs/medium" color="text-muted">{tx("2zdDw5", { cta, provider: t("z5lesv"),
      termsOfServiceUrl: "https://shockbyte.com/legal/acceptable-use-policy", helpCenterUrl: "https://support.discord.com/hc/articles/35370817986839",
      $link: (children, key, href) => <Anchor key={key} href={href}>{children}</Anchor> })}</Text>
    {available.data?.disabled && <Notice message={t("uVpJYf", { gameName: game.name })} />}
    {available.failed && <div role="alert">{t("+gWbn7")} <TextButton onClick={available.retry}>{t("w3ND8L")}</TextButton></div>}
    {(error || inventory.status === "error" || owner && !live || record && !allowed) && <Notice message={t("teWe5G")} />}
  </Modal>;
}
