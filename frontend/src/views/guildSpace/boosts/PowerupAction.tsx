import { useRef, useState } from "react";
import { Button, Tooltip } from "@/components/common";
import type { Guild } from "@/discord/types";
import { showToast } from "@/extensions/registry";
import { t } from "@/i18n";
import { guildSpaceEntry, type GuildSpacePowerup } from "@/stores/guildSpace";
import { billingError } from "@/views/billing/data";
import { openGuildSettings } from "@/views/guilds/settings";
import { BoostsRequired, togglePowerup } from "./actions";
import { blockerMessage, PowerupToggleLabel, type BoostStage } from "./index";
import { boostActivation, boostBlocker, configurablePowerup } from "./model";

interface Props {
  guild: Guild;
  account: string;
  item: GuildSpacePowerup;
  admin: boolean;
  open(stage?: BoostStage, missing?: number): void;
  close(): void;
}

function EnablePowerup({ guild, account, item, open }: Omit<Props, "admin" | "close">) {
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const { powerupEntitlements, powerups, powerupStatus } = guildSpaceEntry(guild.id);
  const reason = blockerMessage(boostBlocker(guild, item, powerupEntitlements), powerups);
  async function enable() {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    try {
      open(await togglePowerup(guild.id, account, item.skuId, true) ? "success" : "pending");
    } catch (error) {
      if (error instanceof BoostsRequired) open("purchase", error.count);
      else showToast(billingError(error), { kind: "error" });
    } finally {
      running.current = false;
      setBusy(false);
    }
  }
  return <Tooltip text={reason ?? ""} shouldShow={!!reason} delay={100}><div>
    <Button fullWidth aria-label={t("gSxlHf")} aria-description={reason} disabled={!!reason || powerupStatus !== "success"} submitting={busy} onClick={() => void enable()}>
      <PowerupToggleLabel active={false} cost={item.cost} /></Button>
  </div></Tooltip>;
}

export function PowerupAction({ admin, close, ...props }: Props) {
  const { guild, item, open } = props;
  if (!admin) return <Button fullWidth onClick={() => open()}>{t(item.type === "level" ? "0Q61kF" : "Xa11Ep")}</Button>;
  if (boostActivation(guild, item.skuId, guildSpaceEntry(guild.id).powerupEntitlements) === "inactive") return <EnablePowerup {...props} />;
  const page = configurablePowerup(item.skuId);
  if (!page) return <Button fullWidth onClick={() => open()}>{t("0Q61kF")}</Button>;
  return <Button fullWidth onClick={() => {
    if (page === "theme") { open("configure"); return; }
    close();
    openGuildSettings(guild.id, page === "vanity" ? "boost-perks-vanity" : page);
  }}>{t("g5Ds69")}</Button>;
}
