import { useLayoutEffect, useMemo } from "react";
import { Anchor, Button, Heading, Modal, Spinner, Text } from "@/components/common";
import { t, tx, useLocale, type MessageKey } from "@/i18n";
import { GameControllerIcon, GroupIcon, ScreenStreamIcon, TvIcon, VoiceNormalIcon, WindowLaunchIcon, XboxNeutralIcon } from "@/icons";
import { proxied } from "@/platform/native";
import { encodeQR, qrPath } from "@/screens/Login/qr";
import {
  acknowledgeConsoleAuthorizationOpened, closeConsoleConnectionAuthorization, consoleApplications,
  continueConsoleConnectionAuthorization, useConsoleConnectionAuthorization, type ConsoleAuthorizationFlow, type ConsoleAuthorizationStep, type ConsoleProvider,
} from "@/stores/consoleConnectionAuthorization";
import { NativeOAuthConsentDetails, OAuthReviewButton } from "./OAuthConsent";

interface StepCopy { title: MessageKey; body: MessageKey }
const wizard: Record<ConsoleProvider, Record<"landing" | "pre-connect" | "waiting" | "error" | "success", StepCopy> & { reconnect: MessageKey }> = {
  xbox: { landing: { title: "m8aahn", body: "CIc3IN" }, reconnect: "z3rAhq", "pre-connect": { title: "e/z3na", body: "7tXu0i" }, waiting: { title: "EuwcxO", body: "1GjS/W" },
    error: { title: "INwPCV", body: "GyXRRz" }, success: { title: "7QsHmh", body: "byYNPX" } },
  playstation: { landing: { title: "xAWHOy", body: "kqZQNe" }, reconnect: "ZJ/vBh", "pre-connect": { title: "6n+UPR", body: "JaaqIf" }, waiting: { title: "TTIocg", body: "MNmoKH" },
    error: { title: "eY3qHd", body: "qE9nqE" }, success: { title: "e6SOl0", body: "QjAZAQ" } },
  crunchyroll: { landing: { title: "Da+3NJ", body: "MaPpPL" }, reconnect: "Da+3NJ", "pre-connect": { title: "siPkNp", body: "oS4NEH" }, waiting: { title: "tZ6ze7", body: "VgWnwP" },
    error: { title: "8YK70c", body: "moyYLf" }, success: { title: "Fnvxvk", body: "YwXceg" } },
};
const crunchyrollArt: Partial<Record<ConsoleAuthorizationStep, string>> = {
  landing: "bb42d0ee2b7d1545", "pre-connect": "8bd88f3ff4b731d0", waiting: "bc91209df760be4e", success: "f57d187b12fee97a",
};
const helpArticles = { xbox: "360003953831", playstation: "4419534960919", crunchyroll: "9929188048023" };

const art = {
  xbox: {
    landing: "87626cb25be78ee682ab4ee85e63b0680a5d90f8a5e6f8d469ffb6889d7959e3",
    preconnect: "abb7826c12c091e08c0ad121b2a6ab48fce6ffd2123f1219b8ef58399908f3ff",
    waiting: "2cf087a7f12e3d1d09c0c9416169f2b67f08a27a8642aef5635519900f3e904b",
  },
  playstation: {
    landing: "09152e47812b0b36abe406a49de1cc71ebae44cd025b7f7ce471ecf1bd152285",
    preconnect: "e204d2bb762737c619e51cd81d31c6e7fd615fa2ddd459c52ce5fb52a86d44e8",
    waiting: "0784339e68320272c6863d3ceb5170eba05ce95a3b5e362086da529fc3f8bfff",
  },
};

const xboxApp = "https://www.xbox.com/en-US/apps/xbox-app-for-mobile";

function XboxApp() {
  const matrix = useMemo(() => encodeQR(xboxApp), []);
  return <div className="consoleConnectionXboxApp">
    <div><Heading variant="heading-md/semibold"><XboxNeutralIcon size="md" />{t("12Kx2v")}</Heading>
      <Text>{t("M5yEcb")}</Text><Anchor href="https://support.discord.com/hc/articles/360003953831">{t("hvVgAZ")}</Anchor></div>
    <Anchor href={xboxApp} aria-label={t("12Kx2v")}><svg width="90" height="90" viewBox={`-4 -4 ${matrix.length + 8} ${matrix.length + 8}`} shapeRendering="crispEdges">
      <path fill="white" d={`M-4 -4h${matrix.length + 8}v${matrix.length + 8}H-4z`} /><path fill="black" d={qrPath(matrix)} />
    </svg></Anchor>
  </div>;
}

function Consent({ flow }: { flow: ConsoleAuthorizationFlow }) {
  const { consent } = flow;
  if (!consent) return <Spinner aria-label={t("ZTNur7")} />;
  return <NativeOAuthConsentDetails application={consent.application} scopes={consoleApplications[flow.provider].scopes} disclosures={consent.disclosures} trustedName />;
}

