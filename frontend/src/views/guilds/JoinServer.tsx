import type { ReactNode } from "react";
import { Button, Clickable, Heading, Text, TextInput } from "@/components/common";
import { t, tx } from "@/i18n";
import { destination } from "@/markdown/links";
import { navigate } from "@/router";
import { assetURL } from "@/utils/cdn";

const sampleCode = "hTKzmak";
const samples = [sampleCode, `https://discord.gg/${sampleCode}`, "https://discord.gg/wumpus-friends"];

export function isInviteInput(value: string) {
  const text = value.trim();
  const kind = text && destination(text.includes("/") ? text : `https://discord.gg/${text}`)?.kind;
  return kind === "invite" || kind === "template";
}

interface JoinFieldsProps {
  invite: string;
  setInvite: (invite: string) => void;
  busy: boolean;
  first: boolean;
  error?: ReactNode;
  onClose: () => void;
}

export function JoinFields({ invite, setInvite, busy, first, error, onClose }: JoinFieldsProps) {
  const input = { value: invite, onChange: setInvite, autoFocus: true, disabled: busy, error, placeholder: `https://discord.gg/${sampleCode}` };
  function discover() {
    onClose();
    navigate("/guild-discovery");
  }
  if (first) return <>
    <TextInput {...input} aria-label={t("qreV25")} helperText={t("kOiiUl", { inviteCode: sampleCode })} />
    <div className="guilds-joinActions">
      <Button type="submit" fullWidth submitting={busy} disabled={busy || !isInviteInput(invite)}>{t("s1kEub")}</Button>
      <Button variant="secondary" fullWidth disabled={busy} onClick={discover}>{t("c846NN")}</Button>
    </div>
  </>;
  return <>
    <TextInput {...input} label={t("qreV25")} required />
    <div>
      <Text variant="body-sm/medium" color="text-subtle">{t("Bnq46H")}</Text>
      <div className="guilds-inviteSamples">{samples.map((sample) =>
        <button key={sample} type="button" className="wc-focus-ring" disabled={busy} onClick={() => setInvite(sample)}>{sample}</button>)}</div>
    </div>
    <Clickable className="guilds-discoverRow" onClick={discover}>
      <img alt="" src={assetURL("7cd1df4da22b9bff.svg")} width={40} height={40} />
      <div>
        <Heading variant="heading-sm/semibold">{t("DwDxDU")}</Heading>
        <Text variant="body-xs/normal">{t("5RL4CD")}</Text>
      </div>
      <img className="guilds-discoverArrow" alt="" src={assetURL("050c2ac76232eff6.svg")} />
    </Clickable>
  </>;
}

export function CreateInstead({ onCreate }: { onCreate: () => void }) {
  return <Text variant="body-sm/normal" className="guilds-createInstead">{tx("9BRB6M", {
    createServerHook: (children, key) => <button key={key} type="button" className="guilds-inlineLink wc-focus-ring" onClick={onCreate}>{children}</button>,
  })}</Text>;
}
