import { useState, type CSSProperties, type MouseEvent, type ReactNode } from "react";
import type { Channel, Component, Emoji, Message } from "@/discord/types";
import { Button, ContextMenu, openContextMenu, Tooltip } from "@/components/common";
import type { DirectoryApplication } from "@/discord/appDirectory";
import { defaultSelection, type SelectComponent } from "@/discord/interactionModal";
import { ShopIcon, WindowLaunchIcon } from "@/icons";
import { Markdown, parseMessage } from "@/markdown";
import { contentLink } from "@/markdown/links";
import { t } from "@/i18n";
import { proxied } from "@/platform/native";
import { canInteractComponent, interactComponent } from "@/stores/actions";
import { getChannel, getCurrentUser } from "@/stores";
import { useAccess } from "@/stores/channelAccess";
import { useApplicationTestMode } from "@/stores/testMode";
import { openAppStore } from "@/views/discoverApps/actions";
import { productLabel, useCurrentProduct } from "@/views/discoverApps/Products";
import { previewPlan, storePreview } from "@/views/discoverApps/storePreviews";
import { copyText } from "@/views/menus/shared";
import { useMessageApplication } from "./AppDirectoryEmbeds";
import { intToHex } from "@/utils";
import { InteractionSelect } from "./InteractionSelect";
import { AccessoryEmoji } from "./emoji";
import { Attachments, FileCard, ObscuredMedia } from "./attachments";
import { hasFlag, MessageFlags } from "../constants";
import { ComponentOverflow } from "./ComponentOverflow";
import { ComponentPanels } from "./ComponentPanels";
import { ACTIVITY_COMPONENT, isSharedActivity } from "./sharedActivity";
import { SharedActivity } from "./SharedActivityCard";
import { MediaViewer } from "./media";
import { useAttachment } from "./AttachmentActions";
import "./components.css";
import { componentAttachment } from "./componentAttachment";
import { animatedImage } from "./postedGif";
import { GifPreview, PostedGifStar } from "./PostedGifControls";
import { CheckpointMessage } from "@/views/checkpoint/CheckpointCard";

export interface ComponentMedia { url: string; proxy_url?: string; width?: number; height?: number; content_type?: string; flags?: number }
export interface MessageComponent extends SelectComponent {
  label?: string; style?: number; emoji?: Emoji; url?: string; sku_id?: string;
  content?: string; accent_color?: number; spoiler?: boolean; accessory?: Component; leading_accessory?: Component; trailing_accessory?: Component;
  media?: ComponentMedia; items?: { media: ComponentMedia; description?: string; spoiler?: boolean }[];
  file?: ComponentMedia; name?: string; size?: number; divider?: boolean; spacing?: number; description?: string;
}

interface ActionProps {
  message: Message;
  component: MessageComponent;
  disabled: boolean;
}

function openLinkMenu(event: MouseEvent, url: string) {
  openContextMenu(event, (close) => <ContextMenu aria-label={t("tvTXy8")} onClose={close} items={[
    { type: "item", id: "copy", label: t("uHhnfa"), action: () => copyText(url) },
  ]} />);
}

function PremiumProduct({ app, message, skuId, disabled }: { app: DirectoryApplication; message: Message; skuId: string; disabled: boolean }) {
  const allowAdult = useAccess(() => getCurrentUser()?.nsfw_allowed === true && getChannel(message.channel_id)?.nsfw === true);
  const { data } = storePreview.useResult(app.id, allowAdult);
  const row = data && (data.items.find((item) => item.sku.id === skuId) ?? data.plans.find((item) => item.sku.id === skuId));
  const { data: plan } = previewPlan.useResultWhen(!!row?.scope, skuId);
  const product = useCurrentProduct(row && { ...row, plan: plan ?? row.plan });
  if (!data) return <Button size="small" variant="brand" className="componentButton" submitting>{t("ZTNur7")}</Button>;
  const available = !!product && product.state !== "unavailable" && !!(product.scope ? product.plan : product.sku.price);
  const label = available ? t("c6Q+B3", { skuName: product.sku.name, price: productLabel({ ...product, state: "available" }, true) }) : t("CHa0vN");
  return <Button size="small" variant="brand" className="componentButton" icon={ShopIcon} disabled={disabled || !available} onClick={() => {
    if (available) openAppStore(app, { guildId: getChannel(message.channel_id)?.guild_id ?? undefined,
      selection: { product, purchase: false, authorization: useApplicationTestMode.getState().authorizationGeneration } });
  }}>{label}</Button>;
}

