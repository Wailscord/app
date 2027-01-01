import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Button, Heading, Modal, Spinner, Text, TextButton } from "@/components/common";
import { IllustratedModal } from "@/components/common/IllustratedModal";
import { t, tx } from "@/i18n";
import { CircleCheckIcon, CircleErrorIcon, ClockIcon, ExperimentalGameControllerLinkIcon, GameControllerIcon, GroupIcon } from "@/icons";
import { proxied } from "@/platform/native";
import { navigateToGuild } from "@/router";
import {
  acceptOrganizationInvite, JOINED, joinFailureCopy, MULTIPLE_CHARACTERS, ServerJoin, serverJoinStatus, useOrganizationInvites,
  type Character, type JoinProblem, type JoinResult, type OrganizationInvite,
} from "@/stores/actions/organizationInvites";
import { onceAuthorized } from "@/stores/applicationAuthorization";
import { useAccess } from "@/stores/channelAccess";
import { useGameApplicationCommands } from "@/stores/gameApplications";
import { isJoinedGuild } from "@/stores/guild";
import { useCurrentUser } from "@/stores/user";
import { guildIconURL, userAvatarURL } from "@/utils/cdn";
import { discordMediaURL } from "@/utils/externalURL";
import { guildAcronym } from "@/views/guilds/ordering";
import { StepIndicator } from "@/views/guilds/settings/SetupSteps";
import { openModal } from "@/views/menus/shared";
import { OrganizationBenefits } from "./OrganizationBenefits";
import "@/views/guilds/settings/serverLinkedGame.css";
import "@/views/settings/activityPrivacy.css";
import "./organizationInvite.css";

interface DialogProps { code: string; close(): void }

const fallbacks = {
  guild: "0a671db7333efd668b15bbc2d4391833c3678a9d3243e8248c3408e58ef793fb",
  character: "3a5694a4ae500bdb24f202353ff9a648926bf762df037e73177596e5b527c6c9",
};
const successArt = "https://cdn.discordapp.com/assets/content/f7a6b755e6c2a5228c797a994ec09f9689fd695cafb96eae119c82f72edfe50d.svg";

export function InviteArtwork({ url, size, kind, dimmed }: { url?: string | null; size: number; kind: keyof typeof fallbacks; dimmed?: boolean }) {
  const [failed, setFailed] = useState<string>();
  const source = discordMediaURL(url);
  const src = source && source !== failed ? source : `https://cdn.discordapp.com/assets/content/${fallbacks[kind]}.svg`;
  return <img className="organizationArtwork" data-dimmed={dimmed || undefined} src={proxied(src)} width={size} height={size} alt="" onError={() => setFailed(source)} />;
}

const useInvite = (code: string) => useOrganizationInvites((state) => state.invites.get(code));

export function JoinProblemNotice({ code, problem, close }: DialogProps & { problem: JoinProblem }) {
  const invite = useInvite(code);
  const inServer = useAccess(() => !!invite && isJoinedGuild(invite.guild.id));
  if (!invite) return null;
  const values = { displayNoun: invite.application_config.display_noun, guildName: invite.guild.name };
  return <Modal size="small" title={t("DinVUQ", values)} subtitle={t(problem === "characters" ? "lXyJMS" : "IIR/NZ", values)} onClose={close}
    footer={inServer ? <Button onClick={() => { close(); navigateToGuild(invite.guild.id); }}>{t("H1wMHV")}</Button>
      : <Button variant="secondary" onClick={close}>{t("cpT0Cq")}</Button>} />;
}

export function LinkGameAccount({ code, close, onLinked }: DialogProps & { onLinked(): void }) {
  const invite = useInvite(code);
  return invite ? <LinkDialog invite={invite} close={close} onLinked={onLinked} /> : null;
}

function LinkDialog({ invite, close, onLinked }: { invite: OrganizationInvite; close(): void; onLinked(): void }) {
  const { application } = invite;
  const { hasAlreadyLinked, authorizationResolved, canStartAuthorization, startAuthorization } = useGameApplicationCommands(application.id);
  const user = useCurrentUser();
  const [failed, setFailed] = useState(false);
  const leave = useRef({ close, onLinked });
  useLayoutEffect(() => { leave.current = { close, onLinked }; });
  useEffect(() => {
    if (!hasAlreadyLinked) return;
    leave.current.close();
    leave.current.onLinked();
  }, [hasAlreadyLinked]);
  if (failed || authorizationResolved && !canStartAuthorization && !hasAlreadyLinked) return <JoinProblemNotice code={invite.code} problem="error" close={close} />;
  const loading = !authorizationResolved || hasAlreadyLinked;
  async function link() {
    const stop = onceAuthorized(application.id, () => leave.current.onLinked());
    try {
      await startAuthorization();
      close();
    } catch (error) {
      stop();
      if (!(error instanceof DOMException && error.name === "AbortError")) setFailed(true);
    }
  }
  const icon = discordMediaURL(application.icon_url);
  const values = { displayNoun: invite.application_config.display_noun, gameName: application.name };
  const graphic = <div className="linkedGameArt">
    {icon ? <img src={proxied(icon)} width={96} height={96} alt="" /> : <GameControllerIcon size="custom" width={96} height={96} />}
    <span className="linkedGameDots"><i /><i /><i /></span>
    {user && <img src={userAvatarURL(user, false, 96)} width={96} height={96} alt="" />}
  </div>;
  return <IllustratedModal className="organizationModal" graphic={graphic} title={t("a1DdcF", values)} subtitle={t("xd+PSv", values)} onClose={close}
    footer={<Button icon={ExperimentalGameControllerLinkIcon} submitting={loading} onClick={() => void link()}>{t("qD9GKX")}</Button>} />;
}

