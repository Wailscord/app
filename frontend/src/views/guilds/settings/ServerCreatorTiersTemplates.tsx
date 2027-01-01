import { useEffect, useState } from "react";
import { Button, FormDivider, Heading, Modal, Spinner, Text } from "@/components/common";
import { InlineNotice } from "@/components/common/InlineNotice";
import { validIconChange } from "@/discord/roleIcons";
import type { Guild } from "@/discord/types";
import { t, tx } from "@/i18n";
import { CircleCheckIcon, PencilIcon, XSmallIcon } from "@/icons";
import type { CreatorPanelProps } from "@/stores/actions/serverCreator";
import { fromTemplate, templatePrices, tierDraft, type TemplateChannel, type TierDraft, type TierTemplate } from "@/stores/actions/serverCreatorTiersPolicy";
import { getGuildChannels } from "@/stores/channel";
import { getTheme, useUserSetting } from "@/stores/userSettings";
import { Permissions } from "@/utils/permissions";
import { rgbHex } from "@/utils/profileColors";
import { billingMoney } from "@/views/billing/data";
import { SubscribeSparkleIcon } from "@/views/roleSubscriptions/SubscribeSparkleIcon";
import { channelTypeIcon } from "../ChannelIcon";
import "./serverCreatorTemplates.css";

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

type Listing = TierTemplate["listings"][number];

function TemplateChannelRow({ channel, guild }: { channel: TemplateChannel; guild: Guild }) {
  const Icon = channelTypeIcon({ ...channel, guild_id: guild.id, permission_overwrites: [{ id: guild.id, type: 0, allow: "0", deny: String(Permissions.VIEW_CHANNEL) }] }, guild);
  return <div className="creatorTemplateRow"><Icon size="xs" color="var(--interactive-text-default)" />
    <div><Text variant="body-sm/normal">{channel.name}</Text><Text variant="body-xs/normal" color="text-muted">{channel.tagline}</Text></div>
    <SubscribeSparkleIcon size="custom" width={24} height={24} color="var(--creator-revenue-locked-channel-icon)" /></div>;
}

function TemplateDetails({ listing, guild }: { listing: Listing; guild: Guild }) {
  return <div className="creatorTemplateDetails">
    <div className="creatorTemplateInfo"><img src={listing.image} width={44} height={44} alt="" />
      <div><Heading variant="heading-sm/medium">{listing.name}</Heading><Text tag="span" variant="body-md/medium">{billingMoney(listing.price_tier, "usd")}</Text><Text tag="span" variant="body-xs/medium">/mo.</Text></div></div>
    <div className="creatorTemplateRole"><i style={{ backgroundColor: rgbHex(listing.role_color) }} /><img src={listing.image} width={16} height={16} alt="" /><Text variant="body-xs/medium">{listing.name}</Text></div>
    <Text variant="body-xs/normal" color="text-muted" className="creatorTemplateText">{listing.description}</Text>
    <FormDivider />
    <Heading variant="heading-xs/semibold">{t("CjC5XZ")}</Heading>
    <Text variant="body-xs/semibold" color="text-muted" className="creatorTemplateLabel">{t("rI43Wx")}</Text>
    {listing.channels.map((channel) => <TemplateChannelRow key={channel.id} channel={channel} guild={guild} />)}
    <Text variant="body-xs/semibold" color="text-muted" className="creatorTemplateLabel">{t("XqWRLj")}</Text>
    {listing.additional_perks.map((benefit, index) => <div key={index} className="creatorTemplateRow"><i /><Text tag="span" variant="body-sm/normal">{benefit.name}</Text></div>)}
  </div>;
}

function PriceChoice({ listing, prices, price, pick }: { listing: Listing; prices: number[]; price: number; pick(price: number): void }) {
  return <div className="creatorTemplateDetails">
    <Heading variant="heading-sm/semibold">{t("5WZ9Ct", { tierName: listing.name })}</Heading>
    <Text variant="body-sm/normal" color="text-muted" className="creatorTemplateNote">{t("5i7Uhb", { price: billingMoney(listing.price_tier, "usd") })}</Text>
    <div role="radiogroup" aria-label={t("Ibl4BR")}>{prices.map((value) => <button key={value} type="button" role="radio" aria-checked={value === price}
      className="creatorTemplatePrice wc-focus-ring" onClick={() => pick(value)}>
      {value === price ? <CircleCheckIcon size="custom" width={20} height={20} color="var(--brand-500)" secondaryColor="white" /> : <span className="creatorTemplateOpen" />}
      <span><Text tag="span" variant="body-sm/normal">{billingMoney(value, "usd")}</Text><Text tag="span" variant="body-xs/medium">/mo.</Text></span></button>)}</div>
  </div>;
}

