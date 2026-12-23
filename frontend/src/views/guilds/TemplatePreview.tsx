import { useEffect, useId, useState, type SubmitEvent } from "react";
import { Button, Heading, Modal, Spinner, Text } from "@/components/common";
import { ChannelType } from "@/discord/types";
import { t, tx, type MessageKey } from "@/i18n";
import { CheckmarkSmallIcon, ChevronSmallDownIcon } from "@/icons";
import { navigateToGuild } from "@/router";
import { createGuild } from "@/stores/actions/guilds";
import { resolveGuildTemplate, type GuildTemplate } from "@/stores/actions/guildTemplates";
import { DiscordAPIError } from "@/stores/actions/messages";
import { useUserStore } from "@/stores/user";
import { assetURL } from "@/utils/cdn";
import { intToHex } from "@/utils/colors";
import { ChannelIcon } from "./ChannelIcon";
import { ServerIconInput, ServerNameInput, useServerSession } from "./ServerIconInput";

type Featured = [image: string, header: MessageKey, description: MessageKey, label: MessageKey, name: MessageKey, author?: string];
const featured = new Map<string, Featured>([
  ["fVfBazbqjhXg", ["d5d80459b37f5188.svg", "x7+QD9", "11e3sB", "dqIIT8", "23nK4J"]],
  ["64UDvRNCC52Y", ["31ffb06838f6c40d.svg", "AhPF5a", "j8g45p", "h92KNA", "m0gjgY"]],
  ["6exdzMgjZgah", ["d5cbbbeef04f0c64.svg", "Wx7UUY", "Eazykp", "qRmhxu", "odrS6x"]],
  ["4sgbPdCjzAYU", ["8625a438fc98fc6a.svg", "sn5Z8t", "0RE0DR", "ywzcXf", "T1ocgk"]],
  ["hgM48av5Q69A", ["772a77f084bdc6f1.svg", "QmGwQ6", "zJiGfG", "AERuYh", "MPaut5"]],
  ["FbwUwRp4j8Es", ["3bc42892e136cfd2.svg", "sJDGZT", "ILQuET", "aEHEag", "jvVOeZ"]],
  ["WYAQmEzjw3Pj", ["cdba21ab8fd12e0d.svg", "M/gqdd", "shE8hW", "k80WHf", "xhgNd0"]],
  ["Ctg7PUHcQmZu", ["8332f8e39d75d968.svg", "v6JIt3", "v71ZJG", "dBih7e", "VlEPTN"]],
  ["PJ6VvgEJYg45", ["4998f0eda0468b2f.svg", "zHGbB/", "KQo/dF", "dBih7e", "Y6Qfju"]],
  ["UqzZCTj2zfwy", ["d2c5474df2e3a692.png", "Gde9Ve", "GPMwST", "dBih7e", "Y6Qfju", "GitHub Education"]],
]);

function Summary({ template }: { template: GuildTemplate }) {
  const entry = featured.get(template.code);
  const creator = entry ? entry[5] ?? "Discord" : template.creator?.username;
  return <section className="templateInfo scroller-thin">
    <div className="templateSummary">
      {entry ? <>
        <img alt="" src={assetURL(entry[0])} />
        <Heading variant="heading-xl/semibold">{t(entry[1])}</Heading>
        <Text className="templateDescription" color="text-subtle">{t(entry[2])}</Text>
      </> : <>
        <Heading variant="heading-xl/semibold">{t("xr59t7")}</Heading>
        <Text color="text-muted">{t("h+vyO6")}</Text>
        <Heading variant="heading-xl/semibold">{template.name}</Heading>
        {template.description && <Text className="templateDescription" color="text-subtle">{template.description}</Text>}
      </>}
      <Text className="templateUsage" variant="body-sm/normal">{tx(creator ? "TTcKAw" : "cGXXHL", {
        usageCount: template.usage_count, creator,
        creatorHook: (children, key) => <strong key={key}>{entry && <CheckmarkSmallIcon size="xs" />}{children}</strong>,
      })}</Text>
    </div>
  </section>;
}

type Layout = GuildTemplate["serialized_source_guild"];
function channelOrder(channel: Layout["channels"][number]) {
  return channel.parent_id == null ? 10000 * Number(channel.id) : 10000 * Number(channel.parent_id) + Number(channel.id);
}

