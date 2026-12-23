import { useEffect, useState } from "react";
import { Button, Modal, RadioGroup, Spinner, Text } from "@/components/common";
import { validIconChange } from "@/discord/roleIcons";
import { t, tx } from "@/i18n";
import { CheckmarkLargeIcon, PencilIcon } from "@/icons";
import type { CreatorPanelProps } from "@/stores/actions/serverCreator";
import { fromTemplate, templatePrices, tierDraft, type TierDraft, type TierTemplate } from "@/stores/actions/serverCreatorTiersPolicy";
import { getGuildChannels } from "@/stores/channel";
import { billingMoney } from "@/views/billing/data";
import { channelTypeIcon } from "../ChannelIcon";

interface Props {
  panel: CreatorPanelProps;
  prices: number[];
  occupied: Set<number>;
  disabled: boolean;
  start(draft: TierDraft): void;
  close(): void;
}

function usable(template: TierTemplate) {
  const item = template?.listings?.[0];
  return item && typeof item.name === "string" && typeof item.description === "string" && validIconChange(item.image, null) &&
    Number.isSafeInteger(item.price_tier) && Array.isArray(item.channels) && Array.isArray(item.additional_perks);
}

function Preview({ template, panel, prices, occupied, disabled, start, choose, setChoose }: Props & {
  template: TierTemplate; choose: boolean; setChoose(value: boolean): void;
}) {
  const listing = template.listings[0];
  const alternatives = templatePrices(prices, occupied, listing.price_tier);
  const [picked, setPicked] = useState<string>();
  const price = choose ? alternatives.find((value) => String(value) === picked) ?? alternatives[0] : listing.price_tier;
  const select = () => {
    if (!choose && alternatives.length) { setChoose(true); return; }
    if (!disabled && prices.includes(price) && !occupied.has(price)) start(fromTemplate(listing, getGuildChannels(panel.guild.id), price));
  };
  return <div className="creatorTierPreview">
    {choose ? <>
      <Text variant="heading-sm/semibold">{t("5WZ9Ct", { tierName: listing.name })}</Text>
      <Text variant="body-sm/normal">{t("5i7Uhb", { price: billingMoney(listing.price_tier, "usd") })}</Text>
      <RadioGroup aria-label={t("Ibl4BR")} value={String(price)} onChange={setPicked}
        options={alternatives.map((value) => ({ value: String(value), label: t("AbOLNu", { price: billingMoney(value, "usd") }) }))} />
      <Button variant="link" onClick={() => setChoose(false)}>{t("13/7kX")}</Button>
    </> : <>
      <div className="creatorTierInline"><img className="creatorTierPicture" src={listing.image} alt="" />
        <div><Text variant="heading-sm/medium">{listing.name}</Text>
          <Text variant="body-sm/medium">{t("AbOLNu", { price: billingMoney(listing.price_tier, "usd") })}</Text></div></div>
      <span className="creatorTierRole"><i style={{ backgroundColor: `#${listing.role_color.toString(16).padStart(6, "0")}` }} />{listing.name}</span>
      <Text variant="body-sm/normal">{listing.description}</Text>
      <Text variant="heading-xs/semibold">{t("CjC5XZ")}</Text>
      <Text variant="body-xs/semibold" color="text-subtle">{t("rI43Wx")}</Text>
      {listing.channels.map((channel) => {
        const Icon = channelTypeIcon(channel, panel.guild);
        return <div className="creatorTierInline" key={channel.id}><Icon size="xs" /><div><Text variant="body-sm/normal">{channel.name}</Text>
          <Text variant="body-xs/normal" color="text-subtle">{channel.tagline ?? channel.description}</Text></div></div>;
      })}
      <Text variant="body-xs/semibold" color="text-subtle">{t("XqWRLj")}</Text>
      {listing.additional_perks.map((benefit, index) => <Text key={index} variant="body-sm/normal">{benefit.name}</Text>)}
    </>}
    <Button fullWidth onClick={select} disabled={disabled || !alternatives.length && (occupied.has(price) || !prices.includes(price))}>{t("1W7mCt")}</Button>
  </div>;
}

export default function ServerCreatorTiersTemplates(props: Props) {
  const { panel: { guild, session }, disabled, start, close } = props;
  const [templates, setTemplates] = useState<TierTemplate[] | null>();
  const [index, setIndex] = useState(0);
  const [choose, setChoose] = useState(false);
  const [attempt, retry] = useState(0);
  useEffect(() => {
    let mounted = true;
    setTemplates(undefined);
    void session.request<{ templates: TierTemplate[] }>("GET", `/guilds/${guild.id}/role-subscriptions/templates`).then((result) => {
      if (mounted) setTemplates(Array.isArray(result?.templates) ? result.templates.filter(usable) : null);
    }, () => { if (mounted) setTemplates(null); });
    return () => { mounted = false; };
  }, [guild.id, session, attempt]);
  const template = templates?.[index];
  return <Modal title={t("9QQ+i+")} size="large" onClose={() => choose ? setChoose(false) : close()}>
    <div className="creatorTierTemplates">
      <div className="creatorTierStack">
        <Text variant="body-sm/normal">{t("CvFFOv")}</Text>
        <Text variant="body-sm/normal">{tx("iQML2g", { creatorPortalUrl: "https://discord.com/creator-portal/learn-from-creators?tab=lightning-lessons" })}</Text>
        {templates === undefined && <Spinner />}
        {templates === null && <div className="creatorTierRow"><Text role="alert">{t("+gWbn7")}</Text>
          <Button size="small" variant="secondary" onClick={() => retry(attempt + 1)}>{t("w3ND8L")}</Button></div>}
        {templates?.map((row, i) => <button key={row.category} type="button" className="creatorTierChoice wc-focus-ring"
          disabled={choose} aria-pressed={i === index} onClick={() => setIndex(i)}>
          <img width={42} height={42} alt="" src={validIconChange(row.category_image, null) ? row.category_image : row.listings[0].image} />
          <Text variant="body-md/medium">{row.category}</Text>{i === index && <CheckmarkLargeIcon size="sm" />}
        </button>)}
        <Text variant="body-sm/normal">{t("jymUTC")}</Text>
        <Button variant="secondary" icon={PencilIcon} disabled={disabled || choose} onClick={() => start(tierDraft())}>{t("a3ycUX")}</Button>
      </div>
      {template && <Preview {...props} key={template.category} template={template} choose={choose} setChoose={setChoose} />}
    </div>
  </Modal>;
}
