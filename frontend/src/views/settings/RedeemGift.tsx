import { Browser } from "@wailsio/runtime";
import { useEffect, useId, useRef, useState, type SubmitEvent } from "react";
import { Button, Heading, Modal, Text, TextInput } from "@/components/common";
import { useReducedMotion } from "@/components/common/useReducedMotion";
import { GiftIcon } from "@/icons";
import { t, tx } from "@/i18n";
import { nameToSurrogate, surrogateToName } from "@/markdown/emoji";
import { emojiImageURL } from "@/markdown/emojiImage";
import { isMock } from "@/platform/native";
import { ShopPreview } from "@/screens/AppShell/ShopPreview";
import { navigate } from "@/router";
import { useExperimentBucket } from "@/stores/experiments";
import { giftInLibrary, useLibraryStore } from "@/stores/library";
import { useCurrentUser } from "@/stores/user";
import { applyShopProduct, Kind } from "@/stores/actions/shop";
import { DiscordAPIError } from "@/stores/actions/messages";
import { giftClaimError, giftRejection, resolveInventoryGift, type GiftBilling, type GiftDetails, type GiftLookup } from "@/stores/actions/giftRedemption";
import type { PrivatePanelSession } from "@/stores/actions/privatePanelSession";
import { assetURL } from "@/utils/cdn";
import { snowflake } from "@/utils/snowflake";
import { loadCatalog } from "@/views/audio/soundLibrary";
import { useAudio } from "@/views/audio/media";
import { playSoundboard, soundboardVolume } from "@/views/audio/soundPreview";
import { GiftArt } from "@/views/billing/gifting/GiftOptions";
import { GameCommerceReceipt } from "@/views/gameProfile/commerce/Checkout";
import { GameGiftClaim } from "./GameGiftClaim";
import { RedeemGiftCard } from "./RedeemGiftCard";
import { closeSettings } from "./store";
import { useStreamerMode } from "./streamerMode";
import { Category } from "./ui";
import "./giftInventory.css";

interface Props { session: PrivatePanelSession; billing: GiftBilling; onCredit(): void }

export function RedeemGift({ session, billing, onCredit }: Props) {
  const cards = useExperimentBucket("2026-02-gift-cards") === 1;
  const masked = useStreamerMode((s) => s.enabled);
  const [code, setCode] = useState("");
  const [result, setResult] = useState<GiftLookup>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const id = useId();
  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!code.trim() || pending.current || result) return;
    pending.current = true; setBusy(true); setError("");
    try {
      const response = await resolveInventoryGift(session, code, cards);
      session.assertCurrent();
      setResult(response);
      if (response.kind !== "promotion") setCode("");
    } catch (reason) {
      setError(reason instanceof DiscordAPIError && (reason.status === 429 || reason.code === 590009 || reason.code === 590011)
        ? giftRejection(reason) : t("Y11a2u"));
    } finally { pending.current = false; setBusy(false); }
  }
  const close = () => setResult(undefined);
  return <Category id="redeem-gift" title={t("il+VCo")}>
    <form className="inventoryRedeem" onSubmit={submit}>
      <div>
        <Text tag="label" htmlFor={id} variant="body-md/medium" color="text-strong">{t("hVEn/j")}</Text>
        <Text id={`${id}-hint`} variant="body-sm/normal" color="text-subtle">{t("epHMtp")}</Text>
      </div>
      <div className="inventoryCodeRow">
        <div><TextInput id={id} aria-describedby={`${id}-hint`} type={masked ? "password" : "text"} value={code} disabled={busy}
          spellCheck={false} autoComplete="off" autoCapitalize="off" autoCorrect="off" placeholder="WUMP-AAAAA-BBBBB-CCCCC"
          onChange={(value) => { setCode(value); setError(""); close(); }} error={error || undefined}
          helperText={result?.kind === "promotion" ? tx("gPt3PE", {
            $link: (label, key) => <button key={key} type="button" className="anchor anchorUnderlineOnHover" onClick={() => {
              session.assertCurrent();
              if (!isMock) void Browser.OpenURL(result.url);
            }}>{label}</button>,
          }) : undefined} /></div>
        <Button type="submit" submitting={busy} disabled={!code.trim() || !!result}>{t("KIpp7M")}</Button>
      </div>
    </form>
    {result?.kind === "card" && cards && <RedeemGiftCard session={session} billing={billing} initial={result.initial} close={close} onCredit={onCredit} />}
    {result?.kind === "gift" && <AcceptGift session={session} result={result} close={close} />}
  </Category>;
}

