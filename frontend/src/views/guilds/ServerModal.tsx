import { Fragment, useId, useState, type ReactNode, type SubmitEvent } from "react";
import { Anchor, Button, ContextMenu, Heading, Modal, Text, TextButton, cx } from "@/components/common";
import { ChannelType } from "@/discord/types";
import { t, tx, type TagHandler } from "@/i18n";
import { ChevronSmallRightIcon } from "@/icons";
import { InvitePreview } from "@/markdown/InvitePreview";
import { destination } from "@/markdown/links";
import { assetURL } from "@/utils/cdn";
import { channelPath, navigate, navigateToGuild, navigateToInviteChannel } from "@/router";
import { getGuilds, useCurrentUser, useUserStore } from "@/stores";
import { guildPresets, type GuildPreset } from "@/stores/actions/guildPresets";
import { InviteApprovalRequired, InviteUnusable, createGuild, joinInvite, type Invite } from "@/stores/actions/guilds";
import { DiscordAPIError } from "@/stores/actions/messages";
import { getUserExperimentBucket } from "@/stores/experiments";
import { atGuildLimit, inviteErrorText, underageForServer } from "@/stores/inviteErrors";
import { murmurhash3 } from "@/utils/murmurhash";
import { openAgeGate } from "@/views/authentication/AgeGate";
import { openModal } from "@/views/menus/shared";
import { CreateInstead, JoinFields } from "./JoinServer";
import { openServerCapUpsell } from "./ServerCapUpsell";
import { ServerIconInput, ServerNameInput, useServerSession } from "./ServerIconInput";
import { TemplatePreview } from "./TemplatePreview";

const images = {
  CREATE: "b30f13ee315c2568.svg",
  GAMING: "261f952bf028fa34.svg",
  FRIENDS: "d804200b134c9327.svg",
  STUDY: "4900b53e7b34c3a5.svg",
  SCHOOL_CLUB: "2f1587b0c86b42e2.svg",
  LOCAL_COMMUNITY: "31f3db39524533b6.svg",
  CREATORS: "d8fed3f03866afe2.svg",
};

const articleLink: TagHandler = (children, key, href) => <Anchor key={key} href={href}>{children}</Anchor>;

type Step = { page: "intro" | "join" } | { page: "audience" | "create"; preset: GuildPreset } | { page: "template"; code: string }
  | { page: "invite"; invite: Invite };

function Choice({ image, label, onClick, autoFocus }: { image: string; label: string; onClick: () => void; autoFocus?: boolean }) {
  return <button type="button" className="wc-focus-ring" onClick={onClick} autoFocus={autoFocus}>
    <img alt="" src={assetURL(image)} width={48} height={48} />
    <Text tag="span" variant="body-md/semibold">{label}</Text>
    <ChevronSmallRightIcon size="md" />
  </button>;
}

function PresetChoices({ select }: { select: (preset: GuildPreset) => void }) {
  return <div className="guilds-serverTemplates">
    {guildPresets().map((preset, index) => <Fragment key={preset.id}>
      {index === 1 && <Text tag="h3" variant="body-sm/medium">{t("JGDkfg")}</Text>}
      <Choice image={images[preset.id]} label={preset.label} autoFocus={index === 0} onClick={() => select(preset)} />
    </Fragment>)}
  </div>;
}

function AudienceChoices({ customize }: { customize: () => void }) {
  return <div className="guilds-serverTemplates">
    <Choice image="7f384b2c31f586cd.svg" label={t("uE7zcu")} autoFocus onClick={customize} />
    <Choice image="2f0ebe181e1cce00.svg" label={t("h9Q1lG")} onClick={customize} />
    <Text variant="body-sm/normal" className="guilds-skipAudience">{tx("SMc+Gz", {
      $link: (children, key) => <button key={key} type="button" className="guilds-inlineLink wc-focus-ring" onClick={customize}>{children}</button>,
    })}</Text>
  </div>;
}

export function openServerModal(page?: "join") {
  if (atGuildLimit()) return openServerCapUpsell();
  const joinFirst = getUserExperimentBucket(murmurhash3("2026-10-add-server-join-first")) === 1;
  openModal((close) => <ServerModal joinFirst={joinFirst} page={page} onClose={close} />);
}

export function AddServerMenu({ onClose }: { onClose(): void }) {
  return <ContextMenu aria-label={t("HpQykc")} onClose={onClose} items={[
    { type: "item", id: "join", label: t("yRjK4p"), action: () => openServerModal("join") },
    { type: "item", id: "create", label: t("B44MTm"), action: () => openServerModal() },
  ]} />;
}

function ChoosePreset({ select, join, onClose }: { select(preset: GuildPreset): void; join(): void; onClose(): void }) {
  const footer = <div className="guilds-joinFooter">
    <Heading variant="heading-lg/semibold">{t("N+Mi/U")}</Heading>
    <Button fullWidth variant="secondary" onClick={join}>{t("riOUtB")}</Button>
  </div>;
  return <Modal title={t(getGuilds().length ? "5HZu07" : "9U0b1k")} subtitle={t("wti/H4")} size="small" onClose={onClose} className="guilds-serverModal guilds-choosePreset" footer={footer}>
    <PresetChoices select={select} />
  </Modal>;
}