function Preview({ template, panel, prices, occupied, disabled, start, choose, setChoose }: Props & {
  template: TierTemplate; choose: boolean; setChoose(value: boolean): void;
}) {
  const listing = template.listings[0];
  const alternatives = templatePrices(prices, occupied, listing.price_tier);
  const [picked, setPicked] = useState<number>();
  const price = choose ? alternatives.find((value) => value === picked) ?? alternatives[0] : listing.price_tier;
  const select = () => {
    if (!choose && alternatives.length) { setChoose(true); return; }
    if (!disabled && prices.includes(price) && !occupied.has(price)) start(fromTemplate(listing, getGuildChannels(panel.guild.id), price));
  };
  return <aside className="creatorTemplatePreview">
    {choose ? <PriceChoice listing={listing} prices={alternatives} price={price} pick={setPicked} /> : <TemplateDetails listing={listing} guild={panel.guild} />}
    <Button fullWidth onClick={select} disabled={disabled || !alternatives.length && (occupied.has(price) || !prices.includes(price))}>{t("1W7mCt")}</Button>
  </aside>;
}

function templateImage(template: TierTemplate, selected: boolean, light: boolean) {
  const image = selected ? template.category_image : light ? template.unselected_light_theme_category_image : template.unselected_dark_theme_category_image;
  return [image, template.category_image].find((src) => src != null && validIconChange(src, null)) ?? template.listings[0].image;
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
  const light = useUserSetting(getTheme) === "light";
  const back = () => choose ? setChoose(false) : close();
  return <Modal aria-label={t("9QQ+i+")} size="dynamic" className="creatorTemplateDialog" onClose={close}>
    <div className="creatorTemplates">
      <div className="creatorTemplateMain">
        {choose && <button type="button" className="creatorTemplateShade" aria-label={t("13/7kX")} onClick={back} />}
        <div className="creatorTemplateScroll">
          <Heading variant="heading-xl/semibold">{t("9QQ+i+")}</Heading>
          <Text variant="body-sm/normal">{t("CvFFOv")}</Text>
          <Text variant="body-sm/normal">{tx("iQML2g", { creatorPortalUrl: "https://discord.com/creator-portal/learn-from-creators?tab=lightning-lessons" })}</Text>
          {templates === undefined && <Spinner />}
          {templates === null && <InlineNotice type="critical" role="alert" action={{ text: t("w3ND8L"), onClick: () => retry(attempt + 1) }}>{t("+gWbn7")}</InlineNotice>}
          {!!templates?.length && <div className="creatorTemplateList">{templates.map((row, i) => <button key={row.category} type="button" className="creatorTemplateCard wc-focus-ring"
            disabled={choose} aria-pressed={i === index} onClick={() => setIndex(i)}>
            <img alt="" src={templateImage(row, i === index, light)} />
            <span><Heading variant="heading-sm/medium" color={i === index ? undefined : "text-muted"}>{row.category}</Heading>
              {i === index && <CircleCheckIcon size="md" color="var(--brand-500)" secondaryColor="white" />}</span>
          </button>)}</div>}
        </div>
        <Text variant="body-sm/normal">{t("jymUTC")}</Text>
        <Button variant="secondary" icon={PencilIcon} disabled={disabled || choose} onClick={() => start(tierDraft())}>{t("a3ycUX")}</Button>
      </div>
      {template && <Preview {...props} key={template.category} template={template} choose={choose} setChoose={setChoose} />}
      <button type="button" className="creatorTemplateClose wc-focus-ring" aria-label={t("ti7FrI")} onClick={back}><XSmallIcon size="xxs" /></button>
    </div>
  </Modal>;
}