function ServerSummary({ guild }: Pick<OrganizationInvite, "guild">) {
  const icon = guildIconURL({ id: guild.id, icon: guild.icon ?? null }, 80);
  return <div className="organizationServer">
    <span className="settingsServerIcon" style={{ width: 64, height: 64, fontSize: 16 }} aria-hidden>
      {icon ? <img src={icon} width={64} height={64} alt="" /> : guildAcronym(guild.name)}
    </span>
    <div>
      <Text variant="body-md/semibold" color="text-strong" lineClamp={1}>{guild.name}</Text>
      <div className="organizationCounts">
        {guild.approximate_presence_count != null && <span><i data-online />
          <Text variant="body-md/medium" color="text-muted">{t("LC+S+m", { membersOnline: guild.approximate_presence_count })}</Text></span>}
        {guild.approximate_member_count != null && <span><i />
          <Text variant="body-md/medium" color="text-muted">{t("zRl6XR", { count: guild.approximate_member_count })}</Text></span>}
      </div>
    </div>
  </div>;
}

function CharacterChoice({ characters, selected, select, displayNoun }: {
  characters?: Character[]; selected?: Character; select(character: Character): void; displayNoun: string;
}) {
  if (!characters) return <Spinner />;
  const rows = characters.toSorted((a, b) => Number(b.eligible) - Number(a.eligible));
  return <div className="organizationBenefits">
    <Text id="organizationCharacterTitle" variant="body-md/medium" color="text-subtle" className="organizationHeader">{t("Xm+emB", { displayNoun })}</Text>
    <div className="organizationCharacters" role="radiogroup" aria-labelledby="organizationCharacterTitle">
      {rows.map((character) => <label key={character.id} className="organizationCharacter">
        <input type="radio" name="organizationCharacter" disabled={!character.eligible} checked={selected?.id === character.id} onChange={() => select(character)} />
        <InviteArtwork url={character.icon_url} size={48} kind="character" dimmed={!character.eligible} />
        <span>
          <Text tag="span" variant="body-md/semibold" color={character.eligible ? "text-strong" : "text-muted"}>{character.name}</Text>
          {!character.eligible && <span><CircleErrorIcon size="xs" color="var(--icon-muted)" />
            <Text tag="span" variant="body-sm/medium" color="text-muted">{t("VNY3C1", { displayNoun })}</Text></span>}
        </span>
      </label>)}
    </div>
    {rows.some((character) => !character.eligible) && <Text variant="body-sm/normal" color="text-muted">{t("ybJIQJ", { displayNoun })}</Text>}
  </div>;
}

function JoinSummary({ invite }: { invite: OrganizationInvite }) {
  const { game_organization: org, application } = invite;
  const displayNoun = invite.application_config.display_noun;
  return <div className="organizationHeader">
    <InviteArtwork url={org.icon_url} size={64} kind="guild" />
    <Heading variant="heading-xl/semibold" color="text-subtle">{tx("gptW7Y", { displayNoun, orgName: org.name, gameName: application.name,
      orgNameHook: (children, key) => <Text key={key} tag="span" variant="heading-xl/semibold" color="text-strong">{children}</Text> })}</Heading>
    {org.member_count != null && org.max_members != null && <span className="organizationMembers"><GroupIcon size="xs" color="var(--icon-muted)" />
      <Text variant="body-md/medium" color="text-subtle">{t("VuENGl", { count: org.member_count, max: org.max_members })}</Text></span>}
  </div>;
}

function JoinDetails({ invite, heading }: { invite: OrganizationInvite; heading: boolean }) {
  const displayNoun = invite.application_config.display_noun;
  return <div className="organizationJoin">
    <div className="organizationSection">
      <Text variant="body-md/normal" color="text-subtle" className="organizationHeader">{t("WmxMAI", { displayNoun })}</Text>
      <ServerSummary guild={invite.guild} />
    </div>
    <OrganizationBenefits displayNoun={displayNoun} heading={heading} />
  </div>;
}

