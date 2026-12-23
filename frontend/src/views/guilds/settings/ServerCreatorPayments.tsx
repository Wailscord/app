import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Button, FormSection, Modal, Select, Spinner, Text } from "@/components/common";
import { t, tx } from "@/i18n";
import { contentLink, openContentLink } from "@/markdown/links";
import type { CreatorPanelProps } from "@/stores/actions/serverCreator";
import {
  canRemoveMonetization, changePaymentTeam, creatorTeamsUrl, eligiblePaymentTeams, paymentOverview, paymentTeams,
  type PaymentChange, type PaymentOverview, type PaymentTeam,
} from "@/stores/actions/serverCreatorPayments";
import { useGuild } from "@/stores/guild";
import ServerCreatorPaymentsMetrics from "./ServerCreatorPaymentsMetrics";
import "./serverCreatorPayments.css";

function Retry({ retry }: { retry: () => void }) {
  return <div className="guildSettingsRow">
    <Text role="alert" color="text-feedback-critical">{t("CqoLd0")}</Text>
    <Button size="small" onClick={retry}>{t("w3ND8L")}</Button>
  </div>;
}

function useOverview(props: CreatorPanelProps) {
  const { application, session, readOnly } = props;
  const [overview, setOverview] = useState<PaymentOverview | null>();
  const [canRemove, setCanRemove] = useState<boolean | null>(false);

  useEffect(() => {
    let mounted = true;
    void paymentOverview(props).then((value) => {
      if (mounted) setOverview(value);
    }, () => { if (mounted) setOverview(null); });
    return () => { mounted = false; };
  }, [session, application]);

  useEffect(() => {
    if (!overview) return;
    let mounted = true;
    setCanRemove(false);
    void canRemoveMonetization(props, overview.periods).then((allowed) => {
      if (mounted) setCanRemove(allowed);
    }, () => { if (mounted) setCanRemove(null); });
    return () => { mounted = false; };
  }, [session, overview, props.groups, props.products, readOnly]);
  return { overview, canRemove };
}

function usePaymentEditor(props: CreatorPanelProps, canRemove: boolean | null) {
  const { application, session, readOnly, onState, reload } = props;
  const team = application?.team;
  const [dialog, setDialog] = useState<"transfer" | "remove" | "enabled">();
  const [teams, setTeams] = useState<PaymentTeam[] | null>();
  const [selected, setSelected] = useState(team?.id);
  const [attempt, retry] = useState(0);
  const [working, setWorking] = useState(false);
  const [failed, setFailed] = useState(false);
  const pending = useRef(false);
  const disabled = props.busy || working || readOnly;
  const chooseTeam = !application || dialog === "transfer";
  const dirty = !readOnly && chooseTeam && selected != null && selected !== team?.id;
  const current = useRef<((change: PaymentChange) => boolean) | null>(null);

  useLayoutEffect(() => { onState({ dirty, busy: working }); }, [onState, dirty, working]);
  useLayoutEffect(() => () => onState({ dirty: false, busy: false }), [onState]);
  useLayoutEffect(() => {
    current.current = (change) => !readOnly && (change.action === "remove" ? dialog === "remove" && !!canRemove
      : dirty && change.teamId === selected && !!teams?.some((entry) => entry.id === selected));
    return () => { current.current = null; };
  });

  useEffect(() => {
    if (!chooseTeam || readOnly) return;
    let mounted = true;
    let request = 0;
    function refresh() {
      if (pending.current) return;
      const token = ++request;
      setTeams(undefined);
      void paymentTeams(session).then((all) => {
        if (!mounted || token !== request) return;
        const options = application ? all.filter((entry) => entry.payout_account_status === 4) : eligiblePaymentTeams(all, session.account);
        setTeams(options);
        setSelected((value) => options.some((entry) => entry.id === value) ? value : team?.id);
      }, () => {
        if (!mounted || token !== request) return;
        setTeams(null);
        setSelected(team?.id);
      });
    }
    refresh();
    if (!application) window.addEventListener("focus", refresh);
    return () => { mounted = false; window.removeEventListener("focus", refresh); };
  }, [session, application, chooseTeam, readOnly, attempt]);

  function close() {
    if (pending.current) return;
    setDialog(undefined);
    setSelected(team?.id);
    setFailed(false);
    if (application) setTeams(undefined);
  }
  async function submit(change: PaymentChange) {
    if (disabled || pending.current || !current.current?.(change)) return;
    pending.current = true;
    setWorking(true);
    setFailed(false);
    try {
      await changePaymentTeam(props, change, () => !!current.current?.(change));
      if (!current.current) return;
      if (change.action === "enable") {
        setSelected(undefined);
        setDialog("enabled");
      } else reload();
    } catch {
      setFailed(true);
    } finally {
      pending.current = false;
      setWorking(false);
    }
  }

  return { disabled, dirty, failed, setFailed, dialog, setDialog, close, selected, setSelected, submit, working, teams, retry, attempt };
}

