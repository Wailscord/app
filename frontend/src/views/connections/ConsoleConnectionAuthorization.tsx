import { useLayoutEffect, type ComponentType } from "react";
import { Anchor, Button, Heading, Modal, Spinner, Text } from "@/components/common";
import { t, tx, useLocale, type FormatValues, type MessageKey } from "@/i18n";
import { GameControllerIcon, GroupIcon, ScreenStreamIcon, TvIcon, VoiceNormalIcon, WindowLaunchIcon, type IconProps } from "@/icons";
import { proxied } from "@/platform/native";
import { QRCode } from "@/screens/Login/QRCode";
import {
  acknowledgeConsoleAuthorizationOpened, closeConsoleConnectionAuthorization, consoleApplications,
  continueConsoleConnectionAuthorization, useConsoleConnectionAuthorization, type ConsoleAuthorizationFlow, type ConsoleAuthorizationStep, type ConsoleProvider,
} from "@/stores/consoleConnectionAuthorization";
import { assetURL } from "@/utils";
import { OAuthApplicationDetails, OAuthConsentHeader, OAuthScopes } from "./OAuthConsent";
import { Slides } from "./Slides";
import "./consoleConnectionAuthorization.css";

interface StepCopy { title: MessageKey; body: MessageKey }
const wizard: Record<ConsoleProvider, Record<"landing" | "pre-connect" | "waiting" | "error" | "success", StepCopy> & { reconnect: MessageKey }> = {
  xbox: { landing: { title: "m8aahn", body: "CIc3IN" }, reconnect: "z3rAhq", "pre-connect": { title: "e/z3na", body: "7tXu0i" }, waiting: { title: "EuwcxO", body: "1GjS/W" },
    error: { title: "INwPCV", body: "GyXRRz" }, success: { title: "7QsHmh", body: "byYNPX" } },
  playstation: { landing: { title: "xAWHOy", body: "kqZQNe" }, reconnect: "ZJ/vBh", "pre-connect": { title: "6n+UPR", body: "JaaqIf" }, waiting: { title: "TTIocg", body: "MNmoKH" },
    error: { title: "eY3qHd", body: "qE9nqE" }, success: { title: "e6SOl0", body: "QjAZAQ" } },
  crunchyroll: { landing: { title: "Da+3NJ", body: "MaPpPL" }, reconnect: "Da+3NJ", "pre-connect": { title: "siPkNp", body: "oS4NEH" }, waiting: { title: "tZ6ze7", body: "VgWnwP" },
    error: { title: "8YK70c", body: "moyYLf" }, success: { title: "Fnvxvk", body: "YwXceg" } },
};
const crunchyrollArt: Record<Exclude<ConsoleAuthorizationStep, "error" | "discord-consent">, [string, number, number]> = {
  landing: ["bb42d0ee2b7d1545.png", 234, 152], "pre-connect": ["8bd88f3ff4b731d0.png", 152, 123],
  waiting: ["bc91209df760be4e.png", 168, 124], success: ["f57d187b12fee97a.png", 224, 104],
};
const helpArticles = { xbox: "360003953831", playstation: "4419534960919", crunchyroll: "9929188048023" };

const art = {
  xbox: {
    landing: "87626cb25be78ee682ab4ee85e63b0680a5d90f8a5e6f8d469ffb6889d7959e3",
    "pre-connect": "abb7826c12c091e08c0ad121b2a6ab48fce6ffd2123f1219b8ef58399908f3ff",
    waiting: "2cf087a7f12e3d1d09c0c9416169f2b67f08a27a8642aef5635519900f3e904b",
  },
  playstation: {
    landing: "09152e47812b0b36abe406a49de1cc71ebae44cd025b7f7ce471ecf1bd152285",
    "pre-connect": "e204d2bb762737c619e51cd81d31c6e7fd615fa2ddd459c52ce5fb52a86d44e8",
    waiting: "0784339e68320272c6863d3ceb5170eba05ce95a3b5e362086da529fc3f8bfff",
  },
};

const order: ConsoleAuthorizationStep[] = ["landing", "pre-connect", "waiting", "discord-consent", "error", "success"];
const xboxApp = "https://www.xbox.com/en-US/apps/xbox-app-for-mobile";

function LearnMore({ href }: { href: string }) {
  return <Text variant="body-sm/medium"><Anchor href={href}>{t("hvVgAZ")}</Anchor></Text>;
}

function XboxApp({ help }: { help: string }) {
  return <div className="consoleXboxApp">
    <div>
      <Text tag="h2" variant="body-lg/semibold" className="consoleXboxTitle">
        <span className="consoleXboxLogo"><img src={assetURL("c4f09fda61827e19.svg")} alt="" /></span>{t("12Kx2v")}
      </Text>
      <Text tag="p">{t("M5yEcb")}</Text>
      <LearnMore href={help} />
    </div>
    <QRCode url={xboxApp} size={90} overlay={false} />
  </div>;
}

const benefits: Record<ConsoleProvider, [ComponentType<IconProps>, MessageKey, MessageKey?][]> = {
  xbox: [[VoiceNormalIcon, "ihQXsb"], [ScreenStreamIcon, "Xt1n4P"], [GroupIcon, "xqVY3p"], [GameControllerIcon, "iQsKVW"]],
  playstation: [[VoiceNormalIcon, "+eJP7o", "+0VIUh"], [GameControllerIcon, "ZH4QFa"]],
  crunchyroll: [[TvIcon, "2TXHQd"]],
};

