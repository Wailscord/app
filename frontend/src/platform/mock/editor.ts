const corrections = new Map<string, string[]>([
  ["mispeling", ["misspelling", "misspellings"]],
  ["teh", ["the", "ten", "tea"]],
  ["wailscordtest", []],
]);

const clipboard = new URLSearchParams(globalThis.location?.search).get("clipboard");
let image = clipboard === "mixed";
let text = image ? "Wailscord Lounge"
  : clipboard === "long" ? "Paste from clipboard.\n".repeat(200)
  : clipboard === "limit" ? "Notes for the team. ".repeat(200)
  : "";

export function spellingSuggestions(word: string) {
  const guesses = corrections.get(word.toLowerCase());
  if (!guesses) return null;
  return guesses.map((guess) => word[0] === word[0].toUpperCase() ? guess[0].toUpperCase() + guess.slice(1) : guess);
}

export const editorClipboard = {
  kind: () => image ? "mixed" : "",
  text: () => text,
  copy(value: string) {
    text = value;
    image = false;
  },
  async images() {
    if (!image) return [];
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 96;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Cannot create clipboard image");
    context.fillStyle = "#5865f2";
    context.fillRect(0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve));
    if (!blob) throw new Error("Cannot encode clipboard image");
    return [new File([blob], "image.png", { type: blob.type })];
  },
};
