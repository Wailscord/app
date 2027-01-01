import { useEffect, useRef, useState, type SubmitEvent } from "react";
import { Avatar, Button, Checkbox, Modal, Text, TextInput, TextButton } from "@/components/common";
import { InlineNotice } from "@/components/common/InlineNotice";
import { IllustratedModal } from "@/components/common/IllustratedModal";
import type { Guild, User } from "@/discord/types";
import { showToast } from "@/extensions/registry";
import { getLocale, t, tx } from "@/i18n";
import { DiscordAPIError } from "@/stores/actions/messages";
import { OWNER_INELIGIBLE, sendOwnershipCode, transferOwnership } from "@/stores/actions/serverOwnership";
import { useMember } from "@/stores/member";
import { useCurrentUser } from "@/stores/user";
import { assetURL, displayAvatarURL, guildIconURL } from "@/utils/cdn";
import { displayName } from "@/utils";
import { monetizationEnabled } from "@/utils/monetizationEnabled";
import { getEffectiveTheme } from "@/views/settings/prefs";
import "./transferOwnership.css";

const article = "https://creator-support.discord.com/hc/en-us/articles/12653663868823";
type Step = "confirm" | "code" | "ineligible";

function CodeStep({ guild, user, onClose, failed }: { guild: Guild; user: User; onClose: () => void; failed: (error: unknown) => boolean }) {
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await transferOwnership(guild.id, user.id, code);
      onClose();
    } catch (reason) {
      if (!failed(reason)) setError(reason instanceof Error ? reason.message : t("+gWbn7"));
    } finally { setBusy(false); }
  }
  async function resend() {
    if (busy) return;
    setBusy(true);
    try {
      await sendOwnershipCode(guild.id);
      showToast(t("84yeoz"), { kind: "success" });
    } catch (reason) { showToast(reason instanceof Error ? reason.message : t("+gWbn7"), { kind: "error" }); }
    finally { setBusy(false); }
  }
  return <IllustratedModal title={t("Z5s7PM")} subtitle={t("SZJowy")} graphic={assetURL("902087e396aa9987.svg")} onClose={onClose} footer={<>
    <Button variant="secondary" disabled={busy} onClick={onClose}>{t("ETE/oC")}</Button>
    <Button variant="danger" type="submit" form="transfer-code" submitting={busy}>{t("Z5s7PM")}</Button>
  </>}>
    <form id="transfer-code" className="transferOwnership" onSubmit={(event) => void submit(event)}>
      <TextInput label={t("8mZX6M")} autoFocus autoComplete="one-time-code" value={code} onChange={setCode} error={error} />
      <TextButton textVariant="body-sm/medium" disabled={busy} onClick={() => void resend()}>{t("K0NPQ6")}</TextButton>
    </form>
  </IllustratedModal>;
}

function Summary({ guild, user }: { guild: Guild; user: User }) {
  const member = useMember(guild.id, user.id);
  const icon = guildIconURL(guild, 16);
  const GuildHook = (_: unknown, key: string) => <span key={key} className="transferOwnershipName">{icon && <img src={icon} width={16} height={16} alt="" />}
    <Text tag="span" variant="body-sm/semibold">{guild.name}</Text></span>;
  const AKAHook = (_: unknown, key: string) => <span key={key} className="transferOwnershipName"><Text tag="span" variant="body-xs/semibold" className="transferOwnershipAka">{t("l1QVfj")}</Text>
    {member?.avatar && <Avatar size={16} src={displayAvatarURL(user, member, guild.id, false, 16)} />}<Text tag="span" variant="body-sm/normal">{member?.nick ?? displayName(user)}</Text></span>;
  return <Text variant="body-sm/normal" className="transferOwnershipSummary">{tx(member?.nick || member?.avatar ? "E90vgp" : "2XLnG0", { user: `@${user.username}`, GuildHook, AKAHook })}</Text>;
}

export function TransferOwnership({ guild, user, onClose }: { guild: Guild; user: User; onClose: () => void }) {
  const me = useCurrentUser();
  const [step, setStep] = useState<Step>("confirm");
  const [accepted, accept] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const active = useRef(true);
  useEffect(() => { active.current = true; return () => { active.current = false; }; }, []);
  const locked = guild.features.includes("VERIFIED") || guild.features.includes("PARTNERED");
  function failed(reason: unknown) {
    const ineligible = reason instanceof DiscordAPIError && reason.code === OWNER_INELIGIBLE;
    if (ineligible) setStep("ineligible");
    return ineligible;
  }
  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !accepted || locked || !me) return;
    setBusy(true);
    setError("");
    try {
      if (me.mfa_enabled || !me.email) {
        await transferOwnership(guild.id, user.id);
        onClose();
      } else {
        await sendOwnershipCode(guild.id);
        if (active.current) setStep("code");
      }
    } catch (reason) {
      if (active.current && !failed(reason)) setError(reason instanceof Error ? reason.message : t("+gWbn7"));
    } finally { if (active.current) setBusy(false); }
  }
  if (step === "code") return <CodeStep guild={guild} user={user} onClose={onClose} failed={failed} />;
  if (step === "ineligible") return <Modal title={t("m+nQlm")} size="small" onClose={onClose} subtitle={tx("wG747U", { server_subscription_owner_transfer_article: article })}
    footer={<Button onClick={onClose}>{t("NX+WJN")}</Button>} />;
  return <Modal title={t("Z5s7PM")} dismissable={!busy} onClose={onClose} footer={<>
    <Button variant="secondary" disabled={busy} onClick={onClose}>{t("ETE/oC")}</Button>
    <Button variant="danger" type="submit" form="transfer-ownership" submitting={busy} disabled={!accepted || locked}>{t("Z5s7PM")}</Button>
  </>}>
    <form id="transfer-ownership" className="transferOwnership" onSubmit={(event) => void submit(event)}>
      <Summary guild={guild} user={user} />
      <div className="transferOwnershipFaces" style={{ backgroundImage: `url(${assetURL(getEffectiveTheme() === "light" ? "9e6b1daa9504d89c.svg" : "8b0b7b6309375fb9.svg")})` }}>
        {me && <Avatar size={80} src={displayAvatarURL(me, undefined, undefined)} />}
        <Avatar size={80} src={displayAvatarURL(user, undefined, undefined)} />
      </div>
      {monetizationEnabled(guild) && <InlineNotice>{tx("LAlucb", { server_subscription_owner_transfer_article: article })}</InlineNotice>}
      <Checkbox checked={accepted} disabled={locked || busy} onChange={accept}>{tx("xm6ACJ", { username: `@${user.username}` })}</Checkbox>
      {locked && <InlineNotice type="warning">
        {tx("A37vwK", { ticketUrl: `https://support.discord.com/hc/${getLocale().toLowerCase()}/requests/new?ticket_form_id=360000168511` })}</InlineNotice>}
      {error && <Text role="alert" color="text-feedback-critical">{error}</Text>}
    </form>
  </Modal>;
}
