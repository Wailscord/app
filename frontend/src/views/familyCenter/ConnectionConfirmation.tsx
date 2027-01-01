import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Button, Checkbox, Modal, Text } from "@/components/common";
import { InlineNotice } from "@/components/common/InlineNotice";
import { LinkIcon, XSmallIcon } from "@/icons";
import { t } from "@/i18n";
import { canChangeFamilyConnection, changeFamilyConnection, familyIsParent, useFamilyCenter, type FamilyLinkAction } from "@/stores/familyCenter";
import { useCurrentUser, useUserStore } from "@/stores/user";
import { userName } from "@/utils";
import { FamilyAvatar, FamilyName } from "./shared";
import type { FamilyLink } from "./types";

interface Props {
  link: FamilyLink;
  action: FamilyLinkAction;
  children: ReactNode;
  onClose(): void;
}

const errors = { accept: "pegSM5", decline: "tJAUyn", cancel: "6gyAQZ", disconnect: "krIDdy" } as const;
const actions = { accept: "wI/jo3", decline: "dKxFcn", cancel: "mK40bk", disconnect: "c5L+sl" } as const;
const dismiss = { accept: "ETE/oC", decline: "ETE/oC", cancel: "czincX", disconnect: "3ilveh" } as const;

export function ConnectionConfirmation({ link, action, children, onClose }: Props) {
  const state = useFamilyCenter(), me = useCurrentUser(), user = state.users.get(link.user_id);
  const auth = useUserStore((s) => s.authSession), [opened] = useState(auth);
  const parent = familyIsParent(state), [openingRole] = useState(parent);
  const [consent, setConsent] = useState(false), [required, setRequired] = useState(false), [error, setError] = useState(false);
  const mounted = useRef(false);
  const alert = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => { if (error) alert.current?.scrollIntoView({ block: "nearest" }); }, [error]);
  const valid = !!me && !!user && auth === opened && parent === openingRole && canChangeFamilyConnection(link, action);
  useLayoutEffect(() => {
    if (!valid) { onClose(); return; }
    mounted.current = true;
    return () => { mounted.current = false; };
  }, [valid, onClose]);
  if (!valid) return null;

  const username = userName(user), disconnect = action === "disconnect";
  const title = disconnect ? t("o0JXuK", { username }) : t(action === "accept" ? "rlNJwZ" : action === "decline" ? "teIRCR" : "HynllX");
  const legal = link.teen_requires_parental_consent === true;
  const disabled = state.busy != null || (action === "cancel" && error) || disconnect && (!consent || legal && !required);
  const confirm = async () => {
    if (disabled) return;
    setError(false);
    try {
      await changeFamilyConnection(link, action, () => mounted.current && opened === useUserStore.getState().authSession && familyIsParent() === openingRole);
      if (mounted.current) onClose();
    } catch {
      if (!mounted.current) return;
      setError(true);
      setConsent(false);
      setRequired(false);
    }
  };
  return <Modal aria-label={title} className="familyDecision" onClose={onClose} onClosing={() => state.busy ? false : undefined} footer={<>
    <Button variant="secondary" disabled={state.busy != null} onClick={onClose}>{t(dismiss[action])}</Button>
    <Button variant={action === "accept" ? "brand" : "danger"} submitting={state.busy === action} disabled={disabled} onClick={() => void confirm()}>{t(actions[action])}</Button>
  </>}>
    {error && <div ref={alert} className="familyDecisionError"><InlineNotice type="critical" role="alert">{t(errors[action])}</InlineNotice></div>}
    <div className={`familyDecisionHeader${disconnect ? " familyDisconnect" : ""}`}>
      <div className="familyDecisionPair">
        <FamilyAvatar user={me} size={48} />
        {action === "accept" ? <LinkIcon className="familyDecisionLink" /> : <XSmallIcon color="var(--text-feedback-critical)" />}
        <FamilyAvatar user={user} size={48} />
      </div>
      <Text tag="h2" variant="body-lg/semibold" color="text-strong">{title}</Text>
      {disconnect ? <Text variant="body-sm/normal" color="text-muted">{t(parent ? "WH+Gba" : "F2lccv", { username })}</Text> : <FamilyName user={user} />}
    </div>
    {action === "accept" && <>{children}<Text variant="body-xs/normal" className="familyDecisionDisclaimer">{t("snlFqR", { username })}</Text></>}
    {action === "decline" && <div className="familyDecisionNotice">
      <Text variant="body-sm/medium" color="text-strong">{t("cXgKMD")}</Text>
      <Text variant="body-sm/normal">{t("LcM8BS")}</Text>
    </div>}
    {disconnect && <div className="familyDisconnectTerms">
      {legal && <InlineNotice type="warning" role="note">{t(parent ? "Or6hgl" : "hOEHFn", { username })}</InlineNotice>}
      <Text variant="body-sm/normal">{t(parent ? "PlrZal" : "XyRW4c", { username })}</Text>
      {legal && <Checkbox checked={required} disabled={state.busy != null} onChange={(value) => { setError(false); setRequired(value); }}>{t(parent ? "PGQBnk" : "eiABQz")}</Checkbox>}
      <Checkbox checked={consent} disabled={state.busy != null} onChange={(value) => { setError(false); setConsent(value); }}>{t(parent ? "0ki7+P" : "sCbKs4")}</Checkbox>
    </div>}
  </Modal>;
}
