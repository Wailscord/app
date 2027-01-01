import { Fragment, useEffect, useState } from "react";
import { Avatar, Button, Text, Tooltip } from "@/components/common";
import { useReducedMotion } from "@/components/common/useReducedMotion";
import { getLocale, t, tx } from "@/i18n";
import { CheckmarkSmallIcon, NitroWheelIcon, OrbsIcon } from "@/icons";
import { proxied } from "@/platform/native";
import { navigate } from "@/router";
import { useAccountSecurityGeneration } from "@/stores/accountSecurity";
import { privatePanelSession } from "@/stores/actions/privatePanelSession";
import { trialAllowance, useReferralPlanRevision, useReferralRevision, type Allowance } from "@/stores/actions/referrals";
import { useExperimentBucket } from "@/stores/experiments";
import { useLurkingStore } from "@/stores/lurking";
import { isBlockedOrIgnored, useRelationshipStore } from "@/stores/relationship";
import { getCurrentUser, useCurrentUser, useUser, useUserStore } from "@/stores/user";
import { assetURL, displayName, userAvatarURL } from "@/utils";
import { useSettingsModal } from "../settings/store";
import { hidePersonalInformation, useStreamerMode } from "../settings/streamerMode";
import { paidReferrer, referralProgram, referralProgress } from "./referralProgram";
import { trialLinks, TrialPicker } from "./TrialPicker";
import "./trialSharing.css";

type Progress = ReturnType<typeof referralProgress>;
type Layout = "home" | "settings" | "expanded";
const content = "https://cdn.discordapp.com/assets/content/";
const art = {
  standard: "f55a25cc26b81c0d72e110bb7fd978e6aff78e847f53b34011ba4600be592975.svg",
  discount: "4b6d1bae3926b139a45292de129eda3bdcd1dfb3832de97684e5dca001b3dd1f.png",
  orbs: "419e2d501b25943940a58157c174bce6883f02782cd8a9781952c00442687423.png",
  motion: "759ca0dd0fedd8b1c983f6b2f457fc85cf6656be30a8538e7eab546704f43a47.webm",
};

function Wheel({ progress, layout }: { progress: Progress; layout: Layout }) {
  const reduced = useReducedMotion();
  const image = progress.alternate && progress.reward || "standard";
  const src = layout === "expanded" ? undefined : proxied(content + art[image]);
  return <div className="trialWheel" data-full={progress.sent === 3 || undefined} aria-hidden>
    <svg viewBox="0 0 100 100" fill="none" strokeWidth="4">
      <circle cx="50" cy="50" r="48" stroke="var(--background-mod-strong)" />
      <circle cx="50" cy="50" r="48" stroke="#53ac66" pathLength="3" strokeDasharray={`${progress.sent} 3`} transform="rotate(-90 50 50)" />
    </svg>
    {layout === "expanded" ? <NitroWheelIcon size="custom" width={72} height={72} /> : image === "orbs" && !reduced ?
      <video src={proxied(content + art.motion)} poster={src} autoPlay loop muted playsInline disablePictureInPicture /> :
      <img alt="" src={src} draggable={false} width={image === "orbs" ? 100 : image === "discount" ? 60 : 56}
        height={image === "orbs" ? 60 : image === "discount" ? 40 : 56} />}
  </div>;
}

function Slot({ id, index, expanded }: { id?: string; index: number; expanded: boolean }) {
  const user = useUser(id);
  const hidden = useRelationshipStore(() => !!id && isBlockedOrIgnored(id));
  if (!user || hidden || user.bot || user.system) {
    const empty = <span aria-hidden>{index + 1}</span>;
    return expanded ? <Tooltip text={t("UnKHdo")} labelChild={false}>{empty}</Tooltip> : empty;
  }
  const name = displayName(user);
  return <span title={name}><Avatar src={userAvatarURL(user)} size={expanded ? 32 : 24} aria-label={name} /></span>;
}

function Reward({ reward, granted }: Progress) {
  if (!granted || !reward) return null;
  return <Text className="trialReward" variant="body-sm/medium" color="text-strong">
    {reward === "orbs" ? <><OrbsIcon size="xs" /><Text tag="span" variant="body-sm/semibold" color="text-strong">{(granted * 5000).toLocaleString(getLocale())}</Text> {t("UhguER")}</> :
      <><CheckmarkSmallIcon size="md" color="var(--text-feedback-positive)" />{t("P//01n", { discountPercent: 30, duration: granted })}</>}
  </Text>;
}

