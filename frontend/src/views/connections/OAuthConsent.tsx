import { useLayoutEffect, useRef, useState, type ComponentType, type ReactNode } from "react";
import { Avatar, Button, Heading, Modal, Tag, Text, type ButtonProps } from "@/components/common";
import { ApplicationFlag, applicationFlags } from "@/discord/applicationFlags";
import { isSocialLayer, scopePermissions } from "@/discord/oauthScopes";
import { t, tx, useLocale, type MessageKey } from "@/i18n";
import { ArrowSmallDownIcon, ChatSmileIcon, CircleCheckIcon, CircleXIcon, ClockIcon, EmbedIcon, FriendsIcon, GameControllerIcon, GlobeEarthIcon,
  HammerIcon, ImageWarningIcon, LinkIcon, LockIcon, RobotIcon, SettingsIcon, ShieldIcon, type IconProps } from "@/icons";
import { contentLink } from "@/markdown/links";
import { useLurkingStore } from "@/stores/lurking";
import { getCurrentUserId, useCurrentUser, useUserStore } from "@/stores/user";
import { applicationIconURL, assetURL, dateFromId, userAvatarURL, userTag } from "@/utils";
import { applicationWebURL } from "@/utils/externalURL";
import { openModal } from "@/views/menus/shared";
import "./oauthConsent.css";

export interface OAuthApplication {
  id: string;
  name: string;
  icon?: string | null;
  flags?: string | number | null;
  flags_new?: string | number | null;
  privacy_policy_url?: string | null;
  terms_of_service_url?: string | null;
  embedded_surfaces?: unknown[] | null;
}

export interface NativeOAuthConsentRequest {
  clientId: string;
  application: OAuthApplication;
  user: { id: string };
  scopes: readonly string[];
  disclosures: readonly number[];
  accountId: string;
  sessionId: string;
  signal: AbortSignal;
}

const nativeScopes = new Set(["voice", "dm_channels.read", "guilds", "guilds.members.read", "identify", "connections", "activities.read"]);
const disclosureDescriptions: Record<number, MessageKey> = { 1: "6wPmjo", 2: "/uOMKZ" };

const impossibleScopes: MessageKey[] = ["6xfSCq", "ymSk0r", "EnN7c5", "4wMpBs", "CncpnK", "X9pGvJ", "sGOSG4", "JfibUq"];

export function OAuthIdentities({ application }: { application: OAuthApplication }) {
  const user = useCurrentUser();
  const icon = application.icon ? applicationIconURL(application.id, application.icon) : assetURL("aa9bb230adf0286f.png");
  return <div className="oauthIdentities">
    <Avatar size={80} src={icon} aria-label={application.name} />
    {user && <>
      <span className="oauthIdentityDots" aria-hidden><span /><span /><span /></span>
      <Avatar size={80} src={userAvatarURL(user)} aria-label={user.username} />
    </>}
  </div>;
}

export function SignedInAs({ onLogout }: { onLogout: () => void }) {
  const user = useCurrentUser();
  if (!user) return null;
  return <Text variant="body-sm/normal" color="text-muted">
    {tx("qRvpYU", { userHook: () => <Text key="user" tag="span" variant="body-sm/normal"><bdi>{userTag(user)}</bdi></Text> })}
    <button type="button" className="oauthLogout wc-focus-ring" onClick={onLogout}>{t("yV/hjC")}</button>
  </Text>;
}

export function OAuthConsentHeader({ application, verifiedBot, scopes, children }:
  { application: OAuthApplication; verifiedBot?: boolean; scopes?: readonly string[]; children?: ReactNode }) {
  return <header className="oauthConsentHeader">
    <OAuthIdentities application={application} />
    {scopes && isSocialLayer(scopes) ? <>
      <Text variant="body-lg/normal">{t("uT1CPa")}</Text>
      <Heading variant="heading-xxl/semibold">{application.name}</Heading>
    </> : <>
      <Text variant="body-lg/semibold" color="text-strong">{application.name}{verifiedBot != null && <Tag type="BOT" verified={verifiedBot} />}</Text>
      <Text>{t(scopes?.length === 0 ? "X+Fdpo" : "jFbDnJ")}</Text>
    </>}
    {children}
  </header>;
}