interface ServerModalProps {
  joinFirst?: boolean;
  page?: "join" | "intro";
  onClose(): void;
  onCreated?(guildId: string): void;
}

export function ServerModal({ joinFirst = false, page = joinFirst ? "join" : "intro", onClose, onCreated }: ServerModalProps) {
  const user = useCurrentUser();
  const { active, sameSession } = useServerSession(onClose);
  const formId = useId();
  const [step, setStep] = useState<Step>({ page });
  const [name, setName] = useState(() => t("Y6Qfju", { username: user?.username ?? "" }));
  const [icon, setIcon] = useState<string | null>(null);
  const [invite, setInvite] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ReactNode>("");
  if (!active || !user) return null;
  if (step.page === "template") return <TemplatePreview code={step.code} account={user.id} close={onClose} />;
  if (step.page === "invite") return <InvitePreview code={step.invite.code} account={user.id} expectedInvite={step.invite} close={onClose} />;

  function back() {
    setError("");
    setStep(step.page === "create" ? { page: "audience", preset: step.preset } : { page: "intro" });
  }

  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !sameSession(useUserStore.getState())) return;
    if (step.page === "join") {
      if (!invite.trim()) { if (!joinFirst) setError(t("IRq5ah")); return; }
      const target = destination(invite.trim());
      if (target?.kind === "template") {
        setStep({ page: "template", code: target.code });
        return;
      }
    } else if (step.page !== "create" || name.trim().length < 2) return;
    setBusy(true);
    setError("");
    try {
      if (step.page === "create") {
        const guild = await createGuild(name.trim(), step.preset, icon);
        if (!sameSession(useUserStore.getState())) return;
        navigateToGuild(guild.id);
        onCreated?.(guild.id);
      } else {
        const result = await joinInvite(invite.trim());
        if (!sameSession(useUserStore.getState())) return;
        if (result.guild) navigateToInviteChannel(result.guild.id, result.channel);
        else if (result.channel?.type === ChannelType.GROUP_DM) navigate(channelPath(null, result.channel.id));
      }
      onClose();
    } catch (e) {
      if (!sameSession(useUserStore.getState())) return;
      if (e instanceof InviteApprovalRequired) setStep({ page: "invite", invite: e.invite });
      else if (step.page === "create") setError(e instanceof Error ? e.message : String(e));
      else {
        if (underageForServer(e)) openAgeGate("join");
        setError(e instanceof DiscordAPIError && e.status !== 404 ? inviteErrorText(e, articleLink) : t(e instanceof DiscordAPIError || e instanceof InviteUnusable ? "GEYI+Z" : "dDZRdy"));
      }
    } finally { setBusy(false); }
  }

  if (step.page === "intro") return <ChoosePreset select={(preset) => setStep({ page: "audience", preset })} join={() => setStep({ page: "join" })} onClose={onClose} />;

  const backButton = <TextButton variant={step.page === "join" ? "primary" : "secondary"} textVariant="body-sm/medium" disabled={busy} onClick={back}>{t("13/7kX")}</TextButton>;
  if (step.page === "audience") {
    return <Modal title={t("f3MvGS")} subtitle={t("nOzc7w")} size="small" onClose={onClose} className="guilds-serverModal" footerInput={backButton} footer={<></>}>
      <AudienceChoices customize={() => setStep({ page: "create", preset: step.preset })} />
    </Modal>;
  }

  const creating = step.page === "create", first = joinFirst && !creating;
  const footer = first ? <CreateInstead onCreate={() => { setError(""); setStep({ page: "intro" }); }} /> :
    <Button form={formId} type="submit" submitting={busy} disabled={busy || creating && name.trim().length < 2}>{creating ? t("CumH4u") : t("Ts/9Ac")}</Button>;
  return <Modal title={creating ? t("2H6Nij") : t(first ? "5hrFyt" : "riOUtB")} subtitle={creating ? t("AAfVqR") : t(first ? "/60ZFP" : "7jub2t")} size="small" onClose={onClose} dismissable={!busy} className={cx("guilds-serverModal", !creating && "guilds-joinServer")} footerInput={first ? undefined : backButton} footer={footer}>
    {creating && <ServerIconInput icon={icon} onChange={setIcon} disabled={busy} />}
    <form id={formId} onSubmit={submit} className="guilds-serverForm">
      {creating ? <ServerNameInput name={name} setName={setName} disabled={busy} />
        : <JoinFields invite={invite} setInvite={setInvite} busy={busy} first={first} error={error} onClose={onClose} />}
      {creating && error && <p className="guilds-error" role="alert">{error}</p>}
    </form>
  </Modal>;
}