function Structure({ layout }: { layout: Layout }) {
  const channels = layout.channels.toSorted((a, b) => channelOrder(a) - channelOrder(b));
  const roles = layout.roles.filter((role) => String(role.id) !== String(layout.id ?? 0)).reverse();
  return <div className="templateStructure">
    <Heading level={3} variant="heading-sm/semibold">{t("Zxk1OF")}</Heading>
    <div className="templateChannels">
      {channels.map(({ id, type, name }) => {
        const category = type === ChannelType.GUILD_CATEGORY;
        return <div key={id} className={category ? "templateChannel category" : "templateChannel"}>
          {category ? <ChevronSmallDownIcon /> : <ChannelIcon channel={{ id: String(id), type }} />}
          <Text tag="span" variant="body-sm/normal" color="none">{name}</Text>
        </div>;
      })}
    </div>
    <Text variant="body-sm/normal" color="text-muted">{t("de7DpI")}</Text>
    {roles.length > 0 && <>
      <Heading level={3} variant="heading-sm/semibold">{t("RJ1e/r")}</Heading>
      <ul className="templateRoles">{roles.map((role) => <li key={role.id} style={{ color: intToHex(role.color) ?? "var(--text-muted)" }}>
        <Text tag="span" variant="body-sm/medium">{role.name}</Text>
      </li>)}</ul>
    </>}
  </div>;
}

interface PreviewProps {
  code: string;
  account: string;
  close: () => void;
  saved?: GuildTemplate;
  onCreated?: () => void;
}

export function TemplatePreview({ code, account, close, saved, onCreated }: PreviewProps) {
  const { active, sameSession } = useServerSession(close, account);
  const [template, setTemplate] = useState(saved);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const [busy, setBusy] = useState(false);
  const [reading, setReading] = useState(false);
  const [icon, setIcon] = useState<string | null>(null);
  const [name, setName] = useState(() => t(featured.get(code)?.[4] ?? "Y6Qfju", { username: useUserStore.getState().users.get(account)?.username }));
  const formId = useId();
  useEffect(() => {
    if (!active || saved) return;
    let live = true;
    resolveGuildTemplate(code).then((value) => {
      if (live) setTemplate(value);
    }).catch((e: unknown) => {
      if (live) setError(t(e instanceof DiscordAPIError && e.status === 404 ? "z78Oz5" : "4sILBU"));
    });
    return () => { live = false; };
  }, [code, active, saved, retry]);
  if (!active) return null;
  if (!template) return <Modal title={t(error ? "mDFGFj" : "YI3iV6")} onClose={close}>
    {error ? <div className="guildSettingsRow"><Text role="alert">{error}</Text>
      <Button variant="secondary" onClick={() => { setError(""); setRetry(retry + 1); }}>{t("w3ND8L")}</Button>
    </div> : <Spinner type="spinningCircle" />}
  </Modal>;
  const disabled = busy || reading || name.trim().length < 2;
  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    event.stopPropagation();
    if (disabled || !sameSession(useUserStore.getState())) return;
    setBusy(true);
    setError("");
    try {
      const guild = await createGuild(name, code, icon);
      if (!sameSession(useUserStore.getState())) return;
      close();
      onCreated?.();
      navigateToGuild(guild.id);
    } catch (e) {
      setError(e instanceof DiscordAPIError && e.status === 404 ? t("z78Oz5") : e instanceof Error ? e.message : t("4sILBU"));
    } finally { setBusy(false); }
  }
  const footer = <>
    <Button variant="secondary" disabled={busy} onClick={close}>{t("cpT0Cq")}</Button>
    <Button type="submit" form={formId} disabled={disabled} submitting={busy}>{t("CumH4u")}</Button>
  </>;
  return <Modal aria-label={t("YI3iV6")} className="templatePreview" size="xxl" onClose={close} dismissable={!busy} footer={footer}>
    <div className="templateLayout">
      <Summary template={template} />
      <section className="templateSetup scroller-thin">
        <Heading variant="heading-xl/semibold">{t("UNFvtM")}</Heading>
        <form id={formId} onSubmit={submit} className="guilds-serverForm">
          <ServerIconInput icon={icon} onChange={setIcon} onError={setError} setReading={setReading} disabled={busy || reading} />
          <ServerNameInput name={name} setName={setName} label={t(featured.get(code)?.[3] ?? "dBih7e")} disabled={busy} />
          {error && <p className="guilds-error" role="alert">{error}</p>}
        </form>
        <Structure layout={template.serialized_source_guild} />
      </section>
    </div>
  </Modal>;
}
