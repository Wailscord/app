import { useMemo, type MouseEvent, type ReactNode } from "react";
import { Button, Clickable, Heading, Text, cx } from "@/components/common";
import { t } from "@/i18n";
import { EyeIcon, ImageWarningIcon, PaperIcon } from "@/icons";
import { Markdown, parseMessage } from "@/markdown";
import { channelPath, guildLandingChannel, navigate } from "@/router";
import { assetURL } from "@/utils/cdn";
import type { GuideRow } from "./guide";
import { guideThumbnail, messagePreview, useFirstMedia, useFirstMessage, type GuideMedia } from "./guideMedia";

const MEDIA_SIZE = 72;

interface ResourceProps {
  row: GuideRow;
  visit: (id: string, full: boolean, title: string) => void;
  scrollTo: (node: HTMLElement | null) => void;
}

function ResourceLink({ row: { item, channel, selected }, visit, scrollTo, className, children }: ResourceProps & { className: string; children: ReactNode }) {
  function open(event: MouseEvent) {
    if (event.target instanceof Element && event.target.closest("a, .mention, .spoiler")) return;
    visit(channel.id, event.shiftKey, item.title);
  }
  return <Clickable ref={selected ? scrollTo : undefined} className={cx(className, "wc-focus-ring")} aria-current={selected || undefined} onClick={open}>{children}</Clickable>;
}

function ResourceMedia({ media: { src, width, height, alt, warning } }: { media: GuideMedia }) {
  const scale = Math.min(1, MEDIA_SIZE / Math.min(width, height));
  return <div className="guideResource-media">
    <img src={src} alt={warning ? "" : alt} className={warning ? "obscured" : undefined}
      width={Math.min(MEDIA_SIZE, width * scale)} height={Math.min(MEDIA_SIZE, height * scale)} />
    {warning && <span className="guideResource-warning">
      {warning === "spoiler" ? <EyeIcon size="md" /> : <ImageWarningIcon size="lg" color="white" />}
    </span>}
  </div>;
}

function ResourceText({ row: { item, channel }, text }: { row: GuideRow; text: string }) {
  const nodes = useMemo(() => parseMessage(text), [text]);
  return <Text className={cx("guideResource-text", item.description && "markup")} variant="body-sm/normal" lineClamp={3}>
    <Markdown nodes={nodes} guildId={channel.guild_id} channelId={channel.id} />
  </Text>;
}

function ResourceCard(props: ResourceProps) {
  const { item, channel } = props.row;
  const message = useFirstMessage(channel);
  const media = useFirstMedia(message);
  const icon = guideThumbnail(item, false);
  const text = item.description || message && messagePreview(message);
  return <ResourceLink {...props} className="guideResource">
    <div className="guideResource-content">
      <Text variant="body-md/semibold" color="text-strong">{item.title}</Text>
      {text && <ResourceText row={props.row} text={text} />}
    </div>
    {icon ? <div className="guideResource-media"><img src={icon} width={MEDIA_SIZE} height={MEDIA_SIZE} alt="" /></div> : media && <ResourceMedia media={media} />}
  </ResourceLink>;
}

export function GuideResources({ rows, visit, scrollTo }: Omit<ResourceProps, "row"> & { rows: GuideRow[] }) {
  if (!rows.length) return null;
  return <section className="guideResources">
    <Heading level={3} variant="heading-lg/semibold">{t("xwY4La")}</Heading>
    {rows.map((row) => <ResourceCard key={row.channel.id} row={row} visit={visit} scrollTo={scrollTo} />)}
  </section>;
}

function SidebarResource(props: ResourceProps) {
  const { item, channel } = props.row;
  const media = useFirstMedia(useFirstMessage(channel));
  const image = guideThumbnail(item, false) ?? (media?.warning ? undefined : media?.src);
  return <ResourceLink {...props} className="guideSidebar-resource">
    {image ? <img src={image} alt="" /> : <span className="guideSidebar-placeholder"><PaperIcon size="xs" /></span>}
    <Text variant="body-sm/semibold" color="none">{item.title}</Text>
  </ResourceLink>;
}

export function SidebarResources({ rows, visit, scrollTo }: Omit<ResourceProps, "row"> & { rows: GuideRow[] }) {
  if (!rows.length) return null;
  return <div className="guideCard guideSidebar-card">
    <Heading level={3} variant="heading-sm/semibold">{t("xwY4La")}</Heading>
    <div className="guideSidebar-resources">
      {rows.map((row) => <SidebarResource key={row.channel.id} row={row} visit={visit} scrollTo={scrollTo} />)}
    </div>
  </div>;
}

export function GuideFinished({ guildId }: { guildId: string }) {
  return <div className="guideFinished">
    <Heading level={3} variant="heading-xl/semibold">{t("owvC9U")}</Heading>
    <img src={assetURL("159a09aadfe4a53d.svg")} alt="" />
    <div><Button fullWidth onClick={() => navigate(channelPath(guildId, guildLandingChannel(guildId)))}>{t("3iCBUn")}</Button></div>
  </div>;
}
