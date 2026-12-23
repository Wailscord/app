import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, test, vi } from "vitest";
import { useDataRestrictions } from "@/stores/dataRestrictions";
import { emit } from "@/stores/dispatcher";
import { useExperimentStore } from "@/stores/experiments";
import { useUserStore } from "@/stores/user";
import { murmurhash3 } from "@/utils/murmurhash";
import { AccountAgeGroup } from "./AccountAgeGroup";
import { useStreamerMode } from "./streamerMode";

vi.mock("@/platform/native", () => ({ DiscordService: { request: vi.fn() }, proxied: (url: string) => url }));
const stores = [useUserStore, useDataRestrictions, useExperimentStore, useStreamerMode];
const initial = stores.map((store) => ({ ...store.getInitialState() }));
afterEach(() => {
  emit("LOGOUT", null);
  useStreamerMode.setState({ enabled: false });
  stores.forEach((store, i) => Object.assign(store.getInitialState(), initial[i]));
});

function render(status: number, gates: number, rollout: boolean, country = "NL", hidden = false) {
  const id = "100000000000000001";
  const assignments = rollout ? [[murmurhash3("2026-08-tiny-bronco"), 1, 0]] : [];
  emit("READY", { user: { id, age_verification_status: status }, guilds: [], country_code: country,
    apex_experiments: { assignments: { 1: { [id]: { assignments } } } }, regional_feature_config: { age_gated_features: gates } });
  useStreamerMode.setState({ enabled: hidden, hidePersonalInformation: true });
  for (const store of stores) Object.assign(store.getInitialState(), store.getState());
  return {
    info: renderToStaticMarkup(<AccountAgeGroup section="account-info" />),
    standing: renderToStaticMarkup(<AccountAgeGroup section="account-standing" />),
  };
}

test.each([["AU", "38832004637207"], ["BR", "38860612202775"], ["GB", "33362401287959"], ["NL", "42178056096663"]])(
  "unconfirmed accounts in %s see localized guidance under Account Status without a legacy duplicate", (country, article) => {
    const { info, standing } = render(1, 0, true, country);
    expect(info).toBe("");
    expect(standing).toContain(`https://support.discord.com/hc/articles/${article}`);
    expect(standing).toContain("Confirm Age");
  },
);

test("legacy controls require a regional gate; the teen update action becomes inline under Account Status", () => {
  expect(render(2, 0, false)).toEqual({ info: "", standing: "" });
  const legacy = render(2, 2, false);
  expect(legacy.info).toContain("Update Age");
  expect(legacy.standing).toBe("");
  const current = render(2, 2, true);
  expect(current.standing).not.toContain("Update Age");
  expect(current.standing).toContain("confirm you’re an adult");
  expect(current.standing).toContain("30326565624343");
});

test("streamer mode hides the assigned group and all corrective actions under either layout", () => {
  for (const rollout of [false, true]) expect(render(4, 576, rollout, "GB", true)).toEqual({ info: "", standing: "" });
});
