import { useEffect, useId, useState } from "react";
import { Button, Clickable, Heading, Modal, Spinner, TabBar, Text, TextButton } from "@/components/common";
import type { Guild } from "@/discord/types";
import { t } from "@/i18n";
import { ChevronSmallRightIcon } from "@/icons";
import { errorText } from "@/platform/native";
import { navigateToGuild } from "@/router";
import { can, useChannel, useGuild, useGuilds, useUserStore } from "@/stores";
import { createGuild } from "@/stores/actions/guilds";
import { addToHub, loadOwnHubEntries, UNCATEGORIZED, useHubDirectory } from "@/stores/actions/hubDirectory";
import { hubPresets, type HubPreset } from "@/stores/actions/hubPresets";
import { assetURL } from "@/utils/cdn";
import { Permissions } from "@/utils/permissions";
import { ServerIconInput, ServerNameInput, useServerSession } from "@/views/guilds/ServerIconInput";
import { openModal } from "@/views/menus/shared";
import { EntryFields } from "./EntryFields";
import { EntryMenuButton } from "./EntryMenu";
import { HubGuildIcon } from "./HubGuildIcon";
import "./studentHub.css";

type Step = { page: "choose" | "templates" } | { page: "create"; preset: HubPreset }
  | { page: "describe"; guild: Guild } | { page: "describe"; preset: HubPreset } | { page: "done"; guild: Guild; created: boolean };

function Empty({ text }: { text: string }) {
  return <div className="hubEmpty">
    <img alt="" src={assetURL("25bc5e10b46556b8.svg")} />
    <Text>{text}</Text>
  </div>;
}

function ChooseServer({ channelId, hub, choose, create, onClose }: { channelId: string; hub: Guild; choose: (guild: Guild) => void; create: () => void; onClose: () => void }) {
  const [tab, setTab] = useState("available");
  const [loading, setLoading] = useState(true);
  const { own, entries } = useHubDirectory(channelId);
  const guilds = useGuilds().filter((guild) => guild.id !== hub.id && can(Permissions.ADMINISTRATOR, guild));
  const [ids] = useState(() => guilds.map(({ id }) => id));
  useEffect(() => {
    let mounted = true;
    void loadOwnHubEntries(channelId, ids).catch(() => undefined).finally(() => { if (mounted) setLoading(false); });
    return () => { mounted = false; };
  }, [channelId, ids]);
  const added = tab === "added", rows = guilds.filter(({ id }) => own.has(id) === added);
  return <Modal title={t("9SKJdF", { guildName: hub.name })} subtitle={t("pYFZ9p")} size="medium" onClose={onClose} footer={<div className="hubCreate">
    <Heading variant="heading-lg/semibold">{t("pgCZRP")}</Heading>
    <Button variant="secondary" fullWidth onClick={create}>{t("WqJbLi")}</Button>
  </div>}>
    <TabBar className="hubTabs" items={[{ id: "available", label: t("FTe8HS") }, { id: "added", label: t("epOumr") }]} selected={tab} onSelect={setTab} />
    <div className="hubServers">{loading ? <Spinner /> : !rows.length ? <Empty text={t(added ? "WJLuKK" : "liuEhd")} /> : rows.map((guild) => {
      const entry = entries?.get(guild.id);
      return added ? <div key={guild.id} className="hubServer">
        <HubGuildIcon guild={guild} size={40} /><Text className="hubServerName">{guild.name}</Text>{entry && <EntryMenuButton entry={entry} className="hubServerMenu" />}
      </div> : <Clickable key={guild.id} className="hubServer hubServerChoice" onClick={() => choose(guild)}>
        <HubGuildIcon guild={guild} size={40} /><Text className="hubServerName" variant="body-md/semibold">{guild.name}</Text><ChevronSmallRightIcon size="md" />
      </Clickable>;
    })}</div>
  </Modal>;
}

function Templates({ hub, choose, back, onClose }: { hub: Guild; choose: (preset: HubPreset) => void; back: () => void; onClose: () => void }) {
  const [first, ...rest] = hubPresets();
  const row = (preset: HubPreset) => <button key={preset.id} type="button" className="wc-focus-ring" onClick={() => choose(preset)}>
    <img alt="" src={assetURL(preset.image)} width={48} height={48} />
    <Text tag="span" variant="body-md/semibold">{preset.label}</Text>
    <ChevronSmallRightIcon size="md" />
  </button>;
  return <Modal title={t("T7aLYT", { guildName: hub.name })} subtitle={t("RA+St6")} size="medium" onClose={onClose}
    footerInput={<TextButton variant="secondary" textVariant="body-sm/medium" onClick={back}>{t("13/7kX")}</TextButton>}>
    <div className="guilds-serverTemplates hubTemplates">{row(first)}<Text tag="h3" variant="body-sm/medium">{t("JGDkfg")}</Text>{rest.map(row)}</div>
  </Modal>;
}

