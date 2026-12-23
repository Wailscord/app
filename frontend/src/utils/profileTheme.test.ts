import { expect, test } from "vitest";
import { profileThemeStyle } from "./profileTheme";

test("profile brightness follows the primary tint and uses the boundary between gray 127 and 128", () => {
  expect(profileThemeStyle(0x7f7f7f, 0xffffff, undefined, false).className).toContain("theme-dark theme-darker");
  expect(profileThemeStyle(0x808080, 0, undefined, false).className).toContain("theme-light");
  expect(profileThemeStyle(0x00ff00, 0, undefined, false).className).toContain("theme-light");
  expect(profileThemeStyle(0xff0000, 0xffffff, undefined, false).className).toContain("theme-dark theme-darker");
});

test("following the viewer preserves both stops but changes the mode, text contrast and overlay", () => {
  const native = profileThemeStyle(0xfdeedd, 0x112233, undefined, false);
  expect(native.className).toContain("theme-light");
  expect(native.style).toMatchObject({ "--profile-gradient-overlay-color": "var(--profile-gradient-overlay)" });
  const synced = profileThemeStyle(0xfdeedd, 0x112233, "midnight", false);
  expect(synced.className).toContain("theme-dark theme-midnight profile-theme-synced-with-user-theme");
  expect(synced.style).toMatchObject({
    "--profile-gradient-primary-color": "#fdeedd", "--profile-gradient-secondary-color": "#112233",
    "--profile-gradient-overlay-color": "var(--profile-gradient-overlay-synced-with-user-theme)",
    "--profile-gradient-button-color": expect.not.stringMatching(/^#fdeedd$/),
    "--profile-gradient-modal-background-color": expect.stringContaining("min(10, l)"),
  });
  const ash = profileThemeStyle(0xffffff, 0x000000, "dark", false);
  expect(ash.className).not.toContain("theme-darker");
  const light = profileThemeStyle(0, 0x000001, "light", true);
  expect(light.className).toContain("theme-light");
  expect(light.style).toMatchObject({
    "--profile-gradient-primary-color": expect.stringContaining("#000000"),
    "--profile-gradient-secondary-color": expect.stringContaining("--saturation-factor"),
    "--profile-gradient-modal-background-color": expect.stringContaining("max(80, l)"),
  });
});
