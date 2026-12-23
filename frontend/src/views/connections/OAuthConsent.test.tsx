import { Children, type ReactElement, type ReactNode } from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { emit } from "@/stores/dispatcher";
import { useLurkingStore } from "@/stores/lurking";
import { useUserStore } from "@/stores/user";
import { confirmNativeOAuthConsent, NativeOAuthConsentDetails, OAuthApplicationDetails, OAuthIdentities, OAuthScopes, type NativeOAuthConsentRequest } from "./OAuthConsent";
import { renderToStaticMarkup } from "react-dom/server";

const modal = vi.hoisted(() => ({ render: undefined as (() => unknown) | undefined, close: vi.fn() }));
vi.mock("@/views/menus/shared", () => ({ openModal: (render: () => unknown) => { modal.render = render; return modal.close; } }));
vi.mock("@/components/common", () => ({ Avatar: "img", Button: "button", Heading: "h2", Modal: "dialog", Text: "p" }));
vi.mock("@/icons", () => ({ CircleCheckIcon: "svg", CircleXIcon: "svg", ShieldIcon: "svg", LockIcon: "svg", ClockIcon: "svg", RobotIcon: "svg", GlobeEarthIcon: "svg", EmbedIcon: "svg" }));

let abort: AbortController;
beforeEach(() => {
  emit("LOGOUT", null);
  useUserStore.setState({ currentUserId: "1234", authSession: null });
  useLurkingStore.setState({ generation: useLurkingStore.getState().generation + 1, sessionId: "native-consent-session", connected: true });
  abort = new AbortController();
  modal.render = undefined;
  modal.close.mockReset();
});
afterEach(() => { abort.abort(); });

function request(): NativeOAuthConsentRequest {
  return { clientId: "9999", application: { id: "9999", name: "Canonical game" }, user: { id: "1234" }, scopes: ["identify"], disclosures: [],
    accountId: "1234", sessionId: "native-consent-session", signal: abort.signal };
}

function dialog() {
  if (!modal.render) throw new Error("No consent dialog opened.");
  return modal.render() as ReactElement<{ onClose(): void; footer: ReactElement<{ children: ReactNode }> }>;
}

function approve() {
  const buttons = Children.toArray(dialog().props.footer.props.children) as ReactElement<{ onClick(): void }>[];
  buttons[1].props.onClick();
}

test("applications without icons retain a distinct identity next to the signed-in user", () => {
  emit("USER_UPDATE", { id: "1234", username: "artist", discriminator: "0", avatar: "userphoto" });
  const snapshot = useUserStore.getInitialState();
  const previous = { ...snapshot };
  Object.assign(snapshot, useUserStore.getState());
  try {
    const { application } = request();
    const fallback = renderToStaticMarkup(<OAuthIdentities application={application} />);
    expect(fallback).toContain("/discord.com/assets/aa9bb230adf0286f.png");
    expect(fallback).toContain('aria-label="Canonical game"');
    expect(fallback).toContain('aria-label="artist"');
    expect(fallback).toContain("/avatars/1234/userphoto.");
    const branded = renderToStaticMarkup(<OAuthIdentities application={{ ...application, icon: "appicon" }} />);
    expect(branded).toContain("/app-icons/9999/appicon.png?size=128");
    expect(branded).not.toContain("aa9bb230adf0286f.png");
  } finally { Object.assign(snapshot, previous); }
});

test("direct message access is disclosed for user-installed commands only", () => {
  const render = (scopes: string[], userInstall: boolean) => renderToStaticMarkup(
    <OAuthScopes application={request().application} scopes={scopes} userInstall={userInstall} />,
  );
  const commands = ["applications.commands"];
  expect(render(commands, true)).toContain("Send you direct messages");
  expect(render(["bot", ...commands], false)).not.toContain("Send you direct messages");
  expect(render(["identify"], true)).not.toContain("Send you direct messages");
});

test("an embedded command grant discloses messaging only when the host installs it for the user", () => {
  const render = (userInstall: boolean) => renderToStaticMarkup(<NativeOAuthConsentDetails application={request().application}
    scopes={["identify", "applications.commands"]} disclosures={[1, 2]} userInstall={userInstall} />);
  const account = render(true);
  expect(account).toContain("Send you direct messages");
  expect(account).toContain("Developer may show ads");
  expect(render(false)).not.toContain("Send you direct messages");
});

test("the activity review distinguishes relationship access from public identity and messaging", () => {
  const render = (scopes: string[]) => renderToStaticMarkup(<OAuthScopes application={request().application} scopes={scopes} />);
  expect(render(["identify"])).not.toContain("pending friend requests");
  const review = render(["identify", "relationships.read"]);
  expect(review).toContain("See your friends, pending friend requests, and blocked users");
  expect(review).not.toContain("Send you direct messages");
  expect(review).not.toContain("Send an activity invite");
  const invites = render(["identify", "activities.invites.write"]);
  expect(invites).toContain("Send an activity invite link to a friend");
  expect(invites).not.toContain("pending friend requests");
  expect(invites).not.toContain("Send you direct messages");
});

