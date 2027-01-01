import { useEffect, useRef, useState } from "react";
import { Button, Modal, Spinner, Text } from "@/components/common";
import { t, tx } from "@/i18n";
import { CheckmarkSmallIcon, ExperimentalGameControllerLinkIcon, WarningIcon, WindowLaunchIcon } from "@/icons";
import { giftClaimError, giftRejection, type GiftLookup } from "@/stores/actions/giftRedemption";
import { DiscordAPIError } from "@/stores/actions/messages";
import type { PrivatePanelSession } from "@/stores/actions/privatePanelSession";
import { useGameApplicationCommands } from "@/stores/gameApplications";
import { useCurrentUser } from "@/stores/user";
import { storeAssetURL } from "@/utils/cdn";
import { useReceiptActions } from "@/views/gameProfile/commerce/Checkout";
import { useCommercePlatforms } from "@/views/gameProfile/commerce/Legal";
import { giftConfetti, useGiftSound, usePreloadedEmoji, type GiftEffects } from "./giftEffects";
import "@/views/gameProfile/commerce/commerce.css";

const taken = 50050, alreadyOwned = 50051;

interface Props {
  session: PrivatePanelSession;
  result: Extract<GiftLookup, { kind: "gift" }>;
  custom?: { message: string } & GiftEffects;
  close(): void;
}

export function GameGiftClaim({ session, result, custom, close }: Props) {
  const { gift } = result;
  const user = useCurrentUser();
  const commands = useGameApplicationCommands(gift.applicationId);
  const platforms = useCommercePlatforms(gift.applicationId);
  const actions = useReceiptActions(close, undefined, commands);
  const [claiming, setClaiming] = useState(false);
  const [claimed, setClaimed] = useState(false);
  const [failure, setFailure] = useState<unknown>();
  const lock = useRef(false), content = useRef<HTMLDivElement>(null);
  const message = custom?.message, emojiName = custom?.emojiName;
  useGiftSound(session, custom?.soundId, claimed);
  usePreloadedEmoji(emojiName);
  useEffect(() => { if (claimed) return giftConfetti(content.current?.closest(".modalContainer"), emojiName); }, [claimed, emojiName]);
  const { applicationName } = gift, linked = commands.hasAlreadyLinked;
  const error = failure ?? (claimed ? undefined : gift.redeemed ? new DiscordAPIError(400, { code: taken }) : giftClaimError(gift, user));
  const image = storeAssetURL(gift.applicationId, gift.image, 512);
  const launchable = commands.isLaunchable && !commands.isConnected;
  const busy = claiming || actions.busy;
  async function claim() {
    if (lock.current) return;
    lock.current = true; setClaiming(true);
    try { session.assertCurrent(); await result.accept(); setClaimed(true); }
    catch (reason) { setFailure(reason); }
    finally { lock.current = false; setClaiming(false); }
  }
  if (error) {
    const owned = error instanceof DiscordAPIError && error.code === alreadyOwned;
    return <Modal title={t(owned ? "uXnSGo" : "dMYg1c")} size="small" onClose={close} footer={<Button fullWidth onClick={close}>{t("WAI6xu")}</Button>}>
      <Text variant="body-md/normal" color="text-subtle" role="alert">{owned ? t(linked ? "TNRN/e" : "VkR30M", { applicationName }) : giftRejection(error)}</Text>
    </Modal>;
  }
  const launch = <Button fullWidth icon={WindowLaunchIcon} submitting={actions.busy} onClick={() => void actions.launch?.()}>{t("s+J8Dl")}</Button>;
  const footer = !commands.fetched ? undefined : claimed ? launchable ? launch : <Button fullWidth onClick={close}>{t("cpT0Cq")}</Button> :
    linked ? <Button fullWidth submitting={claiming} onClick={() => void claim()}>{t("go1e4x")}</Button> :
    commands.canStartAuthorization ? <Button fullWidth icon={ExperimentalGameControllerLinkIcon} submitting={actions.busy} onClick={() => void actions.authorize?.()}>{t("VDAhr+")}</Button> :
    launchable ? launch : undefined;
  const title = claimed ? gift.name : t("Bn1J+a");
  return <Modal aria-label={title} paddingSize="lg" className="gameCommerceReceipt" footer={footer} onClose={close} dismissable={!busy}
    onClosing={() => busy || actions.ignoreClose ? false : undefined}>
    {!commands.fetched ? <Spinner /> : <div className="gameCommerceReceiptContent" ref={content}>
      {image && <div className="gameCommerceReceiptGraphic"><img src={image} alt={gift.name} /></div>}
      <h2>{title}</h2>
      {claimed ? <>
        {gift.sender && <p>{t("6yrIzU", { sender: gift.sender })}</p>}
        {message && <Text variant="body-lg/semibold" color="text-subtle" dir="auto">{message}</Text>}
        <p role="status">{t("W2znvX", { skuName: gift.name, applicationName })}</p>
      </> : <>
        <p>{tx(linked ? "yqAKVO" : "vyAtfo", { applicationName, platforms_info: platforms })}</p>
        <div className={linked ? undefined : "gameCommerceReceiptWarning"}>
          {linked ? <CheckmarkSmallIcon size="xs" color="var(--icon-feedback-positive)" aria-hidden /> : <WarningIcon width={16} height={16} color="var(--icon-feedback-warning)" aria-hidden />}
          {t(linked ? "LV+CXH" : "Plv1Xk")}</div>
        {!linked && <>
          {!commands.canStartAuthorization && <p className="gameCommerceReceiptWarningText">{t("AYQq05", { applicationName })}</p>}
          <p className="gameCommerceReceiptDeadline">{t("TTj7ME", { numDays: 14 })}</p>
          {actions.showGameHint && <p className="gameCommerceReceiptGameHint">{t("HJJDr+")}</p>}
        </>}
      </>}
      {actions.error && <p role="alert">{actions.error}</p>}
    </div>}
  </Modal>;
}
