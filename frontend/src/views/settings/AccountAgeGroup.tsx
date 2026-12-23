import { useState, type ReactNode } from "react";
import { Anchor, Button, Modal, NewBadge, Text } from "@/components/common";
import { t, tx, type TagHandler } from "@/i18n";
import { ChevronSmallRightIcon, CircleInformationIcon, ShieldUserIcon, UserCircleIcon, XSmallIcon } from "@/icons";
import { ageGroupControls, assignedAgeReset } from "@/stores/actions/ageGroup";
import { useDataRestrictions } from "@/stores/dataRestrictions";
import { DiscoveryContent, dismissDiscoveryContent, useDiscoveryContentDismissed } from "@/stores/discovery";
import { useExperimentBucket } from "@/stores/experiments";
import { useLurkingStore } from "@/stores/lurking";
import { useCountryCode, useCurrentUser, useUserStore } from "@/stores/user";
import { AgeVerification } from "@/views/familyCenter/AgeVerification";
import { settingError } from "./prefs";
import { hidePersonalInformation, useStreamerMode } from "./streamerMode";
import { ControlItem } from "./ui";

export const ageHelp = "https://support.discord.com/hc/articles/30326565624343";
export const ageBlog = "https://discord.com/blog/safer-for-teens-same-discord-for-adults";
const regionalArticles: Record<string, string> = {
  AU: "38832004637207-Age-Assurance-for-Australian-Users",
  BR: "38860612202775-Age-Assurance-for-Brazilian-Users",
  GB: "33362401287959-Age-Assurance-for-UK-Users",
};
export function regionalAgeHelp(country: string) {
  return `https://support.discord.com/hc/articles/${regionalArticles[country] ?? "42178056096663#h_01M0XEC24HG29RFJ4C04NM3SXM"}`;
}
const link: TagHandler = (children, key, href) => <Anchor key={key} href={href}>{children}</Anchor>;
const groupNames = { adult: "XxRj7f", teen: "sK0dmH", unconfirmed: "lKDPGA" } as const;
const descriptions = { adult: "gi4ulu", teen: "221iML", unconfirmed: "W0/7DD" } as const;
const notices = { adult: "PMznGO", teen: "qSkhZH", unconfirmed: "vGxRDB" } as const;

export type AgeSection = "account-info" | "account-standing" | null;
export function useAgeSection(): AgeSection {
  const rollout = useExperimentBucket("2026-08-tiny-bronco") === 1;
  const gated = useDataRestrictions((s) => s.ageGates !== 0);
  return rollout ? "account-standing" : gated ? "account-info" : null;
}

function dismiss(id: typeof DiscoveryContent.TINY_BRONCO_SETTINGS | typeof DiscoveryContent.TINY_BRONCO_NOTICE) {
  void dismissDiscoveryContent(id).catch(settingError);
}

export function AccountAgeNotice() {
  const user = useCurrentUser();
  const gates = useDataRestrictions((s) => s.ageGates);
  const dismissed = useDiscoveryContentDismissed(DiscoveryContent.TINY_BRONCO_NOTICE);
  const { group, showNotice } = ageGroupControls(user?.age_verification_status, gates, true);
  if (!showNotice || dismissed) return null;
  return <div className="accountNotice accountAgeNotice" role="note">
    <CircleInformationIcon size="md" color="var(--icon-feedback-info)" />
    <Text variant="body-sm/normal">{tx(notices[group], { handleOnBlogHook: ageBlog, $link: link })}</Text>
    <Button size="small" variant="icon-only" icon={XSmallIcon} aria-label={t("XzrTwM")} onClick={() => dismiss(DiscoveryContent.TINY_BRONCO_NOTICE)} />
  </div>;
}

function EditOptions({ verify, remove, close }: { verify(): void; remove(): void; close(): void }) {
  return <Modal title={t("PY4MA0")} subtitle={tx("1DN29p", { handleOnHelpUrlHook: ageHelp, $link: link })} onClose={close} className="accountAgeEdit">
    <ControlItem title={t("SH6Tcv")} description={t("rJiO86")} trailing={<ChevronSmallRightIcon />} onClick={verify} />
    <ControlItem title={t("bD//cU")} description={t("Gn0SAj")} trailing={<ChevronSmallRightIcon />} onClick={remove} />
  </Modal>;
}