function PremiumButton({ message, component, disabled }: ActionProps) {
  const app = useMessageApplication(message.application_id ?? message.author.id, true);
  return app && component.sku_id ? <PremiumProduct app={app} message={message} skuId={component.sku_id} disabled={disabled || !!component.disabled} />
    : <Button size="small" variant="brand" className="componentButton" disabled>{t("CHa0vN")}</Button>;
}

function ComponentButton({ message, component, disabled }: ActionProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const style = component.style ?? 2;
  if (style === 6) return <PremiumButton message={message} component={component} disabled={disabled} />;
  const variant = style === 1 ? "brand" : style === 3 ? "success" : style === 4 ? "danger" : "secondary";
  const click = async () => {
    setBusy(true); setError(null);
    try { await interactComponent(message, component); }
    catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)); }
    finally { setBusy(false); }
  };
  const content = <>{component.emoji && <AccessoryEmoji emoji={component.emoji} size={20} />}{component.label && <span className="buttonLabel">{component.label}</span>}
    {style === 5 && <WindowLaunchIcon size="xs" />}</>;
  if (style === 5) return <a className="button secondary sm hasText wc-focus-ring componentButton" aria-disabled={component.disabled}
    onContextMenu={(event) => { if (component.url) { event.stopPropagation(); openLinkMenu(event, component.url); } }} {...contentLink(component.disabled ? undefined : component.url)}>
    <span className="buttonChildrenWrapper"><span className="buttonChildren body-sm/medium"><span className="buttonText">{content}</span></span></span>
  </a>;
  return <div className="componentButtonWrapper">
    <Button size="small" variant={variant} className="componentButton" disabled={disabled || component.disabled || !component.custom_id || busy}
      submitting={busy} onClick={() => void click()}>{content}</Button>
    {error && <span className="accessoryError" role="alert">{error}</span>}
  </div>;
}

function ComponentSelect({ component, message, disabled }: ActionProps) {
  const [selected, setSelected] = useState(() => defaultSelection(component));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const select = async (next: string[]) => {
    setSelected(next);
    if (next.length < (component.min_values ?? 1)) return;
    setBusy(true); setError(null);
    try { await interactComponent(message, component, next); }
    catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)); }
    finally { setBusy(false); }
  };
  return <div className="componentSelectWrapper">
    <InteractionSelect component={component} context={message} selected={selected} disabled={disabled || !!component.disabled || !component.custom_id || busy}
      loading={busy} onChange={(next) => void select(next)} />
    {error && <span className="accessoryError" role="alert">{error}</span>}
  </div>;
}

function ComponentThumbnail({ component, message }: { component: MessageComponent; message: Message }) {
  const [open, setOpen] = useState<string | null>(null);
  const attachment = component.media && componentAttachment(component.media, 0, message, component.description, component.spoiler);
  const { onContextMenu } = useAttachment(attachment);
  if (!attachment) return null;
  const gif = animatedImage(attachment);
  const label = attachment.description || attachment.filename || t("6x6fVg");
  const show = () => setOpen(attachment.url);
  return <ObscuredMedia media={attachment} blurred>
    <Tooltip text={attachment.description ?? ""} shouldShow={!!attachment.description}>
      {gif ? <span><GifPreview className="componentThumbnailButton" imageClassName="componentThumbnail" gif={gif} label={label} onContextMenu={onContextMenu} open={show} /></span>
        : <button className="componentThumbnailButton" onContextMenu={onContextMenu} onClick={show}><img className="componentThumbnail" src={proxied(attachment.proxy_url)} alt={label} /></button>}
    </Tooltip>
    {gif && <PostedGifStar gif={gif} />}
    {open === attachment.url && <MediaViewer item={attachment} onClose={() => setOpen(null)} />}
  </ObscuredMedia>;
}

