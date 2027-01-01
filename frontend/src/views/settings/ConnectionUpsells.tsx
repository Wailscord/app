import { useEffect, useState } from "react";
import { Button, Heading, NewBadge, Text, Tooltip } from "@/components/common";
import { t, tx, type TagHandler } from "@/i18n";
import { GiftIcon, NitroWheelIcon } from "@/icons";
import { proxied } from "@/platform/native";
import type { SettingsConnection } from "@/stores/actions/connections";
import { DiscoveryContent, dismissDiscoveryContent, useDiscoveryContentDismissed } from "@/stores/discovery";
import { useExperimentBucket } from "@/stores/experiments";
import type { RewardAccess } from "@/stores/actions/giftPromotions";
import { useRewardAccess } from "@/stores/partnerPass";
import { useCurrentUser } from "@/stores/user";
import { assetURL } from "@/utils/cdn";
import { useProviderConnection } from "@/views/connections/useProviderConnection";
import { openModal } from "@/views/menus/shared";
import { openNitroPurchase } from "@/views/nitroOrbs";
import { GamePassDialog } from "./GamePassDialog";
import { reconnectUpsell, thirdPartyNitro, type ReconnectUpsell } from "./connectionPerks";
import { helpLink } from "./DataUsage";
import { settingError } from "./prefs";

const upsells = {
  perks: { title: "9cLtDI", body: "D+kUbg", content: DiscoveryContent.XBOX_PERKS_RECONNECT_UPSELL, provider: "xbox", art: "9df988a227916145.png" },
  xbox: { title: "2okkZV", body: "OnERSS", content: DiscoveryContent.XBOX_ONE_WAY_RECONNECT, provider: "xbox", art: "9df988a227916145.png" },
  playstation: { title: "v20wwm", body: "lTZBit", content: DiscoveryContent.PS_ONE_WAY_RECONNECT, provider: "playstation", art: "88954903b6a5b9cc.svg" },
} as const;

function OnceBadge({ content }: { content: typeof upsells[ReconnectUpsell]["content"] }) {
  const dismissed = useDiscoveryContentDismissed(content);
  const [fresh] = useState(!dismissed);
  useEffect(() => { if (fresh) void dismissDiscoveryContent(content).catch(settingError); }, [fresh, content]);
  return fresh ? <NewBadge /> : null;
}

function UpsellRow({ kind }: { kind: ReconnectUpsell }) {
  const { title, body, content, provider, art } = upsells[kind];
  const { connect, pending, error } = useProviderConnection();
  const link: TagHandler = (children, key, url) => helpLink(children, key, url);
  return <div className="connectionUpsell">
    <img src={assetURL(art)} alt="" />
    <div>
      <div className="connectionUpsellTitle"><OnceBadge content={content} /><Text variant="body-md/semibold" color="text-strong">{t(title)}</Text></div>
      <Text variant="body-xs/normal">{tx(body, { $link: link, help_article: provider === "xbox" ? "360003953831" : "4419534960919", learnMoreLink: "40387273783831" })}</Text>
      {error && <Text role="alert" variant="body-xs/normal" color="text-feedback-critical">{error}</Text>}
    </div>
    <Button submitting={!!pending} onClick={() => void connect(provider)}>{t("vD60Pv")}</Button>
  </div>;
}

export function ConnectionUpsell({ account }: { account: SettingsConnection }) {
  const kind = reconnectUpsell(account, useCurrentUser());
  return kind ? <UpsellRow kind={kind} /> : null;
}

const covers = {
  join: "https://cdn.discordapp.com/assets/content/1858990b1e56c7d51e887008753104d4663d06c0e0e296d8fe0ea85c7e3e8341.png",
  play: "https://cdn.discordapp.com/assets/content/7308e937fbd3074b9de0ebba1fa3571fa7b10a2b88f384b382f711bae99f40e6.png",
};
const logo = "https://cdn.discordapp.com/assets/content/c5fab2b5d1155c4c9bc088b07f8563b6db8d2d08666357486efc5aea6e97fbea.png";

function RewardAction({ access }: { access: RewardAccess }) {
  if (access === "upsell") return <Button size="small" variant="overlay-primary" icon={NitroWheelIcon} onClick={openNitroPurchase}>{t("0vY+ie")}</Button>;
  if (access === "blocked") return <Tooltip text={t("2S/5mX")}><span><Button size="small" variant="overlay-primary" fullWidth disabled>{t("rJbFM3")}</Button></span></Tooltip>;
  return <Button size="small" variant="overlay-primary" onClick={() => openModal((close) => <GamePassDialog close={close} />)}>{t("CubeLC")}</Button>;
}

export function NitroRewards({ accounts }: { accounts: SettingsConnection[] }) {
  const enabled = useExperimentBucket("2026-03-croissant") === 1;
  const user = useCurrentUser();
  const { connect, error } = useProviderConnection();
  const access = useRewardAccess(enabled);
  if (!access || thirdPartyNitro(user)) return null;
  const invited = access === "upsell" && !accounts.some((account) => account.type === "xbox" && !account.revoked);
  return <section className="nitroRewards">
    <header><Heading variant="heading-sm/semibold">{t("NG1e6l")}</Heading><NitroWheelIcon size="xs" color="var(--icon-default)" /></header>
    <div className="nitroRewardsCard theme-dark">
      <div className="nitroRewardsArt" style={{ backgroundImage: `url("${proxied(invited ? covers.join : covers.play)}")` }} />
      <div className="nitroRewardsOffer">
        <img src={proxied(logo)} alt="Xbox Game Pass" />
        <Text variant="body-lg/semibold" color="text-strong">{t(access === "upsell" ? "NwkRTZ" : "7PdsMK")}</Text>
        <RewardAction access={access} />
      </div>
      {invited && <footer><GiftIcon size="sm" color="var(--icon-strong)" /><Text variant="body-sm/normal">{tx("mXY4Rb", {
        onConnect: "xbox", $link: (children, key) => <button key={key} type="button" className="accountAgeLink" onClick={() => void connect("xbox")}>{children}</button>,
      })}</Text></footer>}
    </div>
    {error && <Text role="alert" variant="body-sm/normal" color="text-feedback-critical">{error}</Text>}
  </section>;
}
