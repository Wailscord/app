import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Anchor, Button, Modal, Spinner, Text } from "@/components/common";
import { showToast } from "@/extensions/registry";
import { t, tx, useLocale } from "@/i18n";
import { CheckmarkLargeIcon, CopyIcon } from "@/icons";
import { Markdown, parseEmbedDescription } from "@/markdown";
import { gameServerAddress, type GameServerShare } from "@/markdown/gameServers";
import { useUserSetting } from "@/stores";
import { api } from "@/stores/actions/messages";
import { DiscoveryContent, dismissDiscoveryContent, gameServerConsent } from "@/stores/discovery";

interface ConnectionProps {
  server: GameServerShare;
  current(): boolean;
  cover?: string;
  addressOnly?: boolean;
  owner?: {
    players: string; status: ReactNode;
    header(share: () => void): ReactNode;
    footer(join: ReactNode): ReactNode;
    share(): void;
  };
}

type Action = "copy" | "instructions" | "share";
const providerUrl = "https://shockbyte.com/legal/acceptable-use-policy";
const helpCenterUrl = "https://support.discord.com/hc/articles/35370817986839";

function BeforeJoining({ busy, failed, accept, cancel }: { busy: boolean; failed: boolean; accept(): void; cancel(): void }) {
  return <Modal title={t("ny8Szd")} className="serverConnectionTerms" onClose={cancel} dismissable={!busy} footer={<>
    <Button variant="secondary" disabled={busy} onClick={cancel}>{t("/g10LC")}</Button>
    <Button submitting={busy} onClick={accept}>{t("K1xIXf")}</Button>
  </>}>
    <Text variant="body-md/normal" color="text-subtle">{tx("D3STVx", { provider: "Shockbyte", providerUrl, helpCenterUrl,
      $link: (children, key, href) => <Anchor key={key} href={href}>{children}</Anchor> })}</Text>
    {failed && <div role="alert">{t("+gWbn7")}</div>}
  </Modal>;
}

interface ServerProduct {
  tenant_metadata?: { guild_monetization?: { game_server?: { instructions?: { pc?: unknown } } } };
}

export async function serverInstructions(sku: string, locale: string, signal: AbortSignal) {
  const product = await api<ServerProduct>("GET", `/storefront/products/sku/${sku}`, undefined, { locale: [locale] }, undefined, signal);
  const pc = product?.tenant_metadata?.guild_monetization?.game_server?.instructions?.pc;
  if (!Array.isArray(pc) || !pc.length || pc.length > 64 || !pc.every((step): step is string =>
    typeof step === "string" && !!step.trim() && step.length <= 4000)) throw new Error("Missing desktop connection instructions");
  return pc.map((step) => parseEmbedDescription(step));
}

function Instructions({ server, cover, current, onClose, copy, copied }: ConnectionProps & {
  onClose(): void; copy(): void; copied: boolean;
}) {
  const locale = useLocale();
  const [attempt, retry] = useState(0);
  const [steps, setSteps] = useState<Awaited<ReturnType<typeof serverInstructions>> | null>();
  const address = gameServerAddress(server);
  useEffect(() => {
    if (!server.sku_id || !current() || !gameServerConsent()) return;
    const controller = new AbortController();
    const active = () => !controller.signal.aborted && current() && gameServerConsent();
    setSteps(undefined);
    void serverInstructions(server.sku_id, locale, controller.signal).then(
      (data) => { if (active()) setSteps(data); }, () => { if (active()) setSteps(null); });
    return () => controller.abort();
  }, [attempt, current, locale, server.sku_id]);
  return <Modal className="serverInstructions" paddingSize="lg" aria-label={server.name} onClose={onClose}>
    <div className="serverInstructionHero">
      {cover && <img alt="" src={cover} />}
      <Text variant="heading-lg/semibold" color="text-strong">{server.name}</Text>
      <Text variant="body-md/normal" color="text-subtle">{t("4HqfaU")}</Text>
    </div>
    {steps === undefined ? <Spinner /> : steps === null ? <div role="alert">{t("+gWbn7")} <Button variant="link"
      onClick={() => retry((count) => count + 1)}>{t("w3ND8L")}</Button></div> : <ol className="serverInstructionsList">
      {steps.map((nodes, index) => <li key={index}><span>{t("oSU1fF", { step: index + 1 })}</span>
        <Text className="markup" variant="body-sm/normal" color="text-subtle"><Markdown nodes={nodes} /></Text></li>)}
    </ol>}
    {steps && address && server.port && <div className="serverInstructionsCopy"><code className={copied ? "copied" : undefined}>{address}</code>
      <Button icon={CopyIcon} onClick={copy}>{t(copied ? "t5VZ88" : "OpuAlK")}</Button></div>}
  </Modal>;
}

