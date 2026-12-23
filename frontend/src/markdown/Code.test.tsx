import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import Ansi from "./Ansi";
import { Code, languages } from "./Code";
import { codeLanguage } from "./codeLanguages";
import { tokenize } from "./syntax";

test("selector keeps renderer aliases after canonical labels and resolves to their own parsers", () => {
  expect(languages.slice(0, 4)).toEqual(["ada", "agda", "ansi", "asciidoc"]);
  expect(languages.slice(100, 105)).toEqual(["zig", "zsh", "h", "hpp", "cc"]);
  expect(languages.slice(-3)).toEqual(["erlang-repl", "julia-repl", "jldoctest"]);
  expect(languages).toContain("capnproto");
  expect(codeLanguage("capnproto", "x")).toBe("capnp");
  expect(codeLanguage("HTML.Handlebars", "x")).toBe("html");
  expect(codeLanguage("H++", "x")).toBe("cpp");
  expect(codeLanguage("C#", "x")).toBe("c-sharp");
  expect(codeLanguage("CRYSTAL", "x")).toBe("ruby");
  expect(codeLanguage("REASONML", "x")).toBe("rescript");
  expect(codeLanguage("x86asm", "x")).toBe("x86asm");
});

test("only shipped language labels may reach the renderer or grammar loader", () => {
  for (const language of ["", "constructor", "__proto__", "toString", "js foo", "../js", "js\n", "js\0", "js/..", "js\"", "mdx"]) {
    expect(renderToStaticMarkup(<Code text="<script>&" language={language} />)).toBe("<code>&lt;script&gt;&amp;</code>");
  }
});

test("caps count UTF-16 code units per LF-delimited line and across the entire block", () => {
  const line = "\u{10000}".repeat(500);
  const block = `${"a".repeat(998)}\n`.repeat(10) + "1234567890";
  for (const language of ["ts", "ansi"]) {
    expect(codeLanguage(language, line)).not.toBeNull();
    expect(codeLanguage(language, `${line}\r\n`)).toBeNull();
    expect(codeLanguage(language, block)).not.toBeNull();
    expect(codeLanguage(language, `${block}\n`)).toBeNull();
  }
});

test("HTML loads its JavaScript injection without shifting UTF-16 offsets or changing the original source", async () => {
  const text = "<div>\u{10000}</div><script>const x = 931;</script>";
  const spans = await tokenize({ grammar: "html", text });
  expect(spans.map(({ start, end, tag }) => [text.slice(start, end), tag])).toContainEqual(["931", "n"]);
  let previous = 0;
  for (const span of spans) {
    expect(span.start).toBeGreaterThanOrEqual(previous);
    expect(span.end).toBeGreaterThan(span.start);
    previous = span.end;
  }
});

test("JavaScript grammar paints template expressions and comments at original offsets after CRLF", async () => {
  const text = "\r\nconst x = `</script>${42}`;\r\n\n// <img>\n";
  const grammar = codeLanguage("Node-REPL", text);
  if (!grammar || grammar === "ansi") throw new Error("Missing JavaScript alias");
  const spans = await tokenize({ text, grammar });
  const painted = spans.map(({ start, end, tag }) => [text.slice(start, end), tag]);
  expect(painted).toContainEqual(["const", "k"]);
  expect(painted).toContainEqual(["42", "n"]);
  expect(painted).toContainEqual(["// <img>", "c"]);
  const loading = renderToStaticMarkup(<Code text={text} language="JS" className="hljs" />);
  expect(loading).toContain("\r\nconst x = `&lt;/script&gt;${42}`;\r\n\n// &lt;img&gt;\n");
});

test.each([
  ["agda", "module Example where", "module"], ["caddy", "# comment\nexample.com", "# comment"],
  ["capnproto", "struct Item { count @0 :UInt32; }", "struct"], ["cedar", "permit(principal, action, resource);", "permit"],
  ["cedarschema", "entity User;", "entity"], ["dts", "/dts-v1/;\n/ { model = \"Example\"; };", "Example"],
  ["dot", "digraph Test { a -> b; }", "digraph"], ["idris", "module Main", "module"], ["jq", ".x + 821", "821"],
  ["meson", "project('test', 'cpp')", "project"], ["ninja", "rule compile\n  command = cc $in", "rule"],
  ["postscript", "%!PS\n(Example) show", "Example"], ["query", "(string) @string", "string"],
  ["rego", "package example", "package"], ["re", "let x = 883", "883"], ["starlark", "name = 567", "567"],
  ["styx", "name \"Example\"", "Example"], ["textproto", "count: 607", "607"], ["thrift", "struct Info { 1: i64 count }", "struct"],
  ["tlaplus", "---- MODULE Example ----\nVARIABLE x\n====", "VARIABLE"], ["yuri", "fn main() { return 540; }", "fn"],
])("highlights %s via its own bundled grammar", async (label, text, token) => {
  const grammar = codeLanguage(label, text);
  if (!grammar || grammar === "ansi") throw new Error(`Missing label: ${label}`);
  const spans = await tokenize({ text, grammar });
  expect(spans.map(({ start, end }) => text.slice(start, end)).join(" ")).toContain(token);
});

test("recovery highlights never duplicate source when switching a JS snippet to ReScript", async () => {
  const text = "const row0 = 0;\nconst row1 = 1;";
  const spans = await tokenize({ grammar: "rescript", text });
  let offset = 0, output = "";
  for (const { start, end } of spans) {
    output += text.slice(offset, start) + text.slice(start, end);
    offset = end;
  }
  expect(output + text.slice(offset)).toBe(text);
  expect(spans.filter((s) => s.tag === "n").map((s) => text.slice(s.start, s.end))).toEqual(["0", "0", "1", "1"]);
});

test("ANSI uses the current palette, escapes markup and does not hide text on malformed controls", () => {
  const html = renderToStaticMarkup(<Ansi text={"\x1b[91;44;1;3;4;9m<a>\x1b[0m\nplain"} />);
  expect(html).toContain("color:var(--ansi-bright-red)");
  expect(html).toContain("background-color:var(--ansi-blue)");
  expect(html).toContain("font-weight:bold");
  expect(html).toContain("font-style:italic");
  expect(html).toContain("text-decoration-line:underline line-through");
  expect(html).toContain("&lt;a&gt;</span><span>\nplain</span>");
  const malformed = "a\x1b[broken\nmessage";
  expect(renderToStaticMarkup(<Ansi text={malformed} />)).toBe(malformed);
});