function PaymentEditor(props: CreatorPanelProps) {
  const { application, guild, readOnly, reload } = props;
  const team = application?.team;
  const { overview, canRemove } = useOverview(props);
  const { disabled, dirty, failed, setFailed, dialog, setDialog, close, selected, setSelected, submit, working, teams, retry, attempt } = usePaymentEditor(props, canRemove);
  if (overview === null) return <Retry retry={reload} />;
  if (!overview) return <Spinner />;
  const error = failed && <Text variant="body-sm/normal" role="alert" color="text-feedback-critical">{t("CqoLd0")}</Text>;
  const teamLabel = application ? team ? t("xZ6ZL6") : t("bfmKdK") : t("QXf93A");
  const picker = <Select value={selected} placeholder={t("QXf93A")} aria-label={teamLabel}
    options={teams?.map((entry) => ({ value: entry.id, label: entry.name })) ?? []}
    disabled={disabled || !teams?.length} onChange={(value) => { setSelected(value); setFailed(false); }}
    onClear={application ? undefined : () => { setSelected(undefined); setFailed(false); }} />;
  const teamsError = <Retry retry={() => retry(attempt + 1)} />;
  return <div className="creatorPayments" data-section={props.section}>
    {application ? <>
      <ServerCreatorPaymentsMetrics panel={props} {...overview} />
      <FormSection title={t("O8cDAJ")} disabled={readOnly}>
        <Text variant="body-sm/normal" color={readOnly ? "text-muted" : "text-default"}>
          {team ? tx("erxwWA", { teamName: team.name }) : t("FGzLkK")}
        </Text>
        <Button variant={team ? "secondary" : "brand"} disabled={disabled} onClick={() => setDialog("transfer")}>
          {team ? t("/Fjq5P") : t("6ih+b4")}
        </Button>
      </FormSection>
    </> : <FormSection title={t("sYLCY/")} disabled={readOnly}>
      <Text variant="body-sm/normal">{tx("5mfqpW", { onCreateTeamHook: (children, key) =>
        disabled ? children : <a key={key} {...contentLink(creatorTeamsUrl)}>{children}</a> })}</Text>
      {readOnly || teams?.length === 0 ? <Button disabled={disabled} fullWidth onClick={() => openContentLink(creatorTeamsUrl)}>{t("5k6FfR")}</Button>
        : teams === null ? teamsError : !teams ? <Spinner /> : <div className="creatorPaymentPicker">
          {picker}
          <Button disabled={disabled || !dirty} submitting={working && !dialog}
            onClick={() => selected && void submit({ action: "enable", teamId: selected })}>{t("9HU3ZV")}</Button>
        </div>}
      {!dialog && error}
    </FormSection>}
    <FormSection title={t("0n7R2X")}>
      <Text variant="body-sm/normal">{tx("fvOn6J", { guildName: guild.name })}</Text>
      {canRemove === null && <Retry retry={reload} />}
      <Button variant="danger" disabled={disabled || !canRemove || dirty} onClick={() => setDialog("remove")}>{t("FrOFSo")}</Button>
    </FormSection>
    {dialog === "transfer" && <Modal title={team ? t("4TveVv") : t("feBUAV")} subtitle={team ? t("c7HS0n") : t("atZ50I")}
      className="creatorPaymentModal" dismissable={!working} onClose={close} footer={<>
        <Button variant="secondary" disabled={working} onClick={close}>{t("ETE/oC")}</Button>
        <Button variant="danger" disabled={disabled || !dirty || !teams?.length} submitting={working}
          onClick={() => selected && void submit({ action: "transfer", teamId: selected })}>{t("R3BPH+")}</Button>
      </>}>
      {team && <div className="creatorPaymentWarning">
        <Text variant="body-sm/semibold">{t("Caz8nL")}</Text><Text variant="body-sm/normal">{t("u4ddHZ")}</Text>
      </div>}
      {error}
      {teams === null ? teamsError : !teams ? <Spinner /> : <>
        <Text variant="body-sm/medium">{teamLabel}</Text>{picker}
        {!teams.length && <Button variant="secondary" disabled={disabled} onClick={() => openContentLink(creatorTeamsUrl)}>{t("5k6FfR")}</Button>}
      </>}
    </Modal>}
    {dialog === "remove" && <Modal title={t("rRpcE1")} dismissable={!working} onClose={close}
      subtitle={tx("Oa5P6w", { guildName: guild.name, url: creatorTeamsUrl, $link: (children, key) =>
        <a key={key} {...contentLink(creatorTeamsUrl)}>{children}</a> })} footer={<>
        <Button variant="secondary" disabled={working} onClick={close}>{t("ETE/oC")}</Button>
        <Button variant="danger" disabled={disabled || !canRemove} submitting={working} onClick={() => void submit({ action: "remove" })}>{t("R3BPH+")}</Button>
      </>}>{error}</Modal>}
    {dialog === "enabled" && <Modal size="small" title={t("AP/2qe")} onClose={reload} footer={<Button onClick={reload}>{t("TyCVIq")}</Button>}>
      <Text>{t("kHMgaK")}</Text>
    </Modal>}
  </div>;
}

export default function ServerCreatorPayments(props: CreatorPanelProps) {
  const { application, guild, session, section } = props;
  const live = useGuild(guild.id);
  if (session.account !== guild.owner_id || session.account !== live?.owner_id) {
    return <Text className="creatorPaymentWarning" role="alert">{t("t56qWO")}</Text>;
  }
  return <PaymentEditor key={`${guild.id}:${session.account}:${section}:${application?.id}:${application?.team?.id}`} {...props} />;
}