export function JoinOrganization({ code, close }: DialogProps) {
  const invite = useInvite(code);
  const characters = useOrganizationInvites((state) => state.characters.get(code));
  const [selected, setSelected] = useState<Character>();
  const [accepting, setAccepting] = useState(false);
  const [state, setState] = useState<"idle" | "busy" | "error">("idle");
  if (!invite) return null;
  const displayNoun = invite.application_config.display_noun;
  const choosing = invite.application_config.character_mode === MULTIPLE_CHARACTERS;
  const review = !choosing || accepting;
  const busy = state === "busy";
  async function next() {
    if (!review) { setAccepting(true); return; }
    setState("busy");
    try {
      const result = await acceptOrganizationInvite(code, selected);
      close();
      openModal((done) => <JoinOutcome code={code} result={result} character={selected} close={done} />);
    } catch { setState("error"); }
  }
  const title = t("jKi+kc", { displayNoun });
  return <Modal aria-label={title} title={choosing ? <><StepIndicator number={review ? 2 : 1} total={2} />{title}</> : title} dismissable={!busy} onClose={close}
    notice={state === "error" ? { type: "critical", message: t("rTU7/z") } : undefined}
    footerInput={choosing && review ? <TextButton variant="secondary" disabled={busy} onClick={() => { setAccepting(false); setState("idle"); }}>{t("13/7kX")}</TextButton> : undefined}
    footer={<Button submitting={busy} disabled={choosing && !selected?.eligible} onClick={() => void next()}>{t(review ? "BaZ6nt" : "3PatSz")}</Button>}>
    <div className="organizationJoin">
      {(!choosing || !review) && <JoinSummary invite={invite} />}
      {!choosing && <hr className="organizationSeparator" />}
      {review ? <JoinDetails invite={invite} heading={choosing} />
        : <CharacterChoice characters={characters} selected={selected} select={setSelected} displayNoun={displayNoun} />}
    </div>
  </Modal>;
}

function serverRow(status: number | null | undefined, guildName: string, displayNoun: string) {
  switch (status) {
    case ServerJoin.NEW_MEMBER: case ServerJoin.ALREADY_MEMBER:
      return { Icon: CircleCheckIcon, tone: "positive", title: t("Y2DU/l", { guildName }), detail: t("316Vsz", { displayNoun }) };
    case ServerJoin.PENDING: return { Icon: ClockIcon, tone: "warning", title: t("YoJwLe", { guildName }), detail: t("MgcCQT") };
    case ServerJoin.APPLICATION: return { Icon: ClockIcon, tone: "warning", title: t("YoJwLe", { guildName }), detail: t("mZ/VKS") };
    default: return { Icon: CircleErrorIcon, tone: "critical", title: t("4XMetY", { guildName }), detail: t("FQoZBu", { guildName }) };
  }
}

function JoinedDialog({ invite, status, character, action, close }: {
  invite: OrganizationInvite; status: number | null | undefined; character?: Character; action: { label: string; run(): void; loading: boolean }; close(): void;
}) {
  const displayNoun = invite.application_config.display_noun;
  const rows = [
    { Icon: CircleCheckIcon, tone: "positive", title: t("qJafqt", { displayNoun, orgName: invite.game_organization.name }),
      detail: character && t("mvLVyz", { characterName: character.name }) },
    serverRow(status, invite.guild.name, displayNoun),
  ];
  return <IllustratedModal className="organizationModal" graphic={proxied(successArt)} title={t("i3axsB")} subtitle={null} onClose={close}
    footer={<Button submitting={action.loading} onClick={action.run}>{action.label}</Button>}>
    <ul className="organizationOutcome">
      {rows.map(({ Icon, tone, title, detail }) => <li key={title}><Icon size="custom" width={20} height={20} color={`var(--icon-feedback-${tone})`} />
        <div><Text variant="heading-sm/semibold" color="text-strong">{title}</Text>
          {detail && <Text variant="body-md/normal" color="text-subtle">{detail}</Text>}</div></li>)}
    </ul>
  </IllustratedModal>;
}

function JoinOutcome({ code, result, character, close }: DialogProps & { result: JoinResult; character?: Character }) {
  const invite = useInvite(code);
  const inServer = useAccess(() => !!invite && isJoinedGuild(invite.guild.id));
  const [waited, setWaited] = useState(false);
  const joined = result.game_organization_join_status === JOINED;
  const status = serverJoinStatus(result, inServer);
  const added = joined && (status === ServerJoin.NEW_MEMBER || status === ServerJoin.ALREADY_MEMBER || status === ServerJoin.PENDING);
  const waiting = added && !inServer && !waited;
  useEffect(() => {
    if (!waiting) return;
    const timer = setTimeout(() => setWaited(true), 5_000);
    return () => clearTimeout(timer);
  }, [waiting]);
  if (!invite) return null;
  const visit = () => { if (inServer) { close(); navigateToGuild(invite.guild.id); } };
  const failure = joinFailureCopy(result.game_organization_join_failure_reason, inServer);
  const toServer = joined ? added && (inServer || waiting) : !!failure.serverLink;
  const action = { label: t(toServer ? "H1wMHV" : joined ? "i4jeWR" : "cpT0Cq"), run: toServer ? visit : close, loading: waiting };
  if (joined) return <JoinedDialog invite={invite} status={status} character={character} action={action} close={close} />;
  const values = { displayNoun: invite.application_config.display_noun, guildName: invite.guild.name, gameName: invite.application.name };
  return <Modal size="small" title={t(failure.title, values)} subtitle={t(failure.subtitle, values)} onClose={close}
    footer={<Button onClick={action.run}>{action.label}</Button>} />;
}
