import { useEffect, useState } from "react";
import { Button, Modal, Spinner, Text } from "@/components/common";
import type { MainActivityApplication, MainActivityPrompt } from "@/discord/mainActivity";
import type { ApplicationCommand } from "@/stores/actions/composer";
import type { Channel } from "@/discord/types";
import { showToast } from "@/extensions/registry";
import { t } from "@/i18n";
import { proxied } from "@/platform/native";
import { executeCommand, fetchAppCommandIndex, fetchCommandIndex } from "@/stores/actions/composer";
import { getChannel, isThread } from "@/stores/channel";
import { can } from "@/stores/permission";
import { Permissions } from "@/utils/permissions";
import { showActionError } from "@/views/menus/alert";
import { deliver, partyRecipients, type InviteRecipient } from "./activityInvite";
import { ShareDestinations } from "./MainActivityShare";

type Request = Extract<MainActivityPrompt, { type: "shareCommand" }>["command"];
const BOOLEAN = 5, STRING = 3, INTEGER = 4, NUMBER = 10, CHAT = 1;

export function commandOptions(command: ApplicationCommand, options: Request["options"] = []) {
  return options.map(({ name, value }) => {
    const type = command.options?.find((option) => option.name === name)?.type ?? STRING;
    return { type, name, value: type === BOOLEAN ? value === "true" : type === INTEGER || type === NUMBER ? Number(value) : value };
  });
}

function useCommand(applicationId: string, name: string, origin: Channel | undefined) {
  const [command, setCommand] = useState<ApplicationCommand | null>();
  useEffect(() => {
    let active = true;
    const pick = ({ application_commands: commands }: { application_commands: ApplicationCommand[] }) =>
      commands.find((entry) => entry.application_id === applicationId && entry.type === CHAT && entry.name === name);
    async function load() {
      return pick(await fetchAppCommandIndex(applicationId)) ?? (origin && pick(await fetchCommandIndex(origin)));
    }
    void load().catch(() => undefined).then((found) => { if (active) setCommand(found ?? null); });
    return () => { active = false; };
  }, [applicationId, name, origin]);
  return command;
}

function CommandPreview({ request }: { request: Request }) {
  const { content, image, buttons } = request;
  if (!content && !image && !buttons?.length) return null;
  return <div className="activityCommandPreview">
    {content && <Text variant="body-sm/normal" dir="auto">{content}</Text>}
    {image && <img src={proxied(image.url)} width={image.width} height={image.height} alt="" />}
    {!!buttons?.length && <div>{buttons.map((label, index) => <Button key={index} size="small" variant="secondary" disabled>{label}</Button>)}</div>}
  </div>;
}

function blocked({ channel }: InviteRecipient, origin: string | undefined) {
  if (!channel?.guild_id) return;
  if (channel.id === origin) return t("mD4gqe");
  if (channel.rate_limit_per_user && !can(Permissions.MANAGE_MESSAGES, channel) && !can(Permissions.MANAGE_CHANNELS, channel)) return t("Icu3bf");
  if (isThread(channel) || !can(Permissions.USE_APPLICATION_COMMANDS, channel)) return t("v8MLqz");
}

interface Props {
  account: string;
  app: MainActivityApplication;
  request: Request;
  channelId?: string;
  check(): void;
  onClose(shared: boolean): void;
}

export function MainActivityCommandShare({ account, app, request, channelId, check, onClose }: Props) {
  const origin = getChannel(channelId);
  const command = useCommand(app.id, request.name, origin);
  const required = request.launchChannel ? origin?.id : undefined;
  const [selected, select] = useState(() => required ?
    partyRecipients(account, app.id, origin?.name ?? "", 100, "link").filter(({ channel }) => channel?.id === required) : []);
  const [busy, setBusy] = useState(false);
  async function send(found: ApplicationCommand) {
    setBusy(true);
    let sent = false;
    for (const row of selected) {
      try {
        await deliver(account, row, check, async (id) => {
          const channel = getChannel(id);
          if (channel) await executeCommand(channel, found, commandOptions(found, request.options));
        });
        sent = true;
      } catch (error) { showActionError(error); }
    }
    if (sent) showToast(t("5WjJcl"));
    onClose(sent);
  }
  const close = () => { if (!busy) onClose(false); };
  if (!command) return <Modal title={t("fuFvwx")} onClose={close} footer={command === null && <Button onClick={close}>{t("cpT0Cq")}</Button>}>
    {command === null ? <Text>{t("yAk8ZT")}</Text> : <Spinner />}
  </Modal>;
  return <Modal title={t("hajTkz", { appName: app.name })} subtitle={selected.length >= 5 ? t("/KhyPe", { count: 5 }) : t("DF+q2l")} onClose={close} footer={<>
    <Button variant="secondary" disabled={busy} onClick={close}>{t("cpT0Cq")}</Button>
    <Button disabled={!selected.length} submitting={busy} onClick={() => void send(command)}>{t("TXNS7S")}</Button>
  </>}>
    <CommandPreview request={request} />
    <ShareDestinations account={account} application={app.id} selected={selected} select={select} busy={busy} moment={false} attach={false}
      blocked={(row) => blocked(row, required)} />
  </Modal>;
}
