import { useId, useLayoutEffect, useRef, useState } from "react";
import { Anchor, Button, Modal, Text, Tooltip } from "@/components/common";
import { showToast } from "@/extensions/registry";
import { t } from "@/i18n";
import { ArrowAngleRightUpIcon, LinkIcon, SendMessageIcon, TicketIcon } from "@/icons";
import { useCurrentUser } from "@/stores/user";
import { storeAssetURL } from "@/utils/cdn";
import { rgbHex } from "@/utils/profileColors";
import { noDestination, useDestinations } from "@/views/chat/message/ForwardMessage";
import { ForwardPicker } from "@/views/chat/message/ForwardPicker";
import { messageLengthLimit } from "@/discord/nitroPerk";
import { EditInput } from "@/views/composer/EditInput";
import type { CommerceSKU } from "@/views/gameProfile/commerce/data";
import { copyText } from "@/views/menus/shared";
import { useAvatarPalette } from "@/views/profile/useAvatarPalette";
import { gameServerAddress } from "@/markdown/gameServers";
import { MAX_EMBED_SKUS, useEmbedBuilder } from "./embedSelection";
import { ShopPreview } from "@/screens/AppShell/ShopPreview";
import { embedIssue, sendEmbed, type ShareTarget } from "./sendEmbed";
import { ToolPage } from "./ToolPage";
import "./embedBuilder.css";

export function SKUImage({ sku, compact = false }: { sku: CommerceSKU; compact?: boolean }) {
  const social = sku.tenant_metadata?.social_layer;
  const src = storeAssetURL(sku.application_id, social?.card_image_asset_id ?? sku.thumbnail_asset_id, 512);
  const background = storeAssetURL(sku.application_id, social?.card_background_image_asset_id, 1024);
  const [first, second] = useAvatarPalette(background ? undefined : src);
  if (!src) return compact ? null : <div className="sdkEmbedTicket"><TicketIcon size="custom" width={80} height={80} color="white" aria-label={sku.name} /></div>;
  const backgroundImage = background ? `url("${background}")` : `linear-gradient(135deg, color-mix(in srgb, ${rgbHex(first)}, white 25%), ${rgbHex(second)})`;
  return <div className="sdkEmbedImage">
    <div className="sdkEmbedBackground" style={{ backgroundImage }} />
    <img src={src} alt={sku.name} draggable={false} />
  </div>;
}

function CopyLink({ onCopy, secondary = false, disabled = false }: { onCopy: () => void; secondary?: boolean; disabled?: boolean }) {
  return <Tooltip text={t("WqhZss")} labelChild={false}>
    <Button icon={LinkIcon} aria-label={t("WqhZss")} variant={secondary ? "secondary" : "brand"} disabled={disabled} onClick={onCopy} />
  </Tooltip>;
}

