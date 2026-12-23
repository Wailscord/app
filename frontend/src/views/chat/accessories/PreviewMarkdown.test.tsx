import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import PreviewMarkdown from "./PreviewMarkdown";

function render(text: string, notice = "") {
  return renderToStaticMarkup(<PreviewMarkdown text={text} notice={notice} />);
}

test("file HTML, event attributes, SVG and unsafe targets remain inert text", () => {
  const html = render([
    '<svg onload="alert(1)"><foreignObject><iframe src="https://tracker.example/"></iframe></foreignObject></svg>',
    '<img src=x onerror=alert(1)> <script>alert(1)</script>',
    '[run](javascript:alert%281%29) [read](file:///etc/hosts) [shell](shell:open)',
    '[data](data:text/html;base64,QQ==) ![pixel](data:image/png;base64,AA==)',
    '[credentials](https://site.example@other.example/) [relative](//other.example/)',
    'https://plain.example/ `</code><script>1</script>`',
  ].join("\n\n"));
  expect(html).not.toMatch(/<(?:a|script|img|link|iframe|svg)\b/i);
  expect(html).toContain("&lt;svg onload=&quot;alert(1)&quot;&gt;");
  expect(html).toContain("&lt;/code&gt;&lt;script&gt;1&lt;/script&gt;");
  expect(html).toContain("javascript:");
});

test("images only expose guarded links, even inside another link", () => {
  const html = render("![diagram](https://cdn.example/diagram.png) [![poster](https://tracker.example/pixel)](https://docs.example/) <https://auto.example/>");
  expect(html).not.toMatch(/<img|<link|\bsrc=|tracker\.example/);
  expect(html.match(/data-content-link=/g)).toHaveLength(3);
  expect(html).toMatch(/<a [^>]*href="https:\/\/cdn\.example\/diagram\.png"[^>]*>diagram<\/a>/);
  expect(html).toMatch(/<a [^>]*href="https:\/\/docs\.example\/"[^>]*>poster<\/a>/);
  expect(html).toContain('rel="noreferrer noopener"');
  expect(html).toContain(">https://auto.example/</a>");
});

test("formatted, invisible, mathematical or URL-shaped disguises cannot mask a destination", () => {
  const html = render([
    "[https**://example.com**](https://evil.example/)",
    "[exa**mple**.test](https://evil.example/)",
    "[ｅｘａｍｐｌｅ。ｃｏｍ](https://evil.example/)",
    "[&#x200B;](https://evil.example/)",
    "[see $x$](https://evil.example/)",
    '[read](https://evil.example/ "https://different.example/")',
    `[read](https://evil.example/ "${"t".repeat(1025)}")`,
    `[${"x".repeat(1025)}](https://evil.example/)`,
    '[**safe label**](https://docs.example/ "Reference")',
  ].join("\n\n"));
  expect(html).not.toContain('href="https://evil.example/');
  expect(html).toMatch(/<a [^>]*href="https:\/\/docs\.example\/"[^>]*title="Reference"[^>]*><strong>safe label<\/strong><\/a>/);
});

test("renders document structure, safe cell alignment, literal code and a separate notice", () => {
  const html = render([
    "# Heading", "> Quote  \n> Next", "12. First\n13. Second", "- ~~old~~\n- *new*", "---",
    "| Key | Value |\n| :--- | ---: |\n| one | `two` |", "```unknown\n<img src=x>\n```",
  ].join("\n\n"), "3 more lines <hidden>");
  expect(html).toContain("<h1>Heading</h1>");
  expect(html).toContain("<blockquote><p>Quote<br/>Next</p></blockquote>");
  expect(html).toMatch(/<ol start="12"[^>]*><li>First<\/li><li>Second<\/li><\/ol>/);
  expect(html).toContain("<ul><li><s>old</s></li><li><em>new</em></li></ul>");
  expect(html).toContain("<hr/>");
  expect(html).toContain('<th style="text-align:left">Key</th><th style="text-align:right">Value</th>');
  expect(html).toContain('<td style="text-align:right"><code class="inline">two</code></td>');
  expect(html).toContain("&lt;img src=x&gt;");
  expect(html).toMatch(/<\/pre><\/div><div [^>]*>3 more lines &lt;hidden&gt;<\/div>$/);
});

test("renders dollar math but not trusted TeX commands, definitions or over-budget expressions", () => {
  const html = render(String.raw`Inline $x^2$ and $$y^3$$. Prices $ 10 $ and \$5.

$$\sqrt{a}$$

$\href{https://tracker.example/}{text}$ $\includegraphics{https://tracker.example/pixel}$

$\gdef\bad{a}\bad$ $\htmlStyle{background:url(x)}{foo}$`);
  expect(html.match(/<math\b/g)).toHaveLength(3);
  expect(html).toContain("<msqrt>");
  expect(html).toContain("$ 10 $ and $5.");
  expect(html).not.toMatch(/<a\b|<img|<link|style="background|katex-error/);
  expect(html).toContain('<code class="inline">\\gdef');
  expect(render(`$${"a".repeat(2049)}$`)).not.toContain("<math");
  expect(render(`$${"{".repeat(65)}x${"}".repeat(65)}$`)).not.toContain("<math");
});

test("the file-wide syntax budget only charges eligible blocks", () => {
  const block = (source: string) => "```js\n" + source + "\n```\n";
  const html = render(block("x".repeat(1500)) + block("let x = 1;\n".repeat(900)) + block("y".repeat(150)));
  expect(html.match(/class="language-/g)).toHaveLength(1);
  expect(html).toMatch(/class="language-[^"]+">let x = 1;/);
  expect(html).toContain(`<pre><code>${"y".repeat(150)}\n</code></pre>`);
});

test("math and expanded references share document budgets and do not bleed into another preview", () => {
  const formulas = render("$x$ ".repeat(128) + "$last$");
  expect(formulas).toContain('<code class="inline">last</code>');
  expect(render("$last$")).toContain("<math");
  const references = render(`[ref]: https://example.org/${"x".repeat(3000)}\n\n${"[go][ref] ".repeat(200)}\n\nEnd`);
  expect(references).toContain('href="https://example.org/');
  expect(references).toContain("…");
  expect(references).not.toContain("End");
  expect(references.length).toBeLessThan(70_000);
});
