import { useEffect, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { Button, Modal, Select, Spinner, Text } from "@/components/common";
import { t } from "@/i18n";
import { ServerIcon } from "@/icons";
import { getAppDirectoryGuildId, navigateToGuild } from "@/router";
import { canViewGuildContent, useAccess } from "@/stores/channelAccess";
import { getGuild, isJoinedGuild, useGuild, useGuildStore } from "@/stores/guild";
import { useSelectedGuildId } from "@/stores/selected";
import { useApplicationTestMode } from "@/stores/testMode";
import { guildIconURL } from "@/utils/cdn";
import { useBillingError } from "../billing/BillingNotice";
import { SubscriptionCheckout } from "../billing/SubscriptionCheckout";
import { pendingSubscription } from "../billing/subscriptionSettlement";
import { eligibleAppGuilds, prepareAppCheckout, type AppCheckout, type AppSelection } from "./subscription";

function accessible(id: string) { return isJoinedGuild(id) && canViewGuildContent(id); }

function ServerSelection({ ids, select, close, preferred }: { ids: string[]; select(id: string): void; close(): void; preferred?: string }) {
  const selected = useSelectedGuildId();
  const current = preferred ?? getAppDirectoryGuildId() ?? selected;
  useGuildStore((store) => store.v);
  const visible = useShallow((ids: string[]) => ids.filter(accessible));
  const options = useAccess(() => visible(ids)).flatMap((id) => {
    const guild = getGuild(id);
    if (!guild) return [];
    const icon = guildIconURL(guild, 32);
    return [{ value: id, label: <span className="apps-subscriptionGuild">
      {icon ? <img alt="" src={icon} width={24} height={24} /> : <ServerIcon size="md" />}
      <span>{guild.name}{id === current && <Text variant="body-xs/normal" color="text-muted">{t("RjtuAI")}</Text>}</span>
    </span> }];
  });
  const index = options.findIndex(({ value }) => value === current);
  if (index > 0) options.unshift(...options.splice(index, 1));
  const [choice, setChoice] = useState(index < 0 ? undefined : current);
  const chosen = options.find(({ value }) => value === choice)?.value;
  return <Modal title={t("xgtI/K")} subtitle={t("rAXXxN")} onClose={close} footer={<>
    <Button variant="secondary" onClick={close}>{t("cpT0Cq")}</Button>
    <Button disabled={!chosen} onClick={() => { if (chosen && accessible(chosen)) select(chosen); }}>{t("cY+Oob")}</Button>
  </>}>
    {options.length ? <Select aria-label={t("5qyruI")} placeholder={t("oM4E1A")} options={options} value={chosen} onChange={setChoice} maxVisibleItems={5} /> :
      <Text role="status" variant="body-md/normal">{t("M2TbbK")}</Text>}
  </Modal>;
}

export default function AppSubscribe({ order, close, preferredGuildId }: { order: AppSelection; close(complete?: boolean): void; preferredGuildId?: string }) {
  const [guildId, setGuildId] = useState<string | null | undefined>(order.switching ? order.switching.guildId : order.tier.scope === "guild" ? undefined : null);
  const [ids, setIds] = useState<string[]>();
  const [checkout, setCheckout] = useState<AppCheckout>();
  const [error, setError, errorContent] = useBillingError(undefined, close);
  const guild = useGuild(guildId);
  const accessibleTarget = useAccess(() => !guildId || accessible(guildId));
  const generation = useApplicationTestMode((store) => store.authorizationGeneration);
  useEffect(() => {
    let mounted = true;
    async function open() {
      if (guildId === undefined) {
        const eligible = await eligibleAppGuilds(order);
        if (mounted) setIds(eligible);
        return;
      }
      order.assertCurrent(guildId);
      const pending = pendingSubscription({ ...order, guildId });
      const review = pending?.checkout ?? await prepareAppCheckout(order, guildId);
      if (!("tier" in review)) throw new Error(t("teWe5G"));
      review.assertCurrent(guildId);
      if (mounted) setCheckout(review);
    }
    void open().catch((reason) => { if (mounted) setError(reason); });
    return () => { mounted = false; };
  }, [order, guildId]);
  useEffect(() => {
    if (!accessibleTarget) { close(); return; }
    try { order.assertCurrent(guildId ?? null); } catch { close(); }
  }, [accessibleTarget, generation, guildId, order, close]);
  if (!accessibleTarget) return null;
  if (checkout) return <SubscriptionCheckout initial={checkout} guildName={guild?.name} onClose={(complete) => {
    close(complete);
    if (complete && guildId && !order.switching && accessible(guildId)) navigateToGuild(guildId);
  }} />;
  if (!error && guildId === undefined && ids) return <ServerSelection ids={ids} select={setGuildId} close={() => close()} preferred={preferredGuildId} />;
  return <Modal title={order.tier.title} onClose={close} footer={error && <Button onClick={() => close()}>{t("cpT0Cq")}</Button>}>
    {error ? <div role="alert">{errorContent}</div> : <Spinner />}
  </Modal>;
}