export function OAuthFrame({ header, restricted = false, children }: { header?: ReactNode; restricted?: boolean; children: ReactNode }) {
  const content = <div className="oauthAuthorize">
    {header}
    <div className="oauthContentWrapper"><div className="oauthContent">{children}</div></div>
  </div>;
  if (!restricted) return content;
  return <div className="oauthObscured">
    <div className="oauthObscuredContent" inert>{content}</div>
    <div className="oauthObscuredWarning" role="status">
      <ImageWarningIcon size="lg" color="var(--text-default)" />
      <Text variant="heading-sm/semibold" color="text-strong">{t("xC8Saf")}</Text>
      <Text variant="body-sm/normal" color="text-muted">{t("0fc/DG")}</Text>
    </div>
  </div>;
}

function SocialLayerDetails({ application, scopes }: Pick<NativeOAuthConsentRequest, "application" | "scopes">) {
  if (!isSocialLayer(scopes)) return null;
  const publisher = (applicationFlags(application) & ApplicationFlag.Parent) !== 0n;
  const rows: [ComponentType<IconProps>, string][] = [[FriendsIcon, t(publisher ? "z9peav" : "WNKzo9", { maxFriends: 1000 })]];
  if (scopes.includes("sdk.social_layer")) rows.push([ChatSmileIcon, t(publisher ? "daY6xj" : "j7peBh")]);
  rows.push([GameControllerIcon, t(publisher ? "/bdaNN" : "feD3+i")], [SettingsIcon, t(publisher ? "mSqazC" : "YFFVM1")]);
  return <div className="oauthSection oauthSocialLayer">
    <Heading variant="heading-xs/medium" color="text-default">{tx(publisher ? "GxjwZM" : "DfBeUq", {
      applicationName: application.name, learnMoreURL: "https://support.discord.com/hc/articles/27893392334359",
      $link: (children, key, href) => <a key={key} {...contentLink(href)}>{children}</a>,
    })}</Heading>
    {rows.map(([Icon, text]) => <div key={text} className="oauthScope"><Icon size="sm" color="var(--text-muted)" aria-hidden /><Text>{text}</Text></div>)}
  </div>;
}

export function OAuthScopes({ application, scopes, trustedName, userInstall, external }:
  Pick<NativeOAuthConsentRequest, "application" | "scopes"> & { trustedName?: boolean; userInstall?: boolean; external?: boolean }) {
  const publisher = (applicationFlags(application) & ApplicationFlag.Parent) !== 0n;
  const [impossible] = useState(() => impossibleScopes[Math.floor(Math.random() * impossibleScopes.length)]);
  const permissions = scopes.flatMap((name) => name === "activities.invites.write" && !external ? [t("iI1gMg")] : scopePermissions(name, scopes));
  if (userInstall && scopes.includes("applications.commands")) permissions.push(t("Ls2XRq"));
  return <>
    <SocialLayerDetails application={application} scopes={scopes} />
    <div className="oauthSection oauthScopes">
      <Heading variant="heading-xs/medium" color="text-default">{t(trustedName || publisher ? "PZpY9c" : "1Hz+Sl", { application: application.name })}</Heading>
      {permissions.map((label, index) => <div key={index} className="oauthScope" role="group" aria-label={`${t("0lpCFG")}: ${label}`}>
        <CircleCheckIcon size="sm" color="var(--text-muted)" aria-hidden /><Text aria-hidden>{label}</Text>
      </div>)}
      <div className="oauthScope" role="group" aria-label={`${t("OX8EMU")}: ${t(impossible)}`}>
        <CircleXIcon size="sm" color="var(--text-muted)" aria-hidden /><Text aria-hidden color="text-muted">{t(impossible)}</Text>
      </div>
    </div>
  </>;
}

function redirectOrigin(application: OAuthApplication, redirect: string | undefined) {
  const url = redirect && !application.embedded_surfaces?.length ? URL.parse(redirect) : null;
  return url && (url.host ? `${url.protocol}//${url.host}` : url.href);
}

