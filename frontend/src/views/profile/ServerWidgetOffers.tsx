import { Browser } from "@wailsio/runtime";
import { useId, useMemo, useRef, useState } from "react";
import { Button, Heading, Modal, Text, Tooltip } from "@/components/common";
import type { User } from "@/discord/types";
import { showToast } from "@/extensions/registry";
import { t, tx, type TagHandler } from "@/i18n";
import { XLargeIcon } from "@/icons";
import { isMock } from "@/platform/native";
import { navigateToGuild } from "@/router";
import { useGuild } from "@/stores/guild";
import { useMember, useMemberColor } from "@/stores/member";
import { getCurrentUserId, useUser } from "@/stores/user";
import { useUserSetting } from "@/stores/userSettings";
import { displayAvatarURL } from "@/utils/cdn";
import { roleGradientCSS } from "@/utils/colors";
import { userName } from "@/utils/names";
import { snowflake } from "@/utils/snowflake";
import { useProjectAccess } from "@/views/conjure/projectIndex";
import { useLocalPrefs } from "@/views/settings/prefs";
import { hideInstantInvites, redactInvites, useStreamerMode } from "@/views/settings/streamerMode";
import { ApplicationWidget } from "./ProfileBoardApplication";
import { dismissServerWidgets, serverWidgetDismissed, type ServerWidget } from "./serverBoardWidgets";
import { openUserProfileModal } from "./UserProfileModal";

export function useWidgetLabel() {
  return useStreamerMode(hideInstantInvites) ? redactInvites : plain;
}
function plain(name: string) { return name; }

interface OfferProps {
  offer: ServerWidget;
  disabled: boolean;
  review: (widget: ServerWidget) => void;
  closeBoard: () => void | false;
}

function Creator({ user, guildId, name, open }: { user: User; guildId: string; name: string; open: () => void }) {
  const color = useMemberColor(guildId, user.id);
  const colored = useLocalPrefs((s) => s.roleStyle === "username" && !s.desaturateUserColors) ? color : null;
  const style = colored?.colors ? { color: "transparent", backgroundImage: roleGradientCSS(colored.colors), backgroundClip: "text" } : { color: colored?.color };
  return <Text variant="body-sm/normal" color="text-subtle" lineClamp={1}>{tx("9Gdk53", { name, creatorHook: (_, key) =>
    <button key={key} type="button" className="anchorUnderlineOnHover wc-focus-ring" onClick={open}>
      <Text tag="span" variant="body-sm/medium" color="none" style={style}>{name}</Text>
    </button> })}</Text>;
}

function Suggestion({ offer, disabled, review, closeBoard }: OfferProps) {
  const { app, config, guildId } = offer;
  const heading = useId();
  const guild = useGuild(guildId);
  const creatorId = useProjectAccess(guildId) ? offer.ownerId : undefined;
  const creator = useUser(creatorId);
  const member = useMember(guildId, creatorId);
  const text = useWidgetLabel();
  const { pending, dismiss } = useDismiss([offer], disabled);
  if (!guild) return null;
  const applicationName = text(app.name), label = t("HQDNpU", { applicationName });
  const openServer: TagHandler = (children, key) => <button key={key} type="button" className="anchorUnderlineOnHover wc-focus-ring" onClick={() => {
    if (offer.current() && closeBoard() !== false) navigateToGuild(guildId);
  }}>{children}</button>;
  function openCreator() {
    if (creator && offer.current() && closeBoard() !== false) openUserProfileModal(creator.id, guildId);
  }
  return <section className="up-serverOffer up-boardWidget up-boardApp" aria-labelledby={heading}>
    <div className="up-serverOfferHeader">
      <Text tag="h3" id={heading} variant="body-sm/medium" color="text-subtle" lineClamp={1}>{applicationName}</Text>
      <Tooltip text={label} labelChild={false}><button type="button" className="up-serverOfferDismiss wc-focus-ring" aria-label={label}
        aria-disabled={disabled || pending} onClick={() => void dismiss()}><XLargeIcon size="xs" color="currentColor" aria-hidden /></button></Tooltip>
    </div>
    <ApplicationWidget application={app} config={config} />
    <div className="up-serverOfferBar">
      {creator && <img width={32} height={32} src={displayAvatarURL(creator, member, guildId, false, 64)} alt="" />}
      <div className="up-serverOfferLines">
        {creator && <Creator user={creator} guildId={guildId} name={text(member?.nick || userName(creator))} open={openCreator} />}
        <Text variant="body-xs/normal" color="text-subtle" lineClamp={1}>{tx("CbSGXO", { guildName: text(guild.name), serverHook: openServer })}</Text>
      </div>
      <Button size="small" disabled={disabled || pending} onClick={() => review(offer)}>{t("j6ztO0")}</Button>
    </div>
  </section>;
}

