import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test, vi } from "vitest";
import type { AccountStanding, Violation } from "@/discord/accountStanding";
import { idFromTimestamp } from "@/utils/snowflake";
import { StandingViolation } from "./StandingViolation";

vi.mock("@/platform/native", () => ({ DiscordService: { request: vi.fn() }, isMock: false, proxied: (url: string) => url }));
vi.mock("@/views/familyCenter/AgeVerification", () => ({ AgeVerification: "verification" }));
vi.mock("@/stores/actions/ageGroup", () => ({ refreshAgeVerificationAccount: vi.fn() }));
vi.mock("@/stores", () => ({ useCurrentUser: () => undefined }));
vi.mock("@/components/common", () => ({
  Anchor: ({ href, children }: { href: string; children: ReactNode }) => <a href={href}>{children}</a>,
  Modal: ({ title, children }: { title: ReactNode; children: ReactNode }) => <div><h2>{title}</h2>{children}</div>,
  Text: ({ children }: { children: ReactNode }) => <div>{children}</div>, Heading: "h3",
}));

function detail(patch: Partial<Violation>, account?: Partial<AccountStanding>, submitted = false) {
  const violation: Violation = {
    id: idFromTimestamp(Date.now()), description: "spam", max_expiration_time: "2031-02-18T12:00:00Z",
    actions: [{ action_type: 4, descriptions: ["We sent you a warning."] }], ...patch,
  };
  const standing: AccountStanding = {
    state: 200, violations: [violation], is_appeal_eligible: true, is_dsa_eligible: false,
    appeal_eligibility: [2], manual_review_decided_underage: false, ...account,
  };
  return renderToStaticMarkup(<StandingViolation standing={standing} violation={violation} submitted={submitted}
    onSubmitted={vi.fn()} refresh={vi.fn()} onClose={vi.fn()} />);
}

test("removed media never appears in preload hints or markup before disclosure", () => {
  const html = detail({ flagged_content: [{ id: "12345", content: "||private text||", attachments: [
    { id: "21", filename: "private.png", url: "https://cdn.discordapp.com/attachments/1/21/private.png?secret" },
    { id: "22", filename: "private.mp4", url: "https://cdn.discordapp.com/attachments/1/22/private.mp4" },
  ] }] });
  expect(html).toContain("YOUR RECENT ACTIVITY");
  expect(html.match(/>Spoiler</g)).toHaveLength(3);
  expect(html).not.toMatch(/private|cdn\.discordapp|<img|<video|secret/);
});

test("removed text remains inert and cannot create links, remote emoji or images", () => {
  const html = detail({ flagged_content: [{ id: "12345", content: "[support](https://example.test/) <:face:1234> <img src='x'>", attachments: [] }] });
  expect(html).toContain("[support](https://example.test/)");
  expect(html).not.toMatch(/href="https:\/\/example|<img/);
});

test("owner and member notices distinguish server responsibility from a personal violation", () => {
  const server = { name: "Reading Club", member_type: 1 };
  const owner = detail({ guild_metadata: server });
  expect(owner).toContain("Your server Reading Club");
  expect(owner).toContain("This violation affects your account status until");
  const member = detail({ guild_metadata: { ...server, member_type: 2 }, has_indefinite_suspension: true });
  expect(member).toContain("A server you joined, Reading Club");
  expect(member).not.toContain("affects your account status until");
  expect(detail({ actions: [{ action_type: 0, descriptions: ["Removed."] }] })).not.toContain("affects your account status until");
});

test("a final underage decision overrides automated verification, explainer and ordinary review", () => {
  const age = { is_coppa: true, explainer_link: "https://support.discord.com/hc/articles/123" };
  const account = { appeal_eligibility: [4] };
  expect(detail(age, account)).toContain("Confirm you meet the minimum age requirement");
  const html = detail(age, { ...account, manual_review_decided_underage: true });
  expect(html).toContain("permanently suspended and will be deleted");
  expect(html).toContain('href="https://discord.com/guidelines"');
  expect(html).not.toMatch(/Confirm you meet|Let us know|hc\/articles|sent you a warning|affects your account status until/);
});

test("only the external path links to the support form and a successful submission takes precedence", () => {
  expect(detail({}, { is_appeal_eligible: false })).toContain("ticket_form_id=360000029731");
  expect(detail({})).not.toContain("ticket_form_id");
  const sent = detail({}, undefined, true);
  expect(sent).toContain("You requested a review");
  expect(sent).not.toContain("Let us know");
});
