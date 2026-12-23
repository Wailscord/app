import { createElement as h, useState } from "react";
import { Checkbox, Modal, Text } from "@wailscord/api";

const characters = new Intl.Segmenter();

function Counts({ content, close }) {
  const [includeSpaces, setIncludeSpaces] = useState(true);
  let count = 0;
  for (const { segment } of characters.segment(content)) {
    if (includeSpaces || segment.trim()) count++;
  }
  return h(Modal, { title: "Message Length", size: "small", onClose: close },
    h(Text, { role: "status", tabularNumbers: true, style: { marginBottom: "var(--space-16)" } },
      `${count} ${count === 1 ? "character" : "characters"}`),
    h(Checkbox, { checked: includeSpaces, onChange: setIncludeSpaces }, "Include whitespace"),
  );
}

export default function activate({ ui }) {
  ui.addContextMenuItem("message", {
    id: "count-characters",
    label: "Count Characters",
    visible: ({ message }) => Boolean(message.content),
    onSelect: ({ message }) => ui.openModal((close) => h(Counts, { content: message.content, close })),
  });
}
