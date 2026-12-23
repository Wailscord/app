import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Button, Checkbox, Modal, Spinner, Tag, Text } from "@/components/common";
import type { Channel } from "@/discord/types";
import { showToast } from "@/extensions/registry";
import { getLocale, t } from "@/i18n";
import { AppsIcon, RobotIcon } from "@/icons";
import { prepareAppRemoval, type ProjectRemoval, type RemovalSource } from "@/stores/actions/conjureRemoval";
import { onDispatch } from "@/stores/dispatcher";
import "./conjureRemoval.css";

interface Props {
  guildId: string;
  source: RemovalSource;
  close(): void;
  removed(): void;
  children: ReactNode;
}

const failure = "Couldn’t remove the app. Try again.";
function channelNames(channels: Channel[]) {
  return new Intl.ListFormat(getLocale(), { type: "conjunction" }).format(channels.map((c) => `#${c.name}`));
}

function Item({ name, channel, checked, toggle, disabled }: {
  name: string; channel?: boolean; checked?: boolean; toggle?(checked: boolean): void; disabled?: boolean;
}) {
  const Icon = channel ? AppsIcon : RobotIcon;
  const content = <><Icon size="sm" /><Text tag="span" variant="body-sm/medium" color="text-subtle">{name}</Text></>;
  if (!toggle) return <div className="projectRemovalItem">{content}</div>;
  return <button type="button" className="projectRemovalItem wc-focus-ring" role="checkbox" aria-checked={!!checked} disabled={disabled}
    onClick={() => toggle(!checked)}>{content}<Checkbox displayOnly checked={!!checked} disabled={disabled} /></button>;
}

function ProjectConfirm({ plan, channel, close, removed }: Pick<Props, "close" | "removed"> & { plan: ProjectRemoval; channel?: Channel }) {
  const [channels, setChannels] = useState(plan.channels.length > 0);
  const [preview, setPreview] = useState(false);
  const [rest, setRest] = useState(plan.canRemoveRest);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState(false);
  const submitting = useRef(false);
  const { appName, guildName, isPreview } = plan;
  const name = <span className="projectRemovalName">{appName} <Tag type="BOT" /></span>;
  const title = channel ? t("8D8Rsb") : <>Remove {name}?</>;
  const subtitle = channel ? <>Are you sure? This channel is powered by {name}.</> : isPreview ?
    `This removes the preview bot from ${guildName}. The app itself stays.` :
    `This removes the live version from ${guildName}, including its bot and App Channels. Your draft stays saved until its owner adds it again.`;
  async function submit() {
    if (submitting.current) return;
    submitting.current = true;
    setPending(true);
    setError(false);
    try {
      await plan.submit({ channels, preview, rest });
      if (!isPreview && (!channel || rest)) showToast(`${appName} was removed from ${guildName}.`, { kind: "success" });
      removed();
    } catch {
      submitting.current = false;
      setPending(false);
      setError(true);
    }
  }
  return <Modal title={title} aria-label={channel ? t("8D8Rsb") : `Remove ${appName}?`} subtitle={subtitle} size="small"
    className="projectRemoval" onClose={close} dismissable={!pending} footer={<>
      <Button variant="secondary" onClick={close} disabled={pending}>{t("ETE/oC")}</Button>
      <Button variant="danger" onClick={() => void submit()} submitting={pending}>{channel ? t("8D8Rsb") : "Remove"}</Button>
    </>}>
    {channel ? plan.canRemoveRest && <>
      <Checkbox checked={rest} onChange={setRest} disabled={pending}>Remove the rest of this app too</Checkbox>
      <div className="projectRemovalItems" data-dimmed={!rest}>
        {plan.channels.map((c) => c.id !== channel.id && <Item key={c.id} channel name={`#${c.name}`} />)}
        <Item name={appName} />
        <Item name={plan.preview?.name ?? `${appName} (Preview)`} />
      </div>
    </> : !isPreview && <>
      {(plan.channels.length > 0 || plan.preview) && <>
        <Text variant="body-md/semibold" color="text-strong">This will also remove:</Text>
        <div className="projectRemovalItems">
          {!!plan.channels.length && <Item name={channelNames(plan.channels)} channel checked={channels} toggle={setChannels} disabled={pending} />}
          {plan.preview && <Item name={plan.preview.name} checked={preview} toggle={setPreview} disabled={pending || !plan.preview.removable} />}
        </div>
      </>}
      {!!plan.kept.length && <Text variant="body-sm/normal" color="text-muted">
        {channelNames(plan.kept)} will stay in the server. Deleting channels takes Manage Channels.
      </Text>}
    </>}
    {error && <Text role="alert" color="text-feedback-critical">{failure}</Text>}
  </Modal>;
}

export function ConjureRemoval({ guildId, source: initial, close, removed, children }: Props) {
  const [source] = useState(initial);
  const dismiss = useRef(close);
  useLayoutEffect(() => { dismiss.current = close; }, [close]);
  const [plan, setPlan] = useState<ProjectRemoval | null>();
  const [failed, setFailed] = useState(false);
  useLayoutEffect(() => {
    let live = true;
    const off = onDispatch(({ t, d }) => {
      if (source.kind === "channel" && t === "CHANNEL_DELETE" && d && typeof d === "object" && "id" in d && d.id === source.channel.id) {
        dismiss.current();
        return;
      }
      if (source.kind === "kick" && t === "GUILD_MEMBER_REMOVE" && d && typeof d === "object" && "guild_id" in d && d.guild_id === guildId &&
        "user" in d && d.user && typeof d.user === "object" && "id" in d.user && d.user.id === source.botId) {
        dismiss.current();
        return;
      }
      if (t === "READY" || t === "AUTH_SESSION_CHANGE" || t === "LOGOUT" ||
        ((t === "GUILD_INTEGRATIONS_UPDATE" || t === "INTEGRATION_DELETE" || t === "INTEGRATION_UPDATE" || t === "INTEGRATION_CREATE") &&
          d && typeof d === "object" && "guild_id" in d && d.guild_id === guildId)) {
        live = false;
        setFailed(true);
      }
    });
    prepareAppRemoval(guildId, source, () => live).then((value) => { if (live) setPlan(value); }, () => { if (live) setFailed(true); });
    return () => { live = false; off(); };
  }, [guildId, source]);
  if (failed || plan === undefined) return <Modal size="small" onClose={close} aria-label={t("ebGf4m")}>
    {failed ? <Text role="alert" color="text-feedback-critical">{failure}</Text> : <Spinner />}
  </Modal>;
  if (plan === null) return children;
  return <ProjectConfirm plan={plan} channel={source.kind === "channel" ? source.channel : undefined} close={close} removed={removed} />;
}