function RemoveAge({ reset, close }: { reset: ReturnType<typeof assignedAgeReset>; close(): void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  async function submit() {
    setBusy(true);
    setError(false);
    try {
      await reset.confirm();
      close();
    } catch (reason) {
      if (reason instanceof DOMException && reason.name === "AbortError") close();
      else setError(true);
    } finally { setBusy(false); }
  }
  return <Modal size="small" title={t("g7/14g")} onClose={close} dismissable={!busy} footer={<>
    <Button variant="secondary" disabled={busy} onClick={close}>{t("ETE/oC")}</Button>
    <Button variant={reset.accepted ? "brand" : "danger"} submitting={busy} onClick={() => void submit()}>{t(reset.accepted ? "0vTx7j" : "V822Mp")}</Button>
  </>}>
    <Text>{t("FbTAmI")}</Text>
    {error && <Text variant="body-sm/normal" color="text-feedback-critical" role="alert">{t("Sd9D/R")}</Text>}
  </Modal>;
}

type Dialog = { kind: "verify" } | { kind: "options" | "remove"; reset: ReturnType<typeof assignedAgeReset> };

function AgeRow({ status, statusLayout }: { status?: number | null; statusLayout: boolean }) {
  const gates = useDataRestrictions((s) => s.ageGates);
  const country = useCountryCode();
  const { group, action, showNotice } = ageGroupControls(status, gates, statusLayout);
  const dismissed = useDiscoveryContentDismissed(DiscoveryContent.TINY_BRONCO_SETTINGS);
  const fresh = showNotice && !dismissed;
  const auth = useUserStore((s) => s.authSession);
  const connected = useLurkingStore((s) => s.connected);
  const [open, setOpen] = useState<{ dialog: Dialog; auth: typeof auth }>();
  const dialog = open?.auth === auth ? open.dialog : undefined;
  const close = () => setOpen(undefined);
  function show(dialog: Dialog) {
    if (fresh) dismiss(DiscoveryContent.TINY_BRONCO_SETTINGS);
    setOpen({ dialog, auth });
  }
  function verify() { show({ kind: "verify" }); }
  const Icon = group === "adult" ? UserCircleIcon : ShieldUserIcon;
  const renderLink: TagHandler = (children, key, href) => href === "confirm"
    ? <button type="button" className="accountAgeLink" key={key} onClick={verify}>{children}</button>
    : link(children, key, href);
  let button: ReactNode;
  if (action === "edit") button = <Button size="small" variant="secondary" aria-label={t("pBMSie")} disabled={!auth || !connected}
    onClick={() => show({ kind: "options", reset: assignedAgeReset() })}>{t("bt75uw")}</Button>;
  else if (action === "verify") button = <Button size="small" variant="secondary" onClick={verify}>{t(group === "teen" ? "9KiIz6" : "DVywUB")}</Button>;
  return <>
    <ControlItem title={t(statusLayout ? "piqs0o" : "/52UYy")} badge={fresh ? <NewBadge /> : undefined}
      leading={statusLayout ? <span className="settingsIconDecoration"><Icon size="sm" /></span> : undefined}
      description={statusLayout ? tx(descriptions[group], {
        handleOnAgeGatedContentHook: group === "unconfirmed" ? regionalAgeHelp(country) : ageHelp,
        handleOnConfirmAgeHook: "confirm", $link: renderLink,
      }) : undefined}
      trailing={<div className="settingsTrailingRow accountAgeValue">
        <Text variant="body-md/medium">{t(groupNames[group])}{action === "edit" && <> &bull; {tx("WM5adV", { handleOnHelpUrlHook: ageHelp, $link: link })}</>}</Text>
        {button}
      </div>} />
    {dialog?.kind === "verify" && <AgeVerification onClose={close} />}
    {dialog?.kind === "options" && action === "edit" && <EditOptions close={close} verify={verify} remove={() => setOpen({ dialog: { ...dialog, kind: "remove" }, auth })} />}
    {dialog?.kind === "remove" && action === "edit" && <RemoveAge reset={dialog.reset} close={close} />}
  </>;
}

export function AccountAgeGroup({ section }: { section: NonNullable<AgeSection> }) {
  const placement = useAgeSection();
  const user = useCurrentUser();
  const hidden = useStreamerMode(hidePersonalInformation);
  if (hidden || !user || placement !== section) return null;
  return <AgeRow key={user.age_verification_status} status={user.age_verification_status} statusLayout={section === "account-standing"} />;
}