const readScopes = new Set([
  "dm_channels.messages.read", "messages.read", "personal.dm_channels.messages.read", "personal.dm_channels.messages.search",
  "personal.guilds.channels.messages.read", "personal.guilds.messages.search", "personal.mentions.read",
]);

function messageAccess(scopes: readonly string[]): MessageKey {
  if (scopes.includes("dm_channels.messages.write") || scopes.includes("sdk.social_layer")) return "o0GMBD";
  return scopes.some((scope) => readScopes.has(scope)) ? "Soy7jJ" : "TeL+Ct";
}

export function OAuthApplicationDetails({ application, disclosures, scopes, connectedAccount, guildCount, redirect, external }:
  Pick<NativeOAuthConsentRequest, "application" | "disclosures" | "scopes"> &
  { connectedAccount?: boolean; guildCount?: number; redirect?: string; external?: boolean }) {
  const origin = redirectOrigin(application, redirect);
  const terms = applicationWebURL(application.terms_of_service_url);
  const privacy = applicationWebURL(application.privacy_policy_url);
  const publisher = (applicationFlags(application) & ApplicationFlag.Parent) !== 0n;
  const privacyKey = publisher
    ? terms && privacy ? "yVfotv" : privacy ? "pYVSah" : terms ? "nBLOp5" : "8LemYv"
    : terms && privacy ? "rxlyKL" : privacy ? "TBvmM2" : terms ? "q0T/Q1" : "3Ywek3";
  return <div className="oauthDetails">
    {origin && <Text variant="body-xs/normal" color="text-muted"><LinkIcon size="sm" /><span>{tx("5k5OKD", { origin })}</span></Text>}
    <Text variant="body-xs/normal" color="text-muted"><LockIcon size="sm" /><span>{tx(privacyKey, {
      application: application.name, privacyPolicyURL: privacy ?? "", termsOfServiceURL: terms ?? "", discordPrivacyPolicyURL: "https://discord.com/privacy",
      $link: (children, key, href) => <a key={key} {...contentLink(href)}>{children}</a>,
    })}</span></Text>
    {connectedAccount && <Text variant="body-xs/normal" color="text-muted"><HammerIcon size="sm" />{t("8qui3M")}</Text>}
    <Text variant="body-xs/normal" color="text-muted"><ClockIcon size="sm" />{t("+1bjc8", { date: dateFromId(application.id) })}</Text>
    {guildCount != null && <Text variant="body-xs/normal" color="text-muted"><RobotIcon size="sm" />{t("UHGHSP", { guildCount })}</Text>}
    <Text variant="body-xs/normal" color="text-muted"><ShieldIcon size="sm" /><span>{scopes.includes("activities.invites.write") && !external
      ? "Wailscord asks you to review the recipient and message before sending each Activity invite."
      : tx(messageAccess(scopes))}</span></Text>
    {disclosures.map((id) => <Text key={id} variant="body-xs/normal" color="text-muted">
      {id === 1 ? <GlobeEarthIcon size="sm" /> : <EmbedIcon size="sm" />}{t(disclosureDescriptions[id])}
    </Text>)}
  </div>;
}

const endMargin = 36;