function Benefits({ provider }: { provider: ConsoleProvider }) {
  if (provider === "crunchyroll") return <div className="consoleConnectionBenefits"><div><TvIcon size="md" /><Text variant="body-sm/medium">{t("2TXHQd")}</Text></div></div>;
  const xbox = provider === "xbox";
  return <div className="consoleConnectionBenefits">
    <div><VoiceNormalIcon size="md" /><div><Text variant="body-sm/medium">{t(xbox ? "ihQXsb" : "+eJP7o")}</Text>{!xbox && <Text variant="body-xs/normal" color="text-subtle">{t("+0VIUh")}</Text>}</div></div>
    {xbox && <><div><ScreenStreamIcon size="md" /><Text variant="body-sm/medium">{t("Xt1n4P")}</Text></div><div><GroupIcon size="md" /><Text variant="body-sm/medium">{t("xqVY3p")}</Text></div></>}
    <div><GameControllerIcon size="md" /><Text variant="body-sm/medium">{t(xbox ? "iQsKVW" : "ZH4QFa")}</Text></div>
  </div>;
}

function stepImage({ provider, step }: ConsoleAuthorizationFlow): { src: string; width: number; height: number } | undefined {
  if (step === "error") return { src: "https://discord.com/assets/a37490430fba083d.png", width: 254, height: 127 };
  if (step === "discord-consent") return;
  if (provider === "crunchyroll") {
    const image = crunchyrollArt[step];
    return image ? { src: `https://discord.com/assets/${image}.png`, width: step === "landing" ? 234 : step === "success" ? 224 : 168, height: step === "landing" ? 152 : step === "success" ? 104 : 124 } : undefined;
  }
  if (step === "success") return { src: "https://cdn.discordapp.com/assets/content/78f63623b9a823fb08b553c956ad16d032c46e4375c55f374e1e6bc791b8a1a7.png", width: 124, height: 160 };
  return { src: `https://cdn.discordapp.com/assets/content/${art[provider][step === "pre-connect" ? "preconnect" : step]}.png`, width: 231, height: step === "waiting" ? 172 : 160 };
}
const stepButtons: Record<ConsoleAuthorizationStep, MessageKey> = {
  landing: "3PatSz", "pre-connect": "6623tt", waiting: "8Laby+", "discord-consent": "ZN4hkc", error: "4X7vPo", success: "i4jeWR",
};

function Wizard({ flow }: { flow: ConsoleAuthorizationFlow }) {
  useLocale();
  useLayoutEffect(() => { acknowledgeConsoleAuthorizationOpened(flow.id); }, [flow.id]);
  const { provider } = flow, waiting = flow.step === "waiting", consent = flow.step === "discord-consent", crunchyroll = provider === "crunchyroll";
  const step = consent ? 2 : flow.step === "pre-connect" || waiting ? 1 : undefined, copy = flow.step === "discord-consent" ? undefined : wizard[provider][flow.step];
  const title = !copy ? "jFbDnJ" : flow.step === "landing" && flow.reconnecting ? wizard[provider].reconnect : copy.title;
  const body = provider === "playstation" && flow.step === "error" && flow.errorCode === 20024 ? "3dIn2A" : copy?.body, image = stepImage(flow), button = stepButtons[flow.step];
  const helpdeskArticleUrl = `https://support.discord.com/hc/articles/${helpArticles[provider]}`;
  const values = { popoutWindowIcon: "", popoutWindowIconHook: () => <WindowLaunchIcon size="xs" />, helpdeskArticleUrl };
  const advance = () => void continueConsoleConnectionAuthorization(flow.id);
  return <Modal aria-label={t(title)} size="small" className="consoleConnectionAuthorization" onClose={() => closeConsoleConnectionAuthorization(flow.id)}
    onClosing={() => closeConsoleConnectionAuthorization(flow.id)} footer={consent && flow.consent
      ? <OAuthReviewButton fullWidth submitting={flow.busy} onClick={advance}>{tx(button, values)}</OAuthReviewButton>
      : <Button fullWidth variant={waiting ? "secondary" : "brand"} submitting={flow.busy} disabled={flow.busy || consent} onClick={advance}>{tx(button, values)}</Button>}>
    {step && <Text variant="body-xs/semibold" className="consoleConnectionStep">{t("fHz6eR", { number: step, total: 2 })}</Text>}
    {image && <img className="consoleConnectionArt" src={proxied(image.src)} width={image.width} height={image.height} alt="" />}
    {consent ? <Consent flow={flow} /> : <>
      <Heading variant="heading-xl/semibold" className="consoleConnectionTitle">{t(title)}</Heading>
      {body && <Text role={flow.step === "error" ? "alert" : waiting || flow.step === "success" ? "status" : undefined}>{tx(body, values)}</Text>}
    </>}
    {flow.step === "landing" && <Benefits provider={provider} />}
    {crunchyroll && flow.step === "landing" && <Text variant="body-sm/normal">{tx("/l3n+1", { helpCenterLink: helpdeskArticleUrl })}</Text>}
    {crunchyroll && flow.step === "pre-connect" && <Text variant="body-sm/normal">{t("XhlYYn", { redirectUrl: "https://crunchyroll.com" })}</Text>}
    {flow.step === "success" && (provider === "xbox" ? <XboxApp /> : crunchyroll && <Anchor href={helpdeskArticleUrl}>{t("hvVgAZ")}</Anchor>)}
  </Modal>;
}

export function ConsoleConnectionAuthorizationHost() {
  const flow = useConsoleConnectionAuthorization((state) => state.flow);
  return flow && <Wizard key={flow.id} flow={flow} />;
}
