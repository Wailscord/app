import { lazy, Suspense, useEffect, useState, type ReactNode } from "react";
import { Browser } from "@wailsio/runtime";
import { Button, Heading, Text, TextButton } from "@/components/common";
import { GiftIcon } from "@/icons";
import { t } from "@/i18n";
import { AppService, errorText, NativeEvents } from "@/platform/native";
import type { LaunchLink, LoginResult } from "@/platform/types";
import type { Invite } from "@/stores/actions/guilds";
import { previewGiftDetails, type GiftDetails } from "@/stores/actions/giftRedemption";
import { storeAssetURL, userAvatarURL, type AvatarUser } from "@/utils/cdn";
import { GIFT_HELP, giftIcon } from "@/views/billing/gifting/giftImages";
import { useChallenge } from "./challenge";

const INVITE_HELP = "https://support.discord.com/hc/articles/360001556852";
const GiftArt = lazy(async () => ({ default: (await import("@/views/billing/gifting/GiftOptions")).GiftArt }));

type Gift = GiftDetails & { user?: AvatarUser };
export type Launch = { kind: "invite"; invite: Invite; code: string } | { kind: "gift"; gift: Gift } | { kind: "login" } | { kind: "unusable"; link: "invite" | "banned" | "gift" };

export function readLaunch({ kind, code, data, refused }: LaunchLink): Launch | null {
  if (kind === "login") return { kind };
  if (refused) {
    if (refused === 429 || refused >= 500) return null;
    return { kind: "unusable", link: kind === "invite" && refused === 403 ? "banned" : kind };
  }
  if (kind === "invite") return data ? { kind, code, invite: data as Invite } : null;
  try {
    return { kind, gift: { ...previewGiftDetails(data, code), user: (data as { user?: AvatarUser }).user } };
  } catch {
    return { kind: "unusable", link: "gift" };
  }
}

export function useLaunch() {
  const [launch, setLaunch] = useState<Launch | null>(null);
  useEffect(() => {
    let active = true;
    let latest = 0;
    function read() {
      const request = ++latest;
      AppService.launchLink().then((link) => { if (active && request === latest) setLaunch(link && readLaunch(link)); }, () => undefined);
    }
    const off = NativeEvents.onLaunchLink(read);
    read();
    return () => {
      active = false;
      off();
    };
  }, []);
  return { launch, dismiss() {
    setLaunch(null);
    void AppService.forgetLaunchLink();
  } };
}

export function LinkLogin({ onResult, onCancel }: { onResult: (result: LoginResult) => void; onCancel?: () => void }) {
  const challenge = useChallenge();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ text: string; refused?: boolean }>();
  async function logIn() {
    setBusy(true);
    setError(undefined);
    try {
      const result = await challenge.run((solution) => AppService.loginWithLink(solution));
      if (!result) return;
      if (result.done || result.mfa || result.status) onResult(result);
      else setError({ text: result.error ?? t("RtCSr1"), refused: true });
    } catch (reason) {
      setError({ text: errorText(reason) });
    } finally {
      setBusy(false);
    }
  }
  if (challenge.screen) return challenge.screen;
  return <div className="centeringWrapper">
    <Heading variant="heading-xl/semibold" level={1} color="text-strong" className="authTitle">Log in with this link?</Heading>
    <Text className="recoveryText">Continue only if you asked Discord for a login link. A link from someone else can sign you in to their account.</Text>
    {error && <Text variant="body-md/normal" color="text-feedback-critical" role="alert">{error.text}</Text>}
    <div className="linkLoginButtons">
      {!error?.refused && <Button fullWidth autoFocus submitting={busy} onClick={() => void logIn()}>{t("3PatSz")}</Button>}
      <Button fullWidth variant="secondary" disabled={busy} onClick={onCancel}>{t("ETE/oC")}</Button>
    </div>
  </div>;
}

function Unusable({ title, text, help, helpURL, onContinue }: { title: string; text: string; help: string; helpURL: string; onContinue?: () => void }) {
  return <div className="centeringWrapper">
    <Heading variant="heading-xl/semibold" level={1} color="text-strong" className="authTitle">{title}</Heading>
    <Text className="recoveryText">{text}</Text>
    <Button fullWidth autoFocus onClick={onContinue}>{t("fIv16B")}</Button>
    <div className="launchHelp"><TextButton textVariant="body-sm/normal" onClick={() => void Browser.OpenURL(helpURL)}>{help}</TextButton></div>
  </div>;
}

export function UnusableLaunch({ link, onContinue }: { link: Extract<Launch, { kind: "unusable" }>["link"]; onContinue?: () => void }) {
  if (link === "gift") return <Unusable title={t("KPowgn")} text={t("j8734b")} help={t("/CjuXF")} helpURL={GIFT_HELP} onContinue={onContinue} />;
  return <Unusable title={t("kux01N")} text={t(link === "banned" ? "5AkWAd" : "+qUJAj")} help={t("urIwn4")} helpURL={INVITE_HELP} onContinue={onContinue} />;
}

function giftName({ name, plan }: GiftDetails) {
  return plan ? t(plan.monthly ? "CTpcCZ" : "rgPWG/", { skuName: name, intervalCount: plan.count }) : name;
}

function giftImage({ style, skuId, applicationId, image, user }: Gift): ReactNode {
  if (style) return <Suspense fallback={null}><GiftArt style={style} selected size={100} /></Suspense>;
  if (user) return <img className="giftSender" width={100} height={100} src={userAvatarURL(user, false, 256)} alt="" />;
  const src = storeAssetURL(applicationId, image, 200) || giftIcon(skuId);
  return src ? <img width={80} height={80} src={src} alt="" /> : <GiftIcon width={80} height={80} />;
}

export function GiftHeader({ gift }: { gift: Gift }) {
  return <div className="inviteHeader giftHeader">
    {giftImage(gift)}
    <Text variant="body-md/normal">{gift.sender ? t("TjWdPc", { username: gift.sender }) : t("lTGZAl")}</Text>
    <Heading variant="heading-xl/semibold" level={1} className="inviteHeaderTitle">{giftName(gift)}</Heading>
  </div>;
}
