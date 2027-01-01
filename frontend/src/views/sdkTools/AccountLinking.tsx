import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Anchor, Button, Heading, Text, TextButton } from "@/components/common";
import { t } from "@/i18n";
import { CheckmarkSmallIcon, CircleCheckIcon, CircleQuestionIcon, CircleXIcon, WarningIcon, XSmallIcon } from "@/icons";
import { ToolPage } from "./ToolPage";
import "./accountLinking.css";
import { GameApplicationCommands, useGameApplicationCommands } from "@/stores/gameApplications";

const debugLog = "https://discord.com/developers/docs/discord-social-sdk/how-to/debug-log";
type Status = "good" | "warning" | "bad" | "unknown";

function StatusIcon({ status, step = false }: { status: Status; step?: boolean }) {
  const size = step ? "sm" : "md";
  if (status === "unknown") return <CircleQuestionIcon size={size} color="var(--icon-muted)" aria-label={t("62f4nE")} />;
  if (status === "warning") return <WarningIcon size={size} color="var(--icon-feedback-warning)" aria-label={t("Wt4R/w")} />;
  if (status === "good") {
    const Icon = step ? CheckmarkSmallIcon : CircleCheckIcon;
    return <Icon size={size} color="var(--icon-feedback-positive)" aria-label={t("/t3aRl")} />;
  }
  const Icon = step ? XSmallIcon : CircleXIcon;
  return <Icon size={size} color="var(--icon-feedback-critical)" aria-label={t("A8YTO5")} />;
}

function Flow({ name, status, chosen, disabled, children }: {
  name: string; status: Status; chosen: boolean; disabled: boolean; children: ReactNode;
}) {
  return <section className="sdkLink-flow">
    <div className="sdkLink-header">
      <div className="sdkLink-icon"><StatusIcon status={status} /></div>
      <Heading variant="heading-sm/semibold" level={4} className="sdkLink-name">{name}</Heading>
      {chosen && <Text variant="body-xs/semibold" color="badge-secondary-text" className="sdkLink-chosen">
        <CheckmarkSmallIcon size="xxs" /><span>{t("hQvsoB")}</span>
      </Text>}
    </div>
    {children}
    {disabled && <Text variant="body-sm/medium" color="text-subtle" className="sdkLink-disabled">{t("mgsmfY")}</Text>}
  </section>;
}

function Step({ status, label, description, learnMore }: {
  status: Status; label: string; description?: string; learnMore?: boolean;
}) {
  return <div className="sdkLink-row">
    <div className="sdkLink-icon"><StatusIcon status={status} step /></div>
    <div className="sdkLink-text">
      <Text variant="body-md/medium" color="text-strong">{label}</Text>
      {description && <Text variant="body-sm/medium" color="text-subtle" selectable>
        {description}{learnMore && <> <Anchor href={debugLog}>{t("hvVgAZ")}</Anchor></>}
      </Text>}
    </div>
  </div>;
}

function LinkFooter({ game, onBack }: { game: GameApplicationCommands; onBack(): void }) {
  const request = useRef<AbortController | null>(null);
  const [status, setStatus] = useState<"idle" | "busy" | "error">("idle");
  useLayoutEffect(() => () => request.current?.abort(), []);
  const linked = game.hasAlreadyLinked, busy = status === "busy";
  const disabled = !game.fetched || (!linked && !game.canStartAuthorization);
  async function run(retry: boolean) {
    if (request.current || (!retry && disabled)) return;
    const controller = request.current = new AbortController();
    setStatus("busy");
    try {
      if (retry) await game.refresh();
      else if (linked) await game.unlinkAuthorization(controller.signal);
      else await game.startAuthorization({ signal: controller.signal });
      if (!controller.signal.aborted) setStatus("idle");
    } catch (error) {
      if (!controller.signal.aborted) setStatus(error instanceof DOMException && error.name === "AbortError" ? "idle" : "error");
    } finally { request.current = null; }
  }
  const Icon = !game.fetched ? CircleQuestionIcon : linked ? CircleCheckIcon : CircleXIcon;
  return <>
    <div className="sdkLink-status" role="status">
      <Icon size="sm" color={!game.fetched ? "var(--icon-muted)" : linked ? "var(--icon-feedback-positive)" : "var(--icon-feedback-critical)"} />
      <Text variant="body-md/medium">{!game.fetched ? t(game.authorizationResolved ? "62f4nE" : "lfzt24") : t(linked ? "pss/wa" : "Oyal/m")}</Text>
      {!game.fetched && game.authorizationResolved && <TextButton textVariant="body-sm/medium" disabled={busy} onClick={() => run(true)}>{t("w3ND8L")}</TextButton>}
    </div>
    {game.fetched && !linked && !game.chosenFlow && <Text variant="body-sm/medium" color="text-subtle">{t("eg0mNa")}</Text>}
    {status === "error" && <Text role="alert" variant="body-sm/medium" color="text-feedback-critical">{t("+XstB0")}</Text>}
    <Button fullWidth disabled={busy || disabled} submitting={busy} onClick={() => run(false)}>{t(linked ? "tkIymA" : "w0pN4R")}</Button>
    <Button variant="secondary" fullWidth onClick={() => { request.current?.abort(); onBack(); }}>{t("13/7kX")}</Button>
  </>;
}

export function AccountLinking({ applicationId, onBack }: { applicationId: string; onBack(): void }) {
  const game = useGameApplicationCommands(applicationId);
  const { isConnected, canAuthorizeRPC, connectionEntrypointUrl: url, chosenFlow } = game;
  const known = canAuthorizeRPC !== undefined;
  const rpc = !known ? "unknown" : canAuthorizeRPC ? "good" : isConnected ? "warning" : "bad";
  const web = !known ? "unknown" : url ? "good" : "bad";
  return <ToolPage title={t("vR0zs6")} description={t("no+FQS")}
    footer={<LinkFooter key={applicationId} game={game} onBack={onBack} />}>
    <Flow name={t("AGLx00")} status={rpc} chosen={chosenFlow === "rpc"} disabled={game.rpcDisabled}>
      <Step status={!known ? "unknown" : isConnected ? "good" : "bad"} label={t("kxF9br")}
        description={known && !isConnected ? t("PFxxJa") : undefined} learnMore />
      <Step status={rpc} label={t("S94dzs")} description={rpc === "warning" ? t("aTULMB") : undefined} learnMore />
    </Flow>
    <Flow name={t("K3ObrU")} status={web} chosen={chosenFlow === "web"} disabled={game.webDisabled}>
      <Step status={web} label={t("8a7IrV")} description={url ? t("9iLeL2", { url }) : undefined} />
    </Flow>
  </ToolPage>;
}
