import { useState, type ReactNode } from "react";
import { Anchor, Button, Clickable, Modal, Text } from "@/components/common";
import type { Attachment, Embed, Message } from "@/discord/types";
import { showToast } from "@/extensions/registry";
import { t, tx } from "@/i18n";
import { CircleInformationIcon } from "@/icons";
import { getMessage, useCurrentUser } from "@/stores";
import { canReportRefusedMedia, reportFalsePositive, reportSenderFalsePositive, useSenderFalsePositive } from "@/stores/actions/falsePositives";
import { openAlert } from "@/views/menus/alert";
import { refreshed } from "@/stores/copyRefresh";
import { useDataRestrictions } from "@/stores/dataRestrictions";
import { getCurrentUserId, useUserStore } from "@/stores/user";
import { AgeVerification } from "@/views/familyCenter/AgeVerification";
import { openModal } from "@/views/menus/shared";
import { openSettings } from "@/views/settings/store";
import { sensitiveMedia } from "../constants";
import { openContentLink } from "@/markdown/links";
import "./sensitiveMedia.css";

const help = "https://support.discord.com/hc/articles/18210995019671";
const ageHelp = "https://support.discord.com/hc/articles/42178056096663";
const VERIFIED_TEEN = 2, INFERRED_TEEN = 5;

interface Flagged { attachments: Attachment[]; embeds: Embed[] }

function flaggedMedia(message: Message, url?: string): Flagged {
  const match = (item: { url?: string; flags?: number }) => sensitiveMedia(item.flags) && (url == null || item.url === url);
  return { attachments: message.attachments.filter(match), embeds: url == null ? message.embeds.filter(match) : [] };
}

interface Component { components?: unknown[]; component?: unknown; media?: unknown; file?: unknown; items?: unknown[]; accessory?: unknown; flags?: number;
  content_scan_metadata?: { flags?: number } }

function componentFlagged(value: unknown): boolean {
  if (value == null || typeof value !== "object") return false;
  const node = value as Component;
  return sensitiveMedia(node.content_scan_metadata?.flags) || [...node.components ?? [], ...node.items ?? [], node.component, node.accessory, node.media, node.file].some(componentFlagged);
}

export function hidesMedia(message: Message): boolean {
  if (message.author.id === getCurrentUserId()) return false;
  const { attachments, embeds } = flaggedMedia(message);
  return attachments.length > 0 || embeds.length > 0 || !!message.components?.some(componentFlagged) ||
    message.embeds.some((embed) => embed.components?.some(componentFlagged)) ||
    !!message.message_snapshots?.some(({ message: copy }) => copy.attachments?.some(({ flags }) => sensitiveMedia(flags)) || copy.embeds?.some(({ flags }) => sensitiveMedia(flags)));
}

export const canMarkNotSensitive = (message: Message, url?: string) => {
  const { attachments, embeds } = flaggedMedia(message, url);
  return message.author.id !== getCurrentUserId() && attachments.length + embeds.length > 0;
};

function FalsePositive({ report, preview, close }: { report: () => Promise<void>; preview?: { url: string; alt?: string; video?: boolean }; close(): void }) {
  const [busy, setBusy] = useState(false);
  async function confirm() {
    const owner = useUserStore.getState().authSession;
    setBusy(true);
    try {
      await report();
      if (useUserStore.getState().authSession !== owner) return;
      showToast(t("gFsTKu"), { kind: "success" });
      close();
    } catch {
      if (useUserStore.getState().authSession !== owner) return;
      showToast(t(refreshed("R0RpRX", "cS8bw3")), { kind: "error" });
      setBusy(false);
    }
  }
  return <Modal title={t("TPpVkI")} subtitle={t("z4du/I")} onClose={close} footer={<>
    <Button variant="secondary" disabled={busy} onClick={close}>{t("ETE/oC")}</Button>
    <Button submitting={busy} onClick={() => void confirm()}>{t("cY+Oob")}</Button>
  </>}>
    {preview && <div className="falsePositivePreview">{preview.video ? <video src={preview.url} controls /> : <img src={preview.url} alt={preview.alt ?? ""} />}</div>}
  </Modal>;
}