function current() {
  return paidReferrer(getCurrentUser()) && !hidePersonalInformation(useStreamerMode.getState());
}

function SharingCard({ layout, monthly }: { layout: Layout; monthly: boolean }) {
  const [allowance, setAllowance] = useState<Allowance>();
  const [open, setOpen] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const revision = useReferralRevision();
  const bucket = useExperimentBucket("2026-07-premium-referral-incentives");
  useEffect(() => {
    let mounted = true, timer: ReturnType<typeof setTimeout> | undefined;
    const session = privatePanelSession(() => mounted && current());
    void trialAllowance(session).then((value) => {
      if (!mounted) return;
      setAllowance(value);
      const at = value.refreshAt;
      if (at && at > Date.now()) timer = setTimeout(() => setRefresh((n) => n + 1), Math.min(at - Date.now(), 2_147_483_647));
    }, () => { if (mounted) setAllowance(undefined); });
    return () => { mounted = false; clearTimeout(timer); };
  }, [revision, refresh]);
  const picker = open && <TrialPicker current={current} classic={layout === "expanded"} close={() => setOpen(false)} />;
  if (!allowance) return <>{picker}</>;
  const expanded = layout === "expanded", home = layout === "home";
  const progress = referralProgress(allowance, monthly, bucket, !home);
  const users = [...allowance.sent];
  const title = t(progress.title, { discountPercent: 30 });
  const slots = <div className="trialProgress" role="group" aria-label={`${progress.sent}/3`}>
    {[0, 1, 2].map((index) => <Fragment key={index}>
      {expanded && index > 0 && <i aria-hidden data-fill={progress.sent > index ? "full" : progress.sent === index ? "half" : undefined} />}
      <Slot id={users[index]} index={index} expanded={expanded} />
    </Fragment>)}
    <Reward {...progress} />
  </div>;
  const action = <Button className="trialShareButton" disabled={progress.disabled}
    onClick={() => progress.spend ? navigate("/shop?tab=orbs") : setOpen(true)}>
    {expanded && <img src={assetURL("3b9b1649f78941df.svg")} alt="" width={30} height={29} />}{t(progress.action)}
  </Button>;
  return <>{picker}<div className="trialSharing">
    <article className="trialCard" data-layout={layout} data-redeemed={progress.redeemed === 3 || undefined} aria-label={title}>
      <Wheel layout={layout} progress={progress} />
      <div className="trialCopy">
        {progress.reward && <span className="trialBeta">{t("oW0eUd")}</span>}
        <Text tag="h3" variant={expanded ? "heading-xl/semibold" : home ? "body-md/semibold" : "heading-lg/semibold"} color="text-strong">{title}</Text>
        {expanded && slots}
        <Text tag="p" variant={!home ? "body-sm/normal" : progress.reward ? "body-sm/medium" : "body-md/medium"} color="text-subtle">
          {tx(progress.body, { ...trialLinks, numOrbs: 5000 })}
        </Text>
        {expanded ? action : slots}
      </div>
      {!expanded && action}
    </article>
  </div></>;
}

function PaidPlan({ layout }: { layout: Layout }) {
  const [plan, setPlan] = useState<Awaited<ReturnType<typeof referralProgram>>>();
  useEffect(() => {
    let mounted = true;
    const session = privatePanelSession(() => mounted && current());
    void referralProgram(session).then((value) => { if (mounted) setPlan(value); }, () => { if (mounted) setPlan(undefined); });
    return () => { mounted = false; };
  }, []);
  return plan && <SharingCard layout={layout} monthly={plan.monthly} />;
}

export function TrialSharing({ settings = false }: { settings?: boolean }) {
  const user = useCurrentUser();
  const signedIn = useUserStore((s) => !!s.authSession);
  const connected = useLurkingStore((s) => s.connected && !!s.sessionId);
  const hidden = useStreamerMode(hidePersonalInformation);
  const covered = useSettingsModal((s) => s.open);
  const generation = useAccountSecurityGeneration();
  const plan = useReferralPlanRevision();
  const refreshed = useExperimentBucket("2026-10-nitro-settings-marketing-page-refresh") === 1;
  if (hidden || !connected || !signedIn || !settings && covered || !paidReferrer(user)) return null;
  return <PaidPlan key={`${generation}:${plan}`} layout={settings ? refreshed ? "settings" : "expanded" : "home"} />;
}