function received(gift: GiftDetails) {
  const { plan, skuId } = gift;
  if (!plan) return t("3CPsbo", { skuName: gift.name });
  if (plan.agreement != null) return t("fdrOGN");
  const key = skuId === "521847234246082599" ? plan.monthly ? "O2bEOt" : "ZEvHF+"
    : skuId === "521846918637420545" ? plan.monthly ? "gjKbF4" : "GIe7Bw" : "5ayf7w";
  return t(key, { intervalCount: plan.count });
}

function confirmGift(gift: GiftDetails, custom: boolean) {
  const { plan, name, sender, product } = gift;
  const action = t(custom ? "n6I6k4" : plan ? "wQ1FHy" : "OgpR0c");
  if (plan?.agreement != null) return {
    title: t("lhj054", { name: sender }),
    body: plan.agreement && t(plan.monthly ? "p3wUY4" : "RdrnRc"),
    action,
  };
  if (custom && sender && product) {
    const key = product.type === Kind.decoration ? "SKduyh" : product.type === Kind.effect ? "1w42T2"
      : product.type === Kind.nameplate ? "vFiQlU" : product.type === Kind.frame ? "UH/EQL" : "U4Ko2y";
    return { title: t(key, { sender }), body: null, action };
  }
  if (custom && sender && plan) return {
    title: plan.monthly && plan.count > 1 ? t("E7QYGI", { sender, intervalCount: plan.count })
      : t("0UR0u4", { sender, timeInterval: t(plan.monthly ? "FPybU7" : "tfqrhj") }),
    body: null, action,
  };
  return {
    title: plan ? t("2VN4N9", { skuName: name }) : t("RmamAI"),
    body: plan ? tx(plan.monthly ? "P9eTKt" : "d8rUdy", { skuName: name, intervalCount: plan.count }) : t("l6Ea4Z", { skuName: name }),
    action,
  };
}

function giftCopy(gift: GiftDetails, step: string, custom: boolean, recipientDisplayName?: string) {
  if (step === "open") return { title: t("xHzRub", { recipientDisplayName }), body: gift.sender && t("DDO4Wz", { sender: gift.sender }), action: t("F8ktci") };
  if (step === "success") return { title: t(gift.plan ? "1C2BG/" : "+BNMcF", { skuName: gift.name }), body: received(gift), action: t(gift.plan ? "ex5TKr" : "OOkjql") };
  return confirmGift(gift, custom);
}

function GiftBurst({ emojiName }: { emojiName?: string }) {
  const emoji = emojiName && (surrogateToName(emojiName) ? emojiName : nameToSurrogate(emojiName));
  const src = emoji && emojiImageURL(emoji);
  return <div className="inventoryGiftBurst" aria-hidden>
    {Array.from({ length: 12 }, (_, i) => <span key={i} style={{ transform: `rotate(${i * 30}deg)` }}>
      {src ? <img src={src} width={24} height={24} alt="" /> : <i />}
    </span>)}
  </div>;
}

async function playGiftSound(session: PrivatePanelSession, id: string, controller: AbortController) {
  function audible() {
    session.assertCurrent();
    const audio = useAudio.getState();
    return !controller.signal.aborted && !audio.deafened && audio.outputVolume > 0 && soundboardVolume() > 0;
  }
  if (!audible()) return;
  const { default_sounds } = await loadCatalog();
  const sound = default_sounds.find((item) => item.sound_id === id && item.available !== false);
  if (sound && sound.volume > 0 && audible()) await playSoundboard({ id, volume: sound.volume }, controller, audible);
}

interface AcceptGiftProps {
  session: PrivatePanelSession;
  result: Extract<GiftLookup, { kind: "gift" }>;
  close(): void;
  custom?: { message: string; emojiName?: string; soundId?: string };
  onWrongAccount?(): void;
}

export function AcceptGift(props: AcceptGiftProps) {
  return props.result.gift.gameItem ? <GameGiftClaim {...props} message={props.custom?.message} /> : <AcceptDiscordGift {...props} />;
}

function GiftPreview({ gift, step }: { gift: GiftDetails; step: string }) {
  const reduced = useReducedMotion();
  const done = step === "success" || step === "error";
  const { style } = gift;
  if (gift.product) return <ShopPreview product={gift.product} active={!reduced && !done} />;
  if (!done && style != null && style >= 1 && style <= 7) return <GiftArt style={style} size={168} selected={step === "confirm"} />;
  return gift.plan ? <img className="inventoryGiftIcon" alt="" src={assetURL("0a42f21f13b4957e.svg")} /> : <GiftIcon size="custom" width={60} height={60} />;
}

