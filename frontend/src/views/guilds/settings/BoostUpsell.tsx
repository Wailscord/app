import { useState } from "react";
import { Button, Text, TextButton, type ButtonProps } from "@/components/common";
import type { Guild } from "@/discord/types";
import { t } from "@/i18n";
import { BoostGemIcon } from "@/icons";
import { getCurrentUserId } from "@/stores/user";
import { BoostPurchase } from "@/views/guildSpace/boosts/Checkout";
import { refreshBoostContext } from "@/views/guildSpace/boosts/actions";
import { useServerCatalog } from "@/views/guildSpace/boosts";
import { boostBalance, levelBoosts } from "@/views/guildSpace/boosts/model";
import "./boostUpsell.css";

export function useBoostsLeft(guild: Guild) {
  const { entry, ready } = useServerCatalog(guild.id);
  return ready ? boostBalance(guild, entry.powerupEntitlements).available : 0;
}

interface Props extends Pick<ButtonProps, "variant" | "size" | "disabled"> {
  guild: Guild;
  text: string;
  required: number;
  gem?: boolean;
}

export function BoostButton({ guild, text, required, gem, ...button }: Props) {
  const [account, setAccount] = useState<string>();
  const close = () => setAccount(undefined);
  return <>
    <Button {...button} icon={gem ? BoostGemIcon : undefined} onClick={() => setAccount(getCurrentUserId() || undefined)}>{text}</Button>
    {account && <BoostPurchase guildId={guild.id} account={account} required={Math.max(1, required)} onClose={close}
      onComplete={async () => { await refreshBoostContext(guild.id, account); close(); }} />}
  </>;
}

export function BoostBanner({ guild, title, text, button = t("oqweNx"), tier, plain }: {
  guild: Guild; title: string; text: string; button?: string; tier: number; plain?: boolean;
}) {
  const left = useBoostsLeft(guild);
  return <div className="boostUpsell" data-plain={plain || undefined}>
    <BoostGemIcon size="custom" width={38} height={38} aria-hidden />
    <div>
      <Text variant="body-lg/semibold" color="currentColor">{title}</Text>
      <Text variant="body-sm/normal" color="currentColor">{text}</Text>
    </div>
    <BoostButton guild={guild} required={levelBoosts[tier] - left} text={button} gem={plain} variant={plain ? "expressive" : "overlay-primary"} />
  </div>;
}

export function BoostPreviewBar({ boost }: { boost(): void }) {
  return <div className="boostPreviewBar">
    <BoostGemIcon size="md" color="var(--guild-boosting-pink)" aria-hidden />
    <Text variant="body-sm/semibold" color="text-strong">{t("56M7xe")}</Text>
    <TextButton textVariant="body-sm/semibold" onClick={boost}>{t("WUHdZV")}</TextButton>
  </div>;
}
