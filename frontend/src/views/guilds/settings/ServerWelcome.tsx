import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Button, Field, FormDivider, Heading, Modal, Spinner, Text, TextArea, useFieldIds } from "@/components/common";
import type { Guild } from "@/discord/types";
import { t, tx } from "@/i18n";
import { CheckmarkLargeIcon, PencilIcon } from "@/icons";
import { saveServerWelcome, welcomeEnabled, type WelcomeChange } from "@/stores/actions/serverWelcome";
import { useAccess } from "@/stores/channelAccess";
import { canManageServerWelcome, loadServerWelcome, useServerWelcome, type WelcomeScreen } from "@/stores/serverWelcome";
import { guildIconURL } from "@/utils/cdn";
import { GuildBadge } from "../GuildBadge";
import { guildAcronym } from "../ordering";
import type { ServerEditorProps } from "./ServerEditor";
import { WelcomeChannels, WelcomeChoice, WelcomeWarning } from "./ServerWelcomeChannels";
import "./serverWelcome.css";

function WelcomeHeader({ guild }: { guild: Guild }) {
  const icon = guildIconURL(guild, 64, true);
  return <>
    <div className="serverWelcomeIcon" aria-hidden>{icon ? <img src={icon} width={64} height={64} alt="" /> : guildAcronym(guild.name)}</div>
    <Heading variant="heading-xl/semibold" color="text-default">{tx("0aydCN", {
      guildName: guild.name,
      guildNameHook: (name) => <span>
        {(guild.features.includes("VERIFIED") || guild.features.includes("PARTNERED")) && <GuildBadge guild={guild} />}
        <strong>{name}</strong>
      </span>,
    })}</Heading>
  </>;
}

interface PanelProps extends ServerEditorProps {
  screen: WelcomeScreen;
}

function WelcomePreview({ guild, screen, navigate, close }: Pick<PanelProps, "guild" | "screen" | "navigate"> & { close: () => void }) {
  function pick(id: string) {
    close();
    navigate(`channel:${id}`);
  }
  return <Modal title={t("3iCBUn")} onClose={close} footer={<Button variant="secondary" onClick={close}>{t("jizr82")}</Button>}>
    <div className="serverWelcomePreview">
      <WelcomeHeader guild={guild} />
      {screen.description != null && <Text variant="body-sm/normal">{screen.description}</Text>}
      <Heading variant="heading-xs/semibold">{t("haj5+i")}</Heading>
      <div className="serverWelcomeOptions">{screen.welcome_channels.map((item, index) =>
        <WelcomeChoice key={index} guild={guild} item={item} onPick={pick} />)}</div>
    </div>
  </Modal>;
}

function WelcomePanel({ guild, screen, onState, navigate, busy }: PanelProps) {
  const [preview, setPreview] = useState(false);
  const [draft, setDraft] = useState<{ screen: WelcomeScreen; change: WelcomeChange }>();
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const ids = useFieldIds();
  const mounted = useRef(false);
  const change = draft?.screen === screen ? draft.change : undefined;
  const channels = change?.welcome_channels ?? screen.welcome_channels;
  const enabled = guild.features.includes(welcomeEnabled);
  const disabled = busy || saving;
  useLayoutEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; onState({ dirty: false, busy: false }); };
  }, [onState]);
  useLayoutEffect(() => { onState({ dirty: !!change, busy: saving }); }, [change, saving, onState]);

  function reset() {
    setDraft(undefined);
    setFailed(false);
  }
  async function save(next: WelcomeChange, retry = false) {
    if (disabled) return;
    const items = next.welcome_channels;
    if (items && items.length === screen.welcome_channels.length && items.every((entry, index) => entry === screen.welcome_channels[index])) {
      reset();
      return;
    }
    setDraft({ screen, change: next });
    setSaving(true);
    try {
      await saveServerWelcome(guild, screen, next, () => mounted.current, retry);
      if (mounted.current) reset();
    } catch { if (mounted.current) setFailed(true); }
    finally { if (mounted.current) setSaving(false); }
  }
  return <section className="serverWelcome">
    <Heading variant="heading-lg/semibold">{t("2rkmDr")}</Heading>
    <Text className="serverWelcomeBanner"><WelcomeWarning />{tx("oj2vi+", {
      onboardingLink: (label) => <button type="button" disabled={disabled} onClick={() => navigate("onboarding")}>{label}</button>,
    })}</Text>
    <Text variant="body-sm/normal">{t("w2d74x")}</Text>
    <div className="serverWelcomeStatus">
      {enabled ? <CheckmarkLargeIcon size="md" className="serverWelcomeActive" /> : <PencilIcon size="md" />}
      <div>
        <Text variant="body-sm/normal">{t(enabled ? "JbB7Ql" : "/bd0Qv")}</Text>
        <Text variant="body-sm/normal">{t(enabled ? "TA1g7z" : "nc6r1B")}</Text>
      </div>
      {channels.length > 0 && <Button variant="secondary" size="small" disabled={disabled} onClick={() => setPreview(true)}>{t("5U0kL8")}</Button>}
      <Button variant={enabled ? "danger" : "brand"} size="small" disabled={disabled || !enabled}
        onClick={() => void save({ enabled: false })}>{t(enabled ? "R9GHya" : "JFfins")}</Button>
    </div>
    <div className="serverWelcomeCard">
      <div className="serverWelcomeHeader">
        <WelcomeHeader guild={guild} />
        <TextArea disabled value={screen.description ?? ""} placeholder={t("qzZHaX")} maxLength={140} />
      </div>
      <FormDivider className="serverWelcomeDivider" />
      <Field ids={ids} label={t("euJXzT")} description={t("VOnnnz")}>
        <div id={ids.controlId} role="group" aria-labelledby={ids.labelId} aria-describedby={ids.descriptionId}>
          <WelcomeChannels guild={guild} items={channels} disabled={disabled} onChange={(welcome_channels) => void save({ welcome_channels })} />
        </div>
      </Field>
    </div>
    {preview && <WelcomePreview guild={guild} screen={screen} navigate={navigate} close={() => setPreview(false)} />}
    {failed && change && <div className="serverEditorNotice">
      <Text role="alert" color="text-feedback-critical">{t("Z0/Wme")}</Text>
      <Button variant="secondary" disabled={disabled} onClick={reset}>{t("Rtib2H")}</Button>
      <Button submitting={saving} disabled={disabled} onClick={() => void save(change, true)}>{t("7NqTJn")}</Button>
    </div>}
  </section>;
}

export default function ServerWelcome(props: ServerEditorProps) {
  const { id } = props.guild;
  const allowed = useAccess(() => canManageServerWelcome(id));
  const screen = useServerWelcome(id);
  const [loaded, setLoaded] = useState<string>();
  useEffect(() => {
    if (!allowed) return;
    let mounted = true;
    void loadServerWelcome(id, () => mounted).then(() => { if (mounted) setLoaded(id); });
    return () => { mounted = false; };
  }, [id, allowed]);
  if (!allowed) return null;
  if (loaded !== id) return <Spinner type="spinningCircle" aria-label={t("ZTNur7")} />;
  return screen?.welcome_channels.length ? <WelcomePanel key={id} {...props} screen={screen} /> : null;
}