export function GameServerConnect(props: ConnectionProps) {
  const { current, server, owner } = props;
  const address = gameServerAddress(server);
  const consent = useUserSetting(gameServerConsent);
  const [action, setAction] = useState<Action>();
  const [joining, setJoining] = useState(false);
  const [state, setState] = useState<"busy" | "failed">();
  const [copied, setCopied] = useState(false);
  const active = useRef(false);
  const timer = useRef<number>(undefined);
  useLayoutEffect(() => {
    active.current = true;
    setJoining(false); setAction(undefined); setState(undefined); setCopied(false);
    return () => { active.current = false; window.clearTimeout(timer.current); };
  }, [current]);
  const valid = () => active.current && current();
  const cancel = () => { setAction(undefined); setState(undefined); };
  async function copy() {
    if (!address || !valid() || !gameServerConsent()) return;
    try {
      await navigator.clipboard.writeText(address);
      if (!valid()) return;
      window.clearTimeout(timer.current);
      setCopied(true);
      timer.current = window.setTimeout(() => setCopied(false), 2000);
      showToast(t("+5kSoW"), { kind: "success" });
    } catch { if (valid()) showToast(t("+gWbn7"), { kind: "error" }); }
  }
  function perform(next: Action) {
    if (!valid()) return;
    if (!gameServerConsent()) { setAction(next); return; }
    if (next === "copy") void copy();
    else if (next === "share") owner?.share();
    else setJoining(true);
  }
  async function accept() {
    if (!action || state === "busy" || !valid()) return;
    setState("busy");
    try {
      await dismissDiscoveryContent(DiscoveryContent.GAME_SERVER_HOSTING_PORTKEY_TOS);
    } catch { if (valid()) setState("failed"); return; }
    if (!valid()) return;
    if (!gameServerConsent()) { setState("failed"); return; }
    cancel();
    perform(action);
  }
  const terms = action && <BeforeJoining busy={state === "busy"} failed={state === "failed"} accept={accept} cancel={cancel} />;
  const connection = !address ? null : !consent ? <button type="button" className="gameServerReveal wc-focus-ring"
    onClick={() => perform("copy")}>{t("f+F7H3")}</button> : <div className="gameServerAddress">
    <Text variant="body-sm/medium" lineClamp={1}>{address}</Text>
    <button type="button" className="wc-focus-ring" onClick={copy} aria-label={t(copied ? "t5VZ88" : "OpuAlK")}>
      {copied ? <CheckmarkLargeIcon size="sm" /> : <CopyIcon size="sm" />}</button>
  </div>;
  if (props.addressOnly) return <>{connection}{terms}</>;
  const location = <div><Text variant="body-xs/semibold" color="text-muted">{t("mJlz3T")}</Text>
    <Text variant="body-sm/medium">{server.region_name || "\u2014"}</Text></div>;
  const join = server.sku_id && <Button fullWidth onClick={() => perform("instructions")}>{t("fQCcM/")}</Button>;
  return <>
    {owner?.header(() => perform("share"))}
    <div className="gameServerInfo">
      {owner ? <div><Text variant="body-xs/semibold" color="text-muted">{t("bDdi7n")}</Text>
        <Text variant="body-sm/medium">{owner.players}</Text></div> : location}
      <div><Text variant="body-xs/semibold" color="text-muted">{t("7phwMG")}</Text>
        {connection ?? <Text variant="body-sm/medium">&mdash;</Text>}
      </div>
      {owner && <><div><Text variant="body-xs/semibold" color="text-muted">{t("n+ZX7y")}</Text>{owner.status}</div>{location}</>}
    </div>
    {owner ? owner.footer(join) : join}
    {terms}
    {joining && consent && <Instructions {...props} copy={copy} copied={copied} onClose={() => setJoining(false)} />}
  </>;
}
