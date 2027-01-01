import { useState, type ReactNode } from "react";
import { Anchor } from "@/components/common";
import { InlineNotice } from "@/components/common/InlineNotice";
import { t, tx, type MessageKey, type TagHandler } from "@/i18n";
import { useDataRestrictions } from "@/stores/dataRestrictions";
import { useExperimentBucket } from "@/stores/experiments";
import { familyIsManaged, useFamilyCenter } from "@/stores/familyCenter";
import { useCountryCode, useCurrentUser } from "@/stores/user";
import { AgeVerification } from "@/views/familyCenter/AgeVerification";
import { FamilyManagedNotice } from "@/views/familyCenter/FamilyManagedNotice";
import { ageHelp, regionalAgeHelp } from "./AccountAgeGroup";
import { contentAgeNotice, messageAgeNotice, profileAgeNotice, reactiveAgeNotice, type AgeNoticeKind } from "./agePolicy";

const mediaHelp = "https://support.discord.com/hc/articles/18210995019671";
const copy: Record<AgeNoticeKind, MessageKey> = {
  unconfirmed: "HGJo1F", teen: "HBnyJM", requests: "tGsCdS", teenRequests: "5KHq55", reactive: "mFgsfg", defaults: "OX4ybh", legacyTeen: "EUo0yj",
};
const actions: Partial<Record<AgeNoticeKind, MessageKey>> = { unconfirmed: "cI+bc/", requests: "cI+bc/", reactive: "FDSSia" };

function usePolicy() {
  const user = useCurrentUser();
  const teenDefaults = useDataRestrictions((state) => state.teenDefaults), ageGates = useDataRestrictions((state) => state.ageGates);
  const managed = useFamilyCenter(familyIsManaged);
  const rollout = useExperimentBucket("2026-08-tiny-bronco") === 1;
  return { status: user?.age_verification_status, nsfwAllowed: user?.nsfw_allowed, teenDefaults, ageGates, managed, rollout };
}

function Notice({ kind }: { kind: AgeNoticeKind }) {
  const [verify, setVerify] = useState(false);
  const country = useCountryCode();
  const help = kind === "unconfirmed" || kind === "requests" ? regionalAgeHelp(country) : kind === "teen" || kind === "teenRequests" ? ageHelp : mediaHelp;
  const hook: TagHandler = (children, key) => kind === "defaults"
    ? <button type="button" key={key} className="accountAgeLink" onClick={() => setVerify(true)}>{children}</button>
    : <Anchor key={key} href={help}>{children}</Anchor>;
  const action = actions[kind];
  return <>
    <InlineNotice action={action && { text: t(action), onClick: () => setVerify(true) }}>{tx(copy[kind], { handleOnAgeGatedContentHook: help, $link: hook, hook })}</InlineNotice>
    {verify && <AgeVerification onClose={() => setVerify(false)} />}
  </>;
}

export function ProfileAgeNotice() {
  const kind = profileAgeNotice(usePolicy());
  return kind ? <Notice key={kind} kind={kind} /> : null;
}

export function ContentAgeNotice(): ReactNode {
  const policy = usePolicy();
  if (policy.managed) return <FamilyManagedNotice />;
  const kind = contentAgeNotice(policy);
  return kind ? <Notice key={kind} kind={kind} /> : null;
}

export function MessageCategoryNotice() {
  const policy = usePolicy();
  if (policy.managed) return <FamilyManagedNotice />;
  const kind = reactiveAgeNotice(policy);
  return kind ? <Notice key={kind} kind={kind} /> : null;
}

export function MessageAgeNotice() {
  const kind = messageAgeNotice(usePolicy());
  return kind ? <Notice key={kind} kind={kind} /> : null;
}