function AcceptDiscordGift({ session, result, close, custom, onWrongAccount }: AcceptGiftProps) {
  const user = useCurrentUser();
  const reduced = useReducedMotion();
  const { gift } = result;
  const personalized = custom != null || gift.styled;
  const [stage, setStep] = useState(personalized && !gift.product ? "open" : "confirm");
  const [failure, setFailure] = useState<unknown>();
  const pending = useRef(false);
  const audio = useRef<AbortController | null>(null);
  const denied = stage === "open" || stage === "confirm" ? giftClaimError(gift, user) : undefined;
  const step = denied ? "error" : stage;
  const reason = denied ?? failure;
  const owned = useLibraryStore(() => !!user && giftInLibrary(gift, user));
  const error = !reason ? undefined : owned ? tx("5zyz9y", { $link: (children, key) =>
    <button key={key} type="button" className="anchor anchorUnderlineOnHover" onClick={openLibrary}>{children}</button> }) : giftRejection(reason);
  const soundId = custom?.soundId;
  useEffect(() => {
    if (step !== "confirm" || !snowflake(soundId)) return;
    const controller = new AbortController();
    audio.current = controller;
    void playGiftSound(session, soundId, controller).catch(() => controller.abort());
    return () => controller.abort();
  }, [session, soundId, step]);

  async function accept() {
    if (pending.current) return;
    try {
      session.assertCurrent();
      if (step === "open") { setStep("confirm"); return; }
      pending.current = true;
      audio.current?.abort();
      setStep("submitting");
      await result.accept();
      setStep("success");
    } catch (reason) {
      setFailure(reason);
      setStep("error");
    }
  }
  if (step === "success" && gift.product) return <GameCommerceReceipt applicationId={gift.applicationId} skuId={gift.skuId}
    itemName={gift.name} applicationName={gift.applicationName} catalog="collectibles" product={gift.product}
    onUse={() => { session.assertCurrent(); return applyShopProduct(gift.skuId); }} onClose={close} />;
  const done = step === "success" || step === "error", busy = step === "submitting";
  const centered = personalized && !done;
  const { title, body, action } = step === "error" ? { title: t("JUvC0s"), body: error, action: t("w19zb6") } : giftCopy(gift, step, personalized, user?.global_name || user?.username);
  function openLibrary() {
    close();
    closeSettings();
    navigate("/library");
  }
  const note = step !== "open" && !done && gift.senderId !== session.account ? custom?.message : undefined;
  const art = (!personalized || step !== "error") && <div className="inventoryGiftStage">
    <GiftPreview gift={gift} step={step} />
    {personalized && step === "confirm" && !reduced && <GiftBurst emojiName={custom?.emojiName} />}
  </div>;
  return <Modal aria-label={title} size="small" onClose={close} dismissable={!busy} onClosing={() => {
    if (busy) return false;
    pending.current = true;
    audio.current?.abort();
  }} className="inventoryGiftDialog">
    <div className="inventoryGiftBody" data-personal={centered || undefined}>
      {!centered && art}
      <Heading variant="heading-xs/semibold" className="inventoryGiftTitle">{step === "error" ? tx("JUvC0s") : title}</Heading>
      {body && (centered ? <Heading variant="heading-xs/semibold" className="inventoryGiftTitle">{body}</Heading> :
        <Text className="inventoryGiftText" variant={error ? "body-md/normal" : "body-sm/normal"} role={error ? "alert" : undefined}>{body}</Text>)}
      {centered && art}
      {onWrongAccount && step === "confirm" && user && <Text variant="body-sm/normal">{tx("NYM08s", { userTag: user.username, $b: (children, key) => <b key={key}>{children}</b>,
        $link: (children, key) => <button key={key} type="button" className="anchor anchorUnderlineOnHover" onClick={onWrongAccount}>{children}</button> })}</Text>}
      {note && <div className="inventoryGiftNote">
        {gift.sender && <Text variant="heading-sm/semibold" color="text-strong">{t("DDO4Wz", { sender: gift.sender })}</Text>}
        <Text tag="blockquote" variant="body-md/semibold" dir="auto" selectable>{note}</Text>
      </div>}
      <Button submitting={busy} onClick={(event) => {
        if (step === "success" && !gift.plan) openLibrary();
        else if (done) close();
        else if (event.detail <= 1) void accept();
      }}>{action}</Button>
    </div>
  </Modal>;
}