interface NodeContext { message: Message; disabled: boolean; shareChannel?: Channel; spoiler?: boolean }

function ComponentNode({ raw, context }: { raw: Component; context: NodeContext }) {
  const { message, disabled } = context;
  const component = raw as MessageComponent;
  const render = (children: Component[] = []): ReactNode => children.map((child, index) =>
    <ComponentNode key={child.id ?? index} raw={child} context={context} />);
  const trailing = component.accessory ?? component.trailing_accessory;
  const file = component.type === 13 && component.file ? componentAttachment(component.file, 0, message, component.description, component.spoiler) : null;
  switch (component.type) {
    case 1: return <div className="componentActionRow">{render(component.components)}</div>;
    case 2: return <ComponentButton message={message} component={component} disabled={disabled} />;
    case 3: case 5: case 6: case 7: case 8: return <ComponentSelect key={defaultSelection(component).join()} component={component} message={message} disabled={disabled} />;
    case 9: case 29: {
      const inline = !!component.leading_accessory || trailing?.type !== 11;
      const accessory = trailing && <ComponentNode raw={trailing} context={context} />;
      return <div className={`componentSection${inline ? " inline" : ""}`}>
        {component.leading_accessory && <ComponentNode raw={component.leading_accessory} context={context} />}
        {!inline && <div className="componentSectionFloat">{accessory}</div>}
        <div className="componentSectionText">{render(component.components)}</div>
        {inline && accessory}
      </div>;
    }
    case 10: return <div className="componentTextDisplay markup"><Markdown nodes={parseMessage(component.content ?? "")} guildId={message.guild_id} channelId={message.channel_id} /></div>;
    case 11: return <ComponentThumbnail component={component} message={message} />;
    case 12: return <Attachments componentGallery attachments={(component.items ?? []).map((item, index) => componentAttachment(item.media, index, message, item.description, component.spoiler || item.spoiler))} />;
    case 13: return file && <ObscuredMedia media={file} blurred><FileCard attachment={{ ...file, filename: (component.name ?? file.filename) || t("GnuJ5u"), size: component.size ?? file.size }} /></ObscuredMedia>;
    case 14: return <div className={`componentSeparator${component.divider === false ? " noDivider" : ""}${component.spacing === 2 ? " large" : ""}`} />;
    case ACTIVITY_COMPONENT:
      if (!context.shareChannel || !isSharedActivity(raw.content_inventory_entry)) return null;
      return <SharedActivity message={message} channel={context.shareChannel} entry={raw.content_inventory_entry}
        spoiler={context.spoiler || !!component.spoiler} />;
    case 17: return <ObscuredMedia spoiler={component.spoiler} blurred>
      <div className={`componentContainer${component.accent_color != null ? " accented" : ""}`}
        style={component.accent_color != null ? { "--component-accent": intToHex(component.accent_color) ?? undefined } as CSSProperties : undefined}>
        {render(component.components)}
      </div>
    </ObscuredMedia>;
    case 20:
      if (!context.shareChannel) return null;
      return <CheckpointMessage message={message} channel={context.shareChannel} component={raw}
        spoiler={context.spoiler || !!component.spoiler} />;
    case 24: return <ComponentPanels component={raw} render={render} />;
    case 25: return <ComponentOverflow component={raw} message={message} disabled={disabled || !!component.disabled} />;
    default: return null;
  }
}

export function MessageComponents({ message, components, disabled = false, embedded = false, channel, spoiler }: {
  message: Message; components: Component[]; disabled?: boolean; embedded?: boolean; channel?: Channel; spoiler?: boolean;
}) {
  const readOnly = useAccess(() => embedded || disabled || !canInteractComponent(message));
  const card = embedded || hasFlag(message.flags, MessageFlags.IS_COMPONENTS_V2);
  const context = { message, disabled: readOnly, shareChannel: embedded || disabled ? undefined : channel, spoiler };
  return <div className={`messageComponents${card ? " isComponentsV2" : ""}`}>
    {components.map((component, index) => <ComponentNode key={component.id ?? index} raw={component} context={context} />)}
  </div>;
}
