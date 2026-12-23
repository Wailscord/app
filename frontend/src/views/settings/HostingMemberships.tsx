import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { Button, Heading, Spinner, Text } from "@/components/common";
import { canOpenGameProfile } from "@/discord/games";
import { getLocale, t } from "@/i18n";
import { CircleErrorIcon } from "@/icons";
import { navigate } from "@/router";
import { useShopRequest } from "@/screens/AppShell/useShopRequest";
import type { HostingTarget } from "@/stores/actions/billing";
import type { PrivatePanelSession } from "@/stores/actions/privatePanelSession";
import { useGameRecord } from "@/stores/actions/statusGames";
import { hostingEnabled, useHostingEnabled, useHostingPaymentsEnabled } from "@/stores/gameServerAccess";
import { useCurrentUser } from "@/stores/user";
import { billingMoney } from "../billing/data";
import type { HostingMember } from "../billing/hostingManagement";
import { GameServerConnect } from "../chat/accessories/GameServerConnect";
import "../chat/accessories/gameServerEmbeds.css";
import { gameAssetURL } from "../gameProfile/media";
import { shopDiscount } from "../gameServers/catalog";
import { hostingMembers, hostingRates } from "../gameServers/memberships";
import { ownerShare } from "../gameServers/owner";
import { HostingChangeDialog, HostingPaymentDialog } from "./HostingChangeDialog";
import { closeSettings, useSettingsModal } from "./store";
import { Category } from "./ui";

interface Page { session: PrivatePanelSession; reload(): void }

function HostingRow({ member, price, session, reload }: Page & { member: HostingMember; price?: number }) {
  const { server, target } = member;
  const [dialog, setDialog] = useState<"cancel" | "resume" | "method">();
  const payments = useHostingPaymentsEnabled();
  const user = useCurrentUser(), game = useGameRecord(server.game_id);
  const visible = game && canOpenGameProfile(game, user?.nsfw_allowed);
  const cover = visible ? gameAssetURL(server.game_id, game.media?.cover, 128) : undefined;
  const canceled = target.status === 3, warning = canceled || !!target.renewalId;
  const date = new Date(target.end).toLocaleDateString(getLocale());
  const connection = server.ip && server.port && ownerShare(server);
  const current = useCallback(() => {
    try { session.assertCurrent(); return true; }
    catch { return false; }
  }, [session]);
  const changeMethod = !target.external && payments && target.status === 1;
  const close = () => setDialog(undefined);
  return <article className="hostingBillingRow" aria-label={server.name}>
    <div className="hostingBillingIdentity">
      <span className="gameServerTile" aria-hidden>{cover && <img src={cover} alt="" />}</span>
      <div className="hostingBillingName">
        <Text variant="body-md/semibold" lineClamp={1}>{server.name}</Text>
        <Text variant="body-sm/medium" color="text-muted" lineClamp={1}>{[visible && game.name, server.plan_name].filter(Boolean).join("  •  ")}</Text>
        {connection && <GameServerConnect addressOnly current={current} server={connection} />}
      </div>
    </div>
    <div className="hostingBillingActions">
      <div className="hostingBillingPrice">
        {price != null && <Text variant="body-md/semibold">{t("AbOLNu", { price: billingMoney(price, target.currency) })}</Text>}
        <Text variant="body-sm/medium" color={warning ? "text-feedback-critical" : "text-muted"}>
          {warning && <CircleErrorIcon size="xs" />}{t(canceled ? "3aEgK6" : target.renewalId ? "KFSA3M" : "9A6cRW", { date })}
        </Text>
      </div>
      <div className="appBillingActions">
        {changeMethod && <Button variant="secondary" size="small" onClick={() => setDialog("method")}>{t("SgX7Ra")}</Button>}
        {target.external ? <Text variant="body-sm/medium">{t("cEMaCt")}</Text> :
          <Button size="small" variant={canceled ? "brand" : "secondary"} onClick={() => setDialog(canceled ? "resume" : "cancel")}>{t(canceled ? "iIvF2z" : "ETE/oC")}</Button>}
      </div>
    </div>
    {dialog === "method" ? changeMethod && <HostingPaymentDialog member={member} session={session} close={close} reload={reload} /> :
      dialog && <HostingChangeDialog member={member} session={session} change={{ kind: dialog }} close={close} reload={reload} />}
  </article>;
}

function ServerList({ members, session, reload }: Page & { members: HostingMember[] }) {
  const locale = getLocale(), discount = shopDiscount(useCurrentUser());
  const rates = useShopRequest(useCallback((signal: AbortSignal) => hostingRates(session, members, discount, locale, signal),
    [session, members, discount, locale]));
  return <div className="hostingBillingList">{members.map((member) => <HostingRow key={member.target.id} member={member} session={session}
    price={rates.data?.get(member.target.id)} reload={reload} />)}</div>;
}

export function HostingMemberships({ targets, session, reload }: Page & { targets: HostingTarget[] }) {
  const { data, loading } = useShopRequest(useCallback(() => hostingMembers(session, targets), [session, targets]));
  const shop = useHostingEnabled();
  const scroll = useSettingsModal((s) => s.scrollToGameServers);
  const section = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    if (!scroll || loading) return;
    section.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    useSettingsModal.setState({ scrollToGameServers: undefined });
  }, [scroll, loading]);
  function openShop() {
    if (!hostingEnabled()) return;
    closeSettings();
    navigate("/shop?tab=game-servers");
  }
  return <Category><section ref={section} className="hostingBilling">
    <header><Heading variant="heading-lg/medium" color="text-strong">{t("vCzwM7")}</Heading>
      <Text variant="body-sm/normal">{t("y85Eg9")} {shop && <button type="button" className="gameServerReveal wc-focus-ring" onClick={openShop}>{t("F/BDbC")}</button>}</Text>
    </header>
    {loading ? <Spinner /> : <>
      {!!data?.length && <ServerList members={data} session={session} reload={reload} />}
      {data?.length !== targets.length && <div role="alert" className="billingFeedback">{t("+gWbn7")}
        <Button variant="secondary" size="small" onClick={reload}>{t("5911Lb")}</Button></div>}
    </>}
  </section></Category>;
}