export function OAuthReviewButton({ children, disabled, submitting, fullWidth, onClick }:
  Pick<ButtonProps, "children" | "disabled" | "submitting" | "fullWidth"> & { onClick(): void }) {
  const button = useRef<HTMLButtonElement>(null);
  const [reached, setReached] = useState(false);
  useLayoutEffect(() => {
    const body = button.current?.closest(".modalScroller")?.querySelector<HTMLElement>(".modalBody");
    const content = body?.firstElementChild;
    if (!body || !content) return;
    body.scrollTop = 0;
    if (body.clientHeight && body.scrollHeight <= body.clientHeight + 1) {
      body.closest<HTMLElement>('[role="dialog"]')?.focus({ preventScroll: true });
      setReached(true);
      return;
    }
    body.tabIndex = 0;
    body.focus({ preventScroll: true });
    const check = () => {
      if (!body.clientHeight || body.scrollHeight - body.clientHeight - body.scrollTop > endMargin) return;
      setReached(true);
      stop();
    };
    const observer = new ResizeObserver(check);
    const stop = () => {
      observer.disconnect();
      body.removeEventListener("scroll", check);
    };
    observer.observe(body);
    observer.observe(content);
    body.addEventListener("scroll", check);
    return () => { stop(); body.removeAttribute("tabindex"); };
  }, []);
  return <Button ref={button} fullWidth={fullWidth} submitting={submitting} disabled={!reached || disabled || submitting}
    icon={reached ? undefined : ArrowSmallDownIcon} onClick={(event) => {
      if (reached && !document.hidden && !event.currentTarget.closest(".exiting")) onClick();
    }}>{reached ? children : t("N22i9F")}</Button>;
}

export function NativeOAuthConsentDetails({ application, scopes, disclosures, trustedName = false, connectedAccount, userInstall, external, header }:
  Pick<NativeOAuthConsentRequest, "application" | "scopes" | "disclosures"> &
  { trustedName?: boolean; connectedAccount?: ReactNode; userInstall?: boolean; external?: boolean; header?: ReactNode }) {
  useLocale();
  return <OAuthFrame header={<OAuthConsentHeader application={application} scopes={scopes}>{header}</OAuthConsentHeader>}>
    {connectedAccount}
    <OAuthScopes application={application} scopes={scopes} trustedName={trustedName} userInstall={userInstall} external={external} />
    <OAuthApplicationDetails application={application} disclosures={disclosures} scopes={scopes} connectedAccount={!!connectedAccount} external={external} />
  </OAuthFrame>;
}

export function confirmNativeOAuthConsent(request: NativeOAuthConsentRequest): Promise<boolean> {
  if (request.signal.aborted) return Promise.resolve(false);
  if (!/^\d+$/.test(request.clientId) || request.application?.id !== request.clientId || request.user?.id !== request.accountId ||
    typeof request.application.name !== "string" || !request.application.name || !Array.isArray(request.scopes) || !request.scopes.length ||
    request.scopes.some((scope) => !nativeScopes.has(scope)) || !Array.isArray(request.disclosures) ||
    request.disclosures.some((id) => !Object.hasOwn(disclosureDescriptions, id))) {
    return Promise.reject(new Error("Discord did not return this application's consent details."));
  }
  const generation = useLurkingStore.getState().generation, authentication = useUserStore.getState().authSession;
  const current = () => {
    const gateway = useLurkingStore.getState();
    return !request.signal.aborted && !!request.sessionId && getCurrentUserId() === request.accountId && gateway.connected && gateway.generation === generation &&
      gateway.sessionId === request.sessionId && useUserStore.getState().authSession === authentication;
  };
  if (!current()) return Promise.resolve(false);
  return new Promise<boolean>((resolve) => {
    let close: (() => void) | undefined, settled = false;
    const subscriptions: (() => void)[] = [];
    function settle(approved: boolean) {
      if (settled) return;
      const answer = approved && current();
      settled = true;
      request.signal.removeEventListener("abort", cancel);
      for (const unsubscribe of subscriptions) unsubscribe();
      close?.();
      resolve(answer);
    }
    function cancel() { settle(false); }
    const invalidate = () => { if (!current()) cancel(); };
    subscriptions.push(useUserStore.subscribe(invalidate), useLurkingStore.subscribe(invalidate));
    request.signal.addEventListener("abort", cancel, { once: true });
    close = openModal(() => <Modal aria-label={request.application.name} className="nativeOAuthConsentModal" onClose={cancel} onClosing={cancel}
      footer={<><Button variant="secondary" onClick={cancel}>{t("ETE/oC")}</Button><OAuthReviewButton onClick={() => settle(true)}>{t("y+/PE9")}</OAuthReviewButton></>}>
      <NativeOAuthConsentDetails application={request.application} scopes={request.scopes} disclosures={request.disclosures} />
    </Modal>);
    if (!current()) cancel();
  });
}