export function ShareEmbed({ share, onClose }: { share: ShareTarget; onClose: () => void }) {
  const { url } = share;
  const hosting = "server" in share;
  const collectible = "product" in share;
  const destinations = useDestinations(null, collectible);
  const [ids, setIds] = useState<string[]>([]);
  const [comment, setComment] = useState("");
  const [pending, setPending] = useState(false);
  const sending = useRef(false);
  const cancelled = useRef(false);
  const description = useId();
  const max = messageLengthLimit(useCurrentUser()?.premium_type) - url.length - 2;
  const selected = ids.flatMap((id) => destinations.find((row) => row.id === id) ?? []);
  const count = selected.length;
  const disabled = !count || comment.length > max || selected.some(embedIssue);
  const title = hosting ? share.server.name : collectible ? share.name : share.skus.length > 1 ? t("j7Go5A", { count: share.skus.length }) : share.skus[0].name;
  useLayoutEffect(() => {
    cancelled.current = false;
    return () => { cancelled.current = true; };
  }, []);
  const active = () => !cancelled.current && share.current();
  async function submit() {
    if (sending.current || disabled || !active()) return;
    sending.current = true;
    setPending(true);
    const ok = await sendEmbed(share, selected, comment, () => cancelled.current).catch(() => false);
    if (!active()) return;
    onClose();
    showToast(t(ok ? "kwmYkt" : "iufib1"), { kind: ok ? "success" : "error" });
  }
  if (!share.current()) return null;
  return <Modal title={t("+SkRRj")} subtitle={collectible || hosting ? undefined : t("yiaXeN")} className="forwardMessageModal"
    onClosing={() => { cancelled.current = true; }} onClose={onClose}
    footer={<>
      <EditInput channel={selected.find((row) => row.channel)?.channel ?? noDestination} mode="forward" value={comment}
        onChange={setComment} max={max} disabled={pending} submit={submit} cancel={onClose} />
      <CopyLink secondary onCopy={() => { if (active()) copyText(url, t("L/PwZf")); }} />
      <Button icon={SendMessageIcon} iconPosition="end" aria-describedby={count ? description : undefined}
        disabled={disabled || pending} submitting={pending} onClick={submit}>
        {count > 1 ? t("jWtYUm", { count }) : t("TXNS7S")}
      </Button>
    </>}>
    <span className="hiddenVisually" id={description}>{t("5X5Oe2", { names: selected.map((row) => row.name).join(", ") })}</span>
    <div inert={pending}><ForwardPicker issueFor={embedIssue} destinations={destinations} selected={selected} onChange={setIds} /></div>
    {hosting ? <div className="forwardPreview sdkEmbedPreview">
      <div className="sdkEmbedLink">
        <Text variant="body-md/medium" lineClamp={1}>{title}</Text>
        <Text variant="body-sm/medium" color="text-muted" lineClamp={1}>{[share.gameName, share.server.plan_name].filter(Boolean).join("  •  ")}</Text>
        <Text variant="body-sm/medium" color="text-muted" lineClamp={1}>{[gameServerAddress(share.server), share.server.region_name].filter(Boolean).join("  •  ")}</Text>
      </div>
      {share.cover && <img src={share.cover} width={48} height={64} alt="" />}
    </div> : <div className="forwardPreview sdkEmbedPreview">
      <div className="sdkEmbedLink">
        <Anchor href={url} title={title} onClick={(event) => { if (!active()) event.preventDefault(); }}>
          <Text variant="body-md/medium" color="text-link" lineClamp={1}>{title}</Text>
        </Anchor>
        <div className="sdkEmbedApplication"><LinkIcon size="xs" />
          <Text variant="body-sm/medium" color="text-muted">{collectible ? share.label : t("CqpEC+", { applicationName: share.applicationName })}</Text>
        </div>
      </div>
      {collectible ? <div className="shopSharePreview"><ShopPreview product={share.product} /></div> :
        <div className="sdkEmbedStack">{share.skus.map((sku) => <SKUImage key={sku.id} sku={sku} compact />)}</div>}
    </div>}
  </Modal>;
}

export function EmbedBuilder({ applicationId, onBack }: { applicationId: string; onBack: () => void }) {
  const builder = useEmbedBuilder(applicationId);
  const { session, selected = [], share } = builder ?? {};
  const count = selected.length;
  function cancel() {
    if (session && !session.draft) return;
    session?.close();
    onBack();
  }
  return <>
    <ToolPage title={t("Z3uXLR")} description={t("sS4xGd")} footer={<>
      <div className="sdkEmbedActions">
        <Button fullWidth icon={ArrowAngleRightUpIcon} disabled={!count} onClick={() => session?.share(selected)}>{t("ozurym")}</Button>
        <CopyLink disabled={!count} onCopy={() => {
          const url = session?.link(selected);
          if (url) copyText(url, t("L/PwZf"));
        }} />
      </div>
      <Button fullWidth variant="secondary" onClick={cancel}>{t("ETE/oC")}</Button>
    </>}>
      <div className="sdkEmbedSelection">
        <Text variant="body-xs/medium" color="text-subtle" role="status">{t("mmTvZn", { count, max: MAX_EMBED_SKUS })}</Text>
        {count > 0 && <div className="sdkEmbedGrid">{selected.map((sku) => <div key={sku.id} className="sdkEmbedItem"><SKUImage sku={sku} /></div>)}</div>}
      </div>
    </ToolPage>
    {share && <ShareEmbed share={share} onClose={cancel} />}
  </>;
}
