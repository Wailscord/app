import { tex } from "@mdit/plugin-tex";
import MarkdownIt from "markdown-it";
import { useMemo } from "react";
import { Text } from "@/components/common/Text";
import { renderDocument } from "@/markdown/document";
import { PreviewMath } from "./previewMarkdownMath";
import "@/markdown/markup.css";
import "./previewMarkdown.css";

const parser = new MarkdownIt({ html: false, linkify: false, typographer: false });
parser.use(tex, { delimiters: "dollars", allowInlineWithSpace: false, render: parser.utils.escapeHtml });
parser.inline.ruler.before("math_inline_dollar", "math_inline_double", (state, silent) => {
  const { pos, posMax, src } = state;
  if (!src.startsWith("$$", pos) || pos + 4 >= posMax) return false;
  for (let end = src.indexOf("$$", pos + 2); end >= 0 && end + 2 <= posMax; end = src.indexOf("$$", end + 2)) {
    let i = end;
    while (src[i - 1] === "\\") i--;
    if ((end - i) % 2) continue;
    if (end === pos + 2) return false;
    if (!silent) state.push("math_inline_double", "math", 0).content = src.slice(pos + 2, end);
    state.pos = end + 2;
    return true;
  }
  return false;
});

export default function PreviewMarkdown({ text, notice }: { text: string; notice: string }) {
  const content = useMemo(() => {
    const math = new PreviewMath();
    return renderDocument(parser, text, {
      kind: "file",
      math(source, inline, display) {
        const html = math.render(source, !inline);
        if (!html) return null;
        const formula = <span className="previewMath" dangerouslySetInnerHTML={{ __html: html }} />;
        return display ? <div className="previewDisplayMath scroller-thin" tabIndex={0}>{formula}</div> : formula;
      },
    });
  }, [text]);
  return <>
    <div className="markup previewMarkdown">{content}</div>
    {notice && <Text variant="body-sm/normal" color="text-subtle" className="previewMarkdownNotice">{notice}</Text>}
  </>;
}