function AddedServer({ hub, guild, created, onClose }: { hub: Guild; guild: Guild; created: boolean; onClose: () => void }) {
  return <Modal aria-label={t("CueiPY")} size="medium" onClose={onClose} footer={created ? <>
    <Button variant="secondary" onClick={onClose}>{t("X/VABv")}</Button>
    <Button onClick={() => { navigateToGuild(guild.id); onClose(); }}>{t("DymAQt")}</Button>
  </> : <Button fullWidth onClick={onClose}>{t("X0WK+6")}</Button>}>
    <div className="hubDone">
      <HubGuildIcon guild={guild} size={80} />
      <Heading variant="heading-xl/semibold">{t("CueiPY")}</Heading>
      <Text>{t(created ? "eIxPSv" : "R7Pqn5", { guildName: hub.name })}</Text>
    </div>
  </Modal>;
}

function AddServerDialog({ channelId, category: initial, onClose }: { channelId: string; category?: number; onClose: () => void }) {
  const hub = useGuild(useChannel(channelId)?.guild_id);
  const { active, sameSession: same } = useServerSession(onClose);
  const formId = useId();
  const [step, setStep] = useState<Step>({ page: "choose" });
  const [name, setName] = useState(""), [icon, setIcon] = useState<string | null>(null);
  const [description, setDescription] = useState(""), [category, setCategory] = useState(initial ?? UNCATEGORIZED);
  const [made, setMade] = useState<Guild>();
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  if (!active || !hub) return null;
  const go = (next: Step) => { setError(""); setStep(next); };

  if (step.page === "choose") return <ChooseServer channelId={channelId} hub={hub} choose={(guild) => go({ page: "describe", guild })}
    create={() => go({ page: "templates" })} onClose={onClose} />;
  if (step.page === "templates") return <Templates hub={hub} choose={(preset) => go({ page: "create", preset })} back={() => go({ page: "choose" })} onClose={onClose} />;
  if (step.page === "done") return <AddedServer hub={hub} guild={step.guild} created={step.created} onClose={onClose} />;
  if (step.page === "create") {
    const { preset } = step, valid = name.trim().length >= 2;
    return <Modal title={t("2H6Nij")} subtitle={t("AAfVqR")} size="small" onClose={onClose} className="guilds-serverModal"
    footerInput={<TextButton variant="secondary" textVariant="body-sm/medium" onClick={() => go({ page: "templates" })}>{t("13/7kX")}</TextButton>} footer={<>
      <Button type="submit" form={formId} disabled={!valid}>{t("CumH4u")}</Button>
    </>}>
      <ServerIconInput icon={icon} onChange={setIcon} disabled={false} />
      <form id={formId} className="guilds-serverForm" onSubmit={(event) => { event.preventDefault(); if (valid) go({ page: "describe", preset }); }}>
        <ServerNameInput name={name} setName={setName} disabled={false} />
        {error && <p className="guilds-error" role="alert">{error}</p>}
      </form>
    </Modal>;
  }

  async function add() {
    if (busy || step.page !== "describe") return;
    setBusy(true);
    setError("");
    try {
      const guild = "guild" in step ? step.guild : made ?? await createGuild(name, step.preset, icon);
      if (!("guild" in step)) setMade(guild);
      if (!isCurrent()) return;
      await addToHub(channelId, guild.id, description, category);
      if (isCurrent()) go({ page: "done", guild, created: !("guild" in step) });
    } catch (reason) { if (isCurrent()) setError(errorText(reason)); }
    finally { setBusy(false); }
  }
  function isCurrent() { return same(useUserStore.getState()); }
  const previous: Step = "preset" in step ? { page: "create", preset: step.preset } : { page: "choose" };
  return <Modal title={t("5bQcoa")} subtitle={t("Ie60Wc")} size="medium" onClose={onClose} dismissable={!busy}
    footerInput={!made && <TextButton variant="secondary" disabled={busy} onClick={() => go(previous)}>{t("13/7kX")}</TextButton>}
    footer={<Button submitting={busy} disabled={busy || !description || category === UNCATEGORIZED} onClick={() => void add()}>{t("H9jxS1")}</Button>}>
    <EntryFields channelId={channelId} description={description} setDescription={setDescription} category={category} setCategory={setCategory} error={error} disabled={busy} />
  </Modal>;
}

export function openAddHubServer(channelId: string, category?: number) {
  openModal((close) => <AddServerDialog channelId={channelId} category={category} onClose={close} />);
}