test("final OAuth disclosures include the bot count, safe policy links and both developer notices", () => {
  const application = { ...request().application, privacy_policy_url: "https://example.org/privacy", terms_of_service_url: "https://example.org@other.org" };
  const details = renderToStaticMarkup(<OAuthApplicationDetails application={application} disclosures={[1, 2]} scopes={["identify"]} guildCount={4321} />);
  expect(details).toContain("read your messages or send messages as you");
  const invitations = renderToStaticMarkup(<OAuthApplicationDetails application={application} disclosures={[]} scopes={["identify", "activities.invites.write"]} />);
  expect(invitations).not.toContain("send messages as you");
  expect(invitations).toContain("review the recipient and message");
  expect(details).toContain("Used in 4,321 servers");
  expect(details).toContain("Developer may see your IP address");
  expect(details).toContain("Developer may show ads");
  expect(details).toMatch(/href="https:\/\/example.org\/privacy"[^>]+data-content-link/);
  expect(details).not.toContain("other.org");
});

test.each([
  [undefined, undefined], ["https://example.org/privacy", "javascript:void(0)"],
  ["https://wrong.example@example.org/policy", "https://example.org/terms"], ["https://example.org/privacy", "https://example.org/terms"],
])("publisher consent names all games and links only safe policies (%s, %s)", (privacy_policy_url, terms_of_service_url) => {
  const application = { ...request().application, flags: 0, flags_new: String((1n << 63n) | (1n << 33n) | 1n), privacy_policy_url, terms_of_service_url };
  const details = renderToStaticMarkup(<NativeOAuthConsentDetails application={application} disclosures={[]} scopes={["identify"]} />);
  expect(details).toContain("apply to all games");
  expect(details).toContain("This will allow Canonical game to:");
  expect(details).not.toContain("apply to this application");
  expect(details).not.toMatch(/wrong\.example|javascript:/);
  expect(details.includes('href="https://example.org/privacy"')).toBe(privacy_policy_url === "https://example.org/privacy");
  expect(details.includes('href="https://example.org/terms"')).toBe(terms_of_service_url === "https://example.org/terms");
  expect(details).toContain('href="https://discord.com/privacy"');
});

test("a modern zero mask clears the legacy all-games disclosure", () => {
  const review = (flags_new: string | null) => renderToStaticMarkup(<OAuthApplicationDetails
    application={{ ...request().application, flags: 2 ** 33, flags_new }} disclosures={[]} scopes={["identify"]} />);
  expect(review(null)).toContain("apply to all games");
  expect(review("0")).toContain("apply to this application");
});

test("shared native consent waits for explicit approval and never receives or creates OAuth credentials", async () => {
  let settled = false;
  const consent = confirmNativeOAuthConsent(request()).then((value) => { settled = true; return value; });
  await Promise.resolve();
  expect(settled).toBe(false);
  approve();
  expect(await consent).toBe(true);
  expect(modal.close).toHaveBeenCalledOnce();
});

test("canceling a native consent prompt declines it", async () => {
  const consent = confirmNativeOAuthConsent(request());
  dialog().props.onClose();
  expect(await consent).toBe(false);
});

test("aborting the native request declines consent even if an old approve handler fires", async () => {
  const consent = confirmNativeOAuthConsent(request());
  const stale = dialog();
  abort.abort();
  const buttons = Children.toArray(stale.props.footer.props.children) as ReactElement<{ onClick(): void }>[];
  buttons[1].props.onClick();
  expect(await consent).toBe(false);
  expect(modal.close).toHaveBeenCalledOnce();
});

test("renewing the same authentication hash retires an open native approval", async () => {
  useUserStore.setState({ authSession: { hash: "same" } });
  const consent = confirmNativeOAuthConsent(request());
  emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: "same" });
  approve();
  expect(await consent).toBe(false);
  expect(modal.close).toHaveBeenCalledOnce();
});

test("changing account or gateway session declines an already displayed native prompt", async () => {
  const consent = confirmNativeOAuthConsent(request());
  useUserStore.setState({ currentUserId: "different-account" });
  expect(await consent).toBe(false);
  useUserStore.setState({ currentUserId: "1234" });
  const next = confirmNativeOAuthConsent(request());
  useLurkingStore.setState({ sessionId: "different-session" });
  expect(await next).toBe(false);
});

test.each([
  { clientId: "7777" },
  { user: { id: "another-user" } },
  { scopes: ["unknown.private.scope"] },
  { disclosures: [3] },
])("a prompt without matching canonical authority and supported disclosures cannot be approved: %j", async (patch) => {
  await expect(confirmNativeOAuthConsent({ ...request(), ...patch })).rejects.toThrow("consent details");
  expect(modal.render).toBeUndefined();
});

test("a request from a previous gateway session never presents a consent dialog", async () => {
  expect(await confirmNativeOAuthConsent({ ...request(), sessionId: "previous-session" })).toBe(false);
  expect(modal.render).toBeUndefined();
});