function Benefits({ provider }: { provider: ConsoleProvider }) {
  return <div className="consoleBenefits">{benefits[provider].map(([Icon, label, detail]) => <div key={label} className="consoleBenefit">
    <Icon size="md" color="currentColor" />
    <div><Text variant="body-sm/medium">{t(label)}</Text>{detail && <Text variant="body-xs/normal" color="text-subtle">{t(detail)}</Text>}</div>
  </div>)}</div>;
}

function stepImage({ provider, step }: ConsoleAuthorizationFlow): { src?: string; width: number; height: number } | undefined {
  if (step === "error") return { src: assetURL("a37490430fba083d.png"), width: 254, height: 127 };
  if (step === "discord-consent") return;
  if (provider === "crunchyroll") {
    const [asset, width, height] = crunchyrollArt[step];
    return { src: assetURL(asset), width, height };
  }
  const content = (hash: string) => proxied(`https://cdn.discordapp.com/assets/content/${hash}.png`);
  if (step === "success") return { src: content("78f63623b9a823fb08b553c956ad16d032c46e4375c55f374e1e6bc791b8a1a7"), width: 124, height: 160 };
  return { src: content(art[provider][step]), width: step === "landing" ? 230 : 231, height: step === "waiting" ? 172 : 160 };
}

const stepButtons: Record<ConsoleAuthorizationStep, MessageKey> = {
  landing: "3PatSz", "pre-connect": "6623tt", waiting: "8Laby+", "discord-consent": "ZN4hkc", error: "4X7vPo", success: "i4jeWR",
};

function Consent({ flow: { provider, consent } }: { flow: ConsoleAuthorizationFlow }) {
  if (!consent) return <div className="consoleStepBody consoleStepConsent scroller-base scroller-thin"><Spinner /></div>;
  const { application, disclosures } = consent, { scopes } = consoleApplications[provider];
  return <div className="consoleStepBody consoleStepConsent scroller-base scroller-thin">
    <OAuthConsentHeader application={application} scopes={scopes} />
    <OAuthScopes application={application} scopes={scopes} trustedName />
    <OAuthApplicationDetails application={application} disclosures={disclosures} scopes={scopes} />
  </div>;
}

interface StepProps { flow: ConsoleAuthorizationFlow; title: string; help: string; values: FormatValues }

function StepBody({ flow, title, help, values }: StepProps) {
  const { provider, step } = flow, image = stepImage(flow);
  if (step === "discord-consent") return <>
    <div className="consoleStepHeader"><Text variant="body-xs/semibold" className="consoleStepNumber">{t("fHz6eR", { number: 2, total: 2 })}</Text></div>
    <Consent flow={flow} />
  </>;
  const body = provider === "playstation" && step === "error" && flow.errorCode === 20024 ? "3dIn2A" : wizard[provider][step].body;
  return <>
    <div className="consoleStepHeader">
      {(step === "pre-connect" || step === "waiting") && <Text variant="body-xs/semibold" className="consoleStepNumber">{t("fHz6eR", { number: 1, total: 2 })}</Text>}
      {image && <img {...image} alt="" />}
      <Heading variant="heading-xl/semibold">{title}</Heading>
    </div>
    <div className="consoleStepBody scroller-base scroller-thin">
      <Text tag="p" role={step === "error" ? "alert" : step === "waiting" || step === "success" ? "status" : undefined}>{tx(body, values)}</Text>
      {step === "landing" && <Benefits provider={provider} />}
      {provider === "crunchyroll" && step === "landing" && <Text tag="p" variant="body-sm/normal">{tx("/l3n+1", { helpCenterLink: help })}</Text>}
      {provider === "crunchyroll" && step === "pre-connect" && <Text tag="p" variant="body-sm/normal">{t("XhlYYn", { redirectUrl: "https://crunchyroll.com" })}</Text>}
      {step === "success" && (provider === "xbox" ? <XboxApp help={help} /> : provider === "crunchyroll" && <LearnMore href={help} />)}
    </div>
  </>;
}

function Wizard({ flow }: { flow: ConsoleAuthorizationFlow }) {
  useLocale();
  useLayoutEffect(() => { acknowledgeConsoleAuthorizationOpened(flow.id); }, [flow.id]);
  const { provider, step } = flow, consent = step === "discord-consent";
  const title = t(consent ? "jFbDnJ" : step === "landing" && flow.reconnecting ? wizard[provider].reconnect : wizard[provider][step].title);
  const help = `https://support.discord.com/hc/articles/${helpArticles[provider]}`;
  const values = { popoutWindowIcon: "", popoutWindowIconHook: () => <WindowLaunchIcon size="xs" color="currentColor" />, helpdeskArticleUrl: help };
  const close = () => closeConsoleConnectionAuthorization(flow.id);
  return <Modal aria-label={title} size="small" className="consoleConnection" onClose={close} onClosing={close}>
    <Slides step={order.indexOf(step)}>
      <div className="consoleStep">
        <StepBody flow={flow} title={title} help={help} values={values} />
        <div className="consoleStepFooter">
          <Button fullWidth variant={step === "waiting" ? "secondary" : "brand"} submitting={consent && flow.busy && !!flow.consent} disabled={consent && !flow.consent}
            onClick={() => void continueConsoleConnectionAuthorization(flow.id)}>{tx(stepButtons[step], values)}</Button>
        </div>
      </div>
    </Slides>
  </Modal>;
}

export function ConsoleConnectionAuthorizationHost() {
  const flow = useConsoleConnectionAuthorization((state) => state.flow);
  return flow && <Wizard key={flow.id} flow={flow} />;
}
