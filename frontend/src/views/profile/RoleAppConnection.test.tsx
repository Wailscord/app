import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { pixelRoleConnection } from "@/platform/mock/fixtures/profileApps";
import { ProfileApps, RoleAppConnection } from "./RoleAppConnection";

const app = pixelRoleConnection("nova_k");
const user = { id: "22", username: "nova_k", avatar: null, discriminator: "0", global_name: "Nova" };

function render(connections: unknown[], restricted = false) {
  return renderToStaticMarkup(<ProfileApps data={{
    user, profile: { user, private: restricted, application_role_connections: connections },
    ignored: false, loading: false, relationship: undefined,
  }} />);
}

test("an app-only profile shows its identity and only matching, sorted, typed metadata", () => {
  const html = render([{
    ...app,
    metadata: { ...app.metadata, joined: "2025-08-03T12:00:00", secret: "private", off: "0", bad: "NaN", invalid: "yesterday", missing: "0" },
    application_metadata: {
      ...app.application_metadata,
      off: { name: "Hidden badge", type: 7 }, missing: { name: "No penalties", type: 8 },
      bad: { name: "Points", type: 3 }, invalid: { name: "Last visit", type: 5 },
    },
  }]);
  const text = html.replaceAll(/<[^>]+>/g, "");
  expect(text).toContain("AppsFoundry Gallerynova_kPowered by Pixel Foundry");
  expect(text).toContain("Featured builderAug 3, 2025 Member sinceNo penalties1,234 Worlds built");
  expect(html).not.toMatch(/private|Hidden badge|Points|Last visit|NaN|Invalid Date/);
});

test("private profiles, hidden connections and malformed directory targets leave no Apps heading", () => {
  expect(render([app], true)).toBe("");
  expect(render([null, {}, ...["0", "../../apps", "18446744073709551616", 123].map((id) => ({ application: { id, name: "Bad" } })),
    { ...app, hidden: true }, { ...app, revoked: true }, { ...app, visibility: 0 }, { ...app, settings: {} },
    { ...app, platform_username: "spoof\u202e" }, { ...app, application: { id: "1", name: "" } },
  ])).toBe("");
});

test("public rows cannot load provider URLs or expose hidden metadata", () => {
  const html = render([{ ...app, metadata_visibility: 0, url: "https://bad.example/", application: {
    ...app.application, bot: { id: "1", avatar: "https://bad.example/icon" },
  } }]);
  expect(html).toContain("Pixel Foundry");
  expect(html).not.toMatch(/bad\.example|<a\b|Worlds built|Featured builder/);
});

test("linked role disclosure has separate identity and attribution actions even before publication", () => {
  const html = renderToStaticMarkup(<RoleAppConnection connection={{ ...app, visibility: 0 }} preview />);
  expect(html.match(/<button /g)).toHaveLength(2);
  expect(html).not.toMatch(/<li\b/);
  expect(html).toMatch(/nova_k.*Worlds built.*Powered by .*<img .*Pixel Foundry/);
});
