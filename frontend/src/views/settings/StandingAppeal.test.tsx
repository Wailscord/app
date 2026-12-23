import { Children, isValidElement, type FunctionComponent, type ReactElement, type ReactNode } from "react";
import { afterEach, expect, test, vi } from "vitest";
import type { AccountStanding, Violation } from "@/discord/accountStanding";
import { requestReview } from "@/stores/actions/accountStanding";
import { DiscordAPIError } from "@/stores/actions/messages";
import { idFromTimestamp } from "@/utils/snowflake";
import { StandingAppeal } from "./StandingAppeal";

const frame = vi.hoisted(() => ({ slots: [] as unknown[], cursor: 0 }));
vi.mock("react", async (original) => ({
  ...await original<object>(),
  useState<T,>(initial: T) {
    const index = frame.cursor++;
    if (!(index in frame.slots)) frame.slots[index] = initial;
    return [frame.slots[index], (value: T) => { frame.slots[index] = value; }];
  },
  useRef<T,>(initial: T) {
    return frame.slots[frame.cursor++] ??= { current: initial };
  },
}));
vi.mock("@/components/common", () => ({ Anchor: "a", Button: "button", Heading: "h2", Modal: "dialog", RadioGroup: "radio", Text: "span", TextArea: "textarea" }));
vi.mock("@/platform/native", () => ({ DiscordService: { request: vi.fn() }, isMock: false, proxied: (url: string) => url }));
vi.mock("@/stores/actions/accountStanding", async (original) => ({ ...await original<object>(), requestReview: vi.fn() }));

const send = vi.mocked(requestReview);
const now = Date.UTC(2026, 9, 1);
afterEach(() => {
  vi.restoreAllMocks();
  send.mockReset();
  frame.slots = [];
});

type Control = ReactElement<{ children?: ReactNode; onClick?(): void | Promise<void>; onChange?(value: string): void; href?: string; disabled?: boolean; value?: string }>;
function* controls(node: ReactNode): Generator<Control> {
  for (const child of Children.toArray(node)) {
    if (!isValidElement<Control["props"]>(child)) continue;
    if (typeof child.type === "function") {
      yield* controls((child.type as FunctionComponent<Control["props"]>)(child.props) as ReactNode);
    } else {
      yield child;
      yield* controls(child.props.children);
    }
  }
}
function text(node: ReactNode): string {
  return Children.toArray(node).map((child) => isValidElement<Control["props"]>(child) ? text(child.props.children) : String(child)).join("");
}

function open(patch: Partial<Violation> = {}, dsa = false) {
  vi.spyOn(Date, "now").mockReturnValue(now);
  const violation: Violation = { id: idFromTimestamp(now), description: "policy name", actions: [], ...patch };
  const standing: AccountStanding = {
    state: 200, violations: [violation], is_appeal_eligible: true, is_dsa_eligible: dsa,
    appeal_eligibility: [2], manual_review_decided_underage: false,
  };
  const onSubmitted = vi.fn();
  const onClose = vi.fn();
  function render() {
    frame.cursor = 0;
    const { props } = StandingAppeal({ standing, violation, onSubmitted, onClose, evidence: <div>Evidence</div> });
    const nodes = [...controls([props.children, props.footer])];
    const button = (label: string) => nodes.find((e) => e.type === "button" && text(e.props.children) === label)?.props;
    return {
      title: text(props.title), onClosing: props.onClosing, button,
      click(label: string) {
        const action = button(label)?.onClick;
        if (!action) throw new Error(`Missing button: ${label}`);
        return action();
      },
      change(type: "radio" | "textarea", value: string) {
        const change = nodes.find((e) => e.type === type)?.props.onChange;
        if (!change) throw new Error(`Missing field: ${type}`);
        change(value);
      },
      links: nodes.filter((e) => e.type === "a").map((e) => e.props.href),
      input: nodes.find((e) => e.type === "textarea")?.props,
      labels: nodes.map((e) => text(e.props.children)),
    };
  }
  return { render, onSubmitted, onClose, standing, violation };
}

test("DSA review keeps a note on Back, clears it on a different reason, and sends only the confirmed request", async () => {
  const { render, onSubmitted, onClose, standing, violation } = open({ guild_metadata: { name: "Server", member_type: 1 } }, true);
  expect(render().labels).toContain("Evidence");
  expect(render().links).toContain("https://support.discord.com/hc/articles/17861767909527");
  render().click("Next");
  render().change("radio", "3");
  render().change("textarea", "initial note");
  render().click("Next");
  expect(render().labels).toContain("initial note");
  render().click("Back");
  expect(render().input?.value).toBe("initial note");
  render().change("radio", "1");
  render().click("Next");
  expect(render().labels).not.toContain("initial note");
  render().click("Add details");
  render().change("textarea", "new note");
  expect(send).not.toHaveBeenCalled();
  send.mockResolvedValueOnce(undefined);
  const confirmation = render();
  const pending = confirmation.click("Submit");
  const duplicate = confirmation.click("Submit");
  expect(send).toHaveBeenCalledExactlyOnceWith(standing, violation.id, 1, "new note");
  expect(render().button("Back")?.disabled).toBe(true);
  expect(onSubmitted).not.toHaveBeenCalled();
  await Promise.all([pending, duplicate]);
  expect(onSubmitted).toHaveBeenCalledOnce();
  expect(render().title).toBe("Request sent");
  expect(render().button("Submit")).toBeUndefined();
  expect(onClose).not.toHaveBeenCalled();
  render().click("Done");
  expect(onClose).toHaveBeenCalledOnce();
});

test("non-DSA requests omit notes; deflection and failure stay on confirmation until dismissed", async () => {
  const { render, onSubmitted } = open();
  render().click("Next");
  render().change("radio", "3");
  expect(render().input).toBeUndefined();
  render().click("Next");
  expect(render().button("Add details")).toBeUndefined();
  send.mockRejectedValueOnce(new DiscordAPIError(400, { code: 522001 })).mockRejectedValueOnce(new Error("untrusted message"));
  await render().click("Submit");
  expect(render().labels).toContain("Review request is not eligible for this violation currently");
  await render().click("Submit");
  expect(render().labels).toContain("Error requesting review");
  expect(render().labels).not.toContain("untrusted message");
  const last = render();
  last.onClosing();
  await last.click("Submit");
  expect(send).toHaveBeenCalledTimes(2);
  expect(onSubmitted).not.toHaveBeenCalled();
});

test("the appeal window can expire while the confirmation is open", async () => {
  const { render } = open();
  render().click("Next");
  render().click("Next");
  const confirmation = render();
  vi.mocked(Date.now).mockReturnValue(now + 182 * 86400000 + 1);
  await confirmation.click("Submit");
  expect(send).not.toHaveBeenCalled();
  expect(render().button("Submit")).toBeUndefined();
  expect(render().labels).toContain("This violation is no longer eligible for review because too much time has passed.");
});

test.each([
  [{ is_coppa: true }, "https://support.discord.com/hc/requests/new?ticket_form_id=360000029731"],
  [{ is_developer_classification: true }, "https://dis.gd/app-appeal"],
  [{ appeal_ingestion_type: 0, explainer_link: "https://discord.com/guidelines" }, "https://discord.com/guidelines"],
] as const)("external appeal stays on the policy screen: %j", (violation, url) => {
  const { render } = open(violation, true);
  expect(render().links).toEqual([url]);
  expect(render().button("Next")).toBeUndefined();
});