export function openMarkNotSensitive(message: Message, url?: string) {
  const { attachments, embeds } = flaggedMedia(message, url);
  if (!attachments.length && !embeds.length) return;
  const [file] = attachments, [embed] = embeds;
  const only = attachments.length + embeds.length === 1;
  const embedURL = embed?.video && embed.type !== "gifv" ? embed.video.proxy_url : embed?.thumbnail?.proxy_url ?? embed?.image?.proxy_url;
  const preview = only && file ? { url: file.proxy_url || file.url, alt: file.description ?? undefined, video: file.content_type?.startsWith("video/") }
    : only && embedURL ? { url: embedURL, video: !!embed?.video && embed.type !== "gifv" } : undefined;
  openModal((close) => <FalsePositive preview={preview} close={close} report={() => reportFalsePositive(message.channel_id, message.id,
    attachments.map(({ id }) => id), embeds.flatMap(({ id }) => typeof id === "string" ? [id] : []))} />);
}

function WhyHidden({ message, close }: { message: Message; close(): void }) {
  const me = useCurrentUser();
  const [verify, setVerify] = useState(false);
  const gated = useDataRestrictions((state) => (state.ageGates & 2) !== 0) && me?.age_verification_status !== 3 && me?.age_verification_status !== 4;
  const teen = gated && (me?.age_verification_status === VERIFIED_TEEN || me?.age_verification_status === INFERRED_TEEN);
  const adult = me?.nsfw_allowed === true;
  if (verify) return <AgeVerification onClose={close} />;
  const learn = () => openContentLink(help);
  const link = (href: string) => (children: ReactNode, key: string) => <Anchor key={key} href={href}>{children}</Anchor>;
  const text = teen ? tx("24JQP1", { handleOnTeenAgeGroupHook: ageHelp, $link: link(ageHelp) }) : gated ? t("3y2fov")
    : adult ? tx("kIEcIY", { handleOnHelpCenterHook: help, $link: link(help) }) : t("E/oQYL");
  const dismiss = <Button variant="secondary" onClick={close}>{t("bmbHPA")}</Button>;
  const falsePositive = !teen && !gated && canMarkNotSensitive(message);
  return <Modal title={t(gated ? "2t3DCx" : "sGW77l")} subtitle={text} onClose={close} footer={<>
    {gated && !teen ? <Button variant="secondary" onClick={learn}>{t("hvVgAZ")}</Button>
      : falsePositive ? <Button variant="secondary" onClick={() => { close(); openMarkNotSensitive(getMessage(message.channel_id, message.id) ?? message); }}>{t("GMeoVu")}</Button> : dismiss}
    {gated && !teen ? <Button onClick={() => setVerify(true)}>{t("DVywUB")}</Button>
      : adult && !teen ? <Button onClick={() => { openSettings("content-filters"); close(); }}>{t("9D+zGX")}</Button>
        : <Button onClick={learn}>{t("hvVgAZ")}</Button>}
  </>} />;
}

export function HiddenMediaNotice({ message }: { message: Message }) {
  return <Clickable className="hiddenMediaNotice" onClick={() => openModal((close) => <WhyHidden message={message} close={close} />)}>
    <CircleInformationIcon size="xs" /><Text tag="span" variant="body-xs/normal">{t("2aXnfa")}</Text>
  </Clickable>;
}

export function SenderFalsePositive({ message }: { message: Message }) {
  const refusal = useSenderFalsePositive(message.id);
  if (!refusal) return null;
  return <div className="senderFalsePositive"><Button variant="secondary" disabled={refusal.reported} onClick={() => {
    if (canReportRefusedMedia(message.id)) openModal((close) => <FalsePositive close={close} report={() => reportSenderFalsePositive(message.channel_id, message.id)} />);
    else openAlert({ title: t("iS/eFN"), body: t("YrjcgR") });
  }}>{t("4q1Elf")}</Button></div>;
}