function useDismiss(offers: ServerWidget[], disabled: boolean) {
  const [pending, setPending] = useState(false);
  async function dismiss() {
    const current = offers.filter(offer => offer.current());
    if (pending || disabled || !current.length) return;
    setPending(true);
    try { await dismissServerWidgets(current); }
    catch { if (current.some(offer => offer.current())) showToast(t("F8FvUy"), { kind: "error" }); }
    finally { setPending(false); }
  }
  return { pending, dismiss };
}

export function ServerOffers({ offers, disabled, ...props }: Omit<OfferProps, "offer"> & { offers: ServerWidget[] }) {
  const heading = useId();
  const dismissed = useUserSetting(() => offers.filter(({ app }) => serverWidgetDismissed(app.id)).map(({ app }) => app.id).join());
  const visible = useMemo(() => {
    const ids = new Set(dismissed.split(","));
    return offers.filter(({ app }) => !ids.has(app.id));
  }, [offers, dismissed]);
  const { pending, dismiss } = useDismiss(visible, disabled);
  if (!visible.length) return null;
  return <section className="up-serverOffers" aria-labelledby={heading}>
    <div className="up-serverOffersHeader">
      <Text id={heading} tag="h3" variant="body-md/medium" color="text-default">{t("oHPXDU")}</Text>
      <Button variant="secondary" size="small" disabled={disabled || pending} onClick={() => void dismiss()}>{t("6qX6RH")}</Button>
    </div>
    {visible.map(offer => <Suggestion key={offer.applicationId} offer={offer} disabled={disabled || pending} {...props} />)}
  </section>;
}

export function useOfferGroups(offers: ServerWidget[]) {
  return useMemo(() => {
    const groups = new Map<string, ServerWidget[]>();
    for (const offer of offers) {
      const existing = groups.get(offer.guildId);
      if (existing) existing.push(offer);
      else groups.set(offer.guildId, [offer]);
    }
    return [...groups];
  }, [offers]);
}

export function ReviewServerWidget({ offer, close }: { offer: ServerWidget; close: () => void }) {
  const guild = useGuild(offer.guildId);
  const text = useWidgetLabel();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const account = useRef(getCurrentUserId()).current;
  if (!guild || !offer.current()) return null;
  async function open() {
    if (busy || !offer.current() || !snowflake(account) || getCurrentUserId() !== account) return;
    setBusy(true);
    try {
      if (!isMock) await Browser.OpenURL(`https://discord.com/users/${account}`);
      if (offer.current()) close();
    } catch { setError(true); }
    finally { setBusy(false); }
  }
  return <Modal title={t("SERVER_WIDGET_APPROVAL")} size="small" onClose={close} className="up-serverReview" dismissable={!busy} footer={<>
    <Button disabled={busy} variant="secondary" onClick={close}>{t("4gTnU0")}</Button>
    <Button disabled={busy} submitting={busy} onClick={() => void open()}>{t("8L5bZG")}</Button>
  </>}>
    <Heading variant="heading-md/semibold">{text(offer.app.name)}</Heading>
    <Text variant="body-sm/normal" color="text-subtle">{text(guild.name)}</Text>
    <Text>{t("SERVER_WIDGET_GUIDE")}</Text>
    <Text variant="body-sm/normal" color="text-subtle">{t("2tnen+")}</Text>
    {error && <Text role="alert" color="text-feedback-critical">{t("CONJURE_OPEN_FAILED")}</Text>}
  </Modal>;
}
