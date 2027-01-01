import { useCallback, useState, type ReactNode } from "react";
import { Select, type SelectOption, TabBar, Text, Tooltip } from "@/components/common";
import { t, type MessageKey } from "@/i18n";
import { DenyIcon, EyeIcon, ImageIcon } from "@/icons";
import { familyIsManaged, useFamilyCenter } from "@/stores/familyCenter";
import { getCurrentUser, useCurrentUser } from "@/stores/user";
import { setting, useUserSetting } from "@/stores/userSettings";
import { useDataRestrictions } from "@/stores/dataRestrictions";
import { editUserSettings } from "@/stores/actions/settingsDraft";
import { AgeVerification, type FamilyVerificationHost } from "@/views/familyCenter/AgeVerification";
import { settingError } from "./prefs";
import { useSettingVisible } from "./search";
import {
  sensitiveMediaDisabled, sensitiveMediaNeedsVerification, sensitiveMediaOptions, sensitiveMediaPatch,
  sensitiveMediaScopes, sensitiveMediaValues, type SensitiveMediaKind, type SensitiveMediaPolicy, type SensitiveMediaScope, type SensitiveMediaValues,
} from "./sensitiveMediaPolicy";
import "./privacy.css";

function currentMediaPolicy(): SensitiveMediaPolicy {
  const me = getCurrentUser(), region = useDataRestrictions.getState();
  return { nsfwAllowed: me?.nsfw_allowed, ageVerificationStatus: me?.age_verification_status, teenDefaults: region.teenDefaults, ageGates: region.ageGates, managed: familyIsManaged() };
}

export class SensitiveMediaVerificationRequired extends Error {
  constructor() { super("Age verification is required to show sensitive media."); this.name = "SensitiveMediaVerificationRequired"; }
}

export function setSensitiveMedia(kind: SensitiveMediaKind, scope: SensitiveMediaScope, value: number): Promise<void> {
  return editUserSettings(() => {
    const policy = currentMediaPolicy();
    if (policy.managed) throw new Error(t("6Af/cw"));
    if (sensitiveMediaDisabled(policy, scope) || !sensitiveMediaOptions(policy, scope).includes(value)) throw new Error(t("Wu8BK2"));
    if (sensitiveMediaNeedsVerification(policy, value)) throw new SensitiveMediaVerificationRequired();
    const values = sensitiveMediaValues(kind, setting("textAndImages", kind === "explicit" ? "explicitContentSettings" : "goreContentSettings") as Record<string, unknown> | undefined, setting("textAndImages", "explicitContentFilter"), policy);
    return sensitiveMediaPatch(kind, values, scope, value);
  });
}

const scopeTitles = { friends: "+uI23H", others: "Yh+HX1", servers: "FP+a42" } as const;
const redactions: Partial<Record<number, { label: MessageKey; icon: typeof EyeIcon }>> = {
  1: { label: "5k5OFp", icon: EyeIcon }, 2: { label: "S49Uad", icon: ImageIcon }, 3: { label: "D/157Y", icon: DenyIcon },
};
function redactionOption(value: number): SelectOption<string>[] {
  const redaction = redactions[value];
  return redaction ? [{ value: String(value), label: t(redaction.label), prefix: <redaction.icon size="xs" color="currentColor" /> }] : [];
}

export function SensitiveMediaControls({ kind, verificationHost }: { kind: SensitiveMediaKind; verificationHost?: FamilyVerificationHost }) {
  const me = useCurrentUser();
  const managed = useFamilyCenter(familyIsManaged);
  const teenDefaults = useDataRestrictions((state) => state.teenDefaults), ageGates = useDataRestrictions((state) => state.ageGates);
  const raw = useUserSetting(() => setting("textAndImages", kind === "explicit" ? "explicitContentSettings" : "goreContentSettings")) as Record<string, unknown> | undefined;
  const legacy = useUserSetting(() => setting("textAndImages", "explicitContentFilter"));
  const policy = { nsfwAllowed: me?.nsfw_allowed, ageVerificationStatus: me?.age_verification_status, managed, teenDefaults, ageGates };
  const values = sensitiveMediaValues(kind, raw, legacy, policy);
  const [pending, setPending] = useState(false), [verify, setVerify] = useState(false);
  const closeVerification = useCallback(() => setVerify(false), []);
  const save = async (scope: SensitiveMediaScope, value: number) => {
    setPending(true);
    try { await setSensitiveMedia(kind, scope, value); }
    catch (error) {
      if (error instanceof SensitiveMediaVerificationRequired) setVerify(true);
      else settingError(error);
    } finally { setPending(false); }
  };
  return <>
    <SensitiveMediaRows kind={kind} policy={policy} values={values} pending={pending} onChange={save} />
    {verify && !managed && <AgeVerification onClose={closeVerification} host={verificationHost} />}
  </>;
}

interface MediaRowsProps {
  kind: SensitiveMediaKind;
  policy: SensitiveMediaPolicy;
  values: SensitiveMediaValues;
  pending: boolean;
  dmOnly?: boolean;
  onChange: (scope: SensitiveMediaScope, value: number) => void;
}

function MediaRow({ scope, policy, value, pending, onChange }: { scope: SensitiveMediaScope; policy: SensitiveMediaPolicy; value: number; pending: boolean; onChange: MediaRowsProps["onChange"] }) {
  const title = t(scopeTitles[scope]);
  if (!useSettingVisible(title)) return null;
  const disabled = pending || sensitiveMediaDisabled(policy, scope);
  const row = <div className="sensitiveMediaRow" aria-disabled={disabled || undefined}>
    <Text variant="body-md/medium" color={disabled ? "text-muted" : "text-strong"}>{title}</Text>
    <Select variant="text" className="sensitiveMediaSelect" aria-label={title} value={String(value)} fullWidth={false} disabled={disabled}
      options={sensitiveMediaOptions(policy, scope).flatMap(redactionOption)} onChange={(next) => onChange(scope, Number(next))} />
  </div>;
  return policy.managed ? <Tooltip text={t("6Af/cw")} labelChild={false}><div>{row}</div></Tooltip> : row;
}

export function SensitiveMediaRows({ kind, policy, values, pending, dmOnly, onChange }: MediaRowsProps) {
  return <div className="sensitiveMediaPanel">
    <div>{sensitiveMediaScopes.map((scope) => dmOnly && scope === "servers" ? null
      : <MediaRow key={scope} scope={scope} policy={policy} value={values[scope]} pending={pending} onChange={onChange} />)}</div>
    <Text variant="body-sm/normal" color="text-muted">{t(kind === "explicit" ? "Wnojv1" : "XgH9eh")}</Text>
  </div>;
}

export function SensitiveMediaFilters({ children }: { children?: (kind: SensitiveMediaKind) => ReactNode }) {
  const [kind, setKind] = useState<SensitiveMediaKind>("explicit");
  return <div className="sensitiveMediaFilters">
    <TabBar type="side" selected={kind} aria-label={t("Hj/But")} items={[{ id: "explicit", label: t("GYpoAq") }, { id: "gore", label: t("16/3Bi") }]} onSelect={(value) => setKind(value as SensitiveMediaKind)} />
    <div role="tabpanel" key={kind} aria-label={t(kind === "explicit" ? "GYpoAq" : "16/3Bi")}>
      {children ? children(kind) : <SensitiveMediaControls kind={kind} />}
    </div>
  </div>;
}
