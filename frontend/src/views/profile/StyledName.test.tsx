import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, test } from "vitest";
import { useLocalPrefs } from "@/views/settings/prefs";
import { NameTheme, StyledName } from "./StyledName";

const prefs = useLocalPrefs.getInitialState();
const original = { ...prefs };
afterEach(() => { Object.assign(prefs, original); });

const style = { font_id: 3, effect_id: 1, colors: [0] };

test("an empty solid follows the surrounding text; black is a real color and adjusts on dark surfaces", () => {
  const render = (theme: "light" | "dark", colors: number[]) => renderToStaticMarkup(
    <NameTheme value={theme}><StyledName name="Noir" styles={{ ...style, colors }} /></NameTheme>,
  );
  const plain = render("light", []);
  expect(plain).toContain("Sakura");
  expect(plain).not.toContain("color:");
  expect(render("light", [0])).toContain("color:#000000");
  const dark = render("dark", [0]);
  expect(dark).toMatch(/color:#[0-9a-f]{6}/);
  expect(dark).not.toContain("#000000");
});

test("a partial gradient stays visible, and invalid stops never produce transparent text", () => {
  const gradient = (colors: number[]) => renderToStaticMarkup(<StyledName name="Åsa" styles={{ ...style, effect_id: 2, colors }} />);
  expect(gradient([0xabcdef, -1])).toContain("#abcdef, #abcdef");
  expect(gradient([0xabcdef, 0xffcc00])).toContain("#abcdef 10%, #ffcc00 90%");
  const invalid = gradient([NaN, 0x1000000, -1]);
  expect(invalid).toContain("Åsa");
  expect(invalid).not.toMatch(/gradient|data-effect|transparent/);
});

test("previews override the style switch, but never override reduced motion or desaturation", () => {
  Object.assign(prefs, { displayNameStylesEnabled: false, reducedMotion: true, syncReducedMotion: false, desaturateUserColors: true, saturation: 0 });
  const prism = { ...style, effect_id: 7, colors: [0xffcc00, 0xabcdef] };
  const render = (preview: boolean) => renderToStaticMarkup(<StyledName name="Prism" styles={prism} animated preview={preview} />);
  expect(render(false)).toBe("Prism");
  const sample = render(true);
  expect(sample).toContain("Sakura");
  expect(sample).toMatch(/linear-gradient\(90deg, (#[a-f0-9]{6}) 0%, #[a-f0-9]{6} 50%, \1 100%\)/);
  expect(sample).not.toMatch(/#ffcc00|#abcdef|data-animate/);
});

test("Gummy advances its palette and timing by grapheme, not by spaces, modifiers or emoji", () => {
  const joined = "\u{1f469}\u{1f3fd}\u200d\u{1f4bb}";
  const name = `A\u0301 ${joined}東京`;
  const styles = { ...style, effect_id: 8, colors: [0xffcc00, 0xabcdef, 0xffb0b0, 0x90ee90] };
  const render = () => renderToStaticMarkup(<StyledName name={name} styles={styles} animated />);
  const html = render();
  expect(html).toContain(`>${name}</span><span aria-hidden="true">`);
  expect(html).toContain('color:#ffcc00;animation-delay:0ms">A\u0301</span>');
  expect(html).toContain(`>${joined}<`);
  expect(html).toContain('color:#abcdef;animation-delay:50ms">東</span>');
  expect(html).toContain('color:#ffb0b0;animation-delay:100ms">京</span>');
  Object.assign(prefs, { reducedMotion: true, syncReducedMotion: false });
  const still = render();
  expect(still).not.toMatch(/animation-delay|data-animate/);
  expect(still).toContain('color:#abcdef">東</span>');
});

test.each([3, 4, 5])("effect %i keeps one readable name and a static treatment without motion", (effect_id) => {
  const name = "Ari & Kai";
  const html = renderToStaticMarkup(<StyledName name={name} styles={{ ...style, effect_id, colors: [0xffcc00] }} />);
  expect(html).toMatch(/--name-stroke:#[a-f0-9]{6}/);
  expect(html).not.toContain("data-animate");
  expect(html.match(/>Ari &amp; Kai</g)).toHaveLength(1);
  if (effect_id !== 3) expect(html).toContain('aria-hidden="true" data-name="Ari &amp; Kai"');
});
