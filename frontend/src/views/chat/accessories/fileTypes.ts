const FILE_TYPES: [RegExp, string, string][] = [
  [/\.pdf$/i, "acrobat", "a42338c030af6d9c.svg"],
  [/\.ae/i, "ae", "88b289225ff6142a.svg"],
  [/\.sketch$/i, "sketch", "c9f0992f0ab98d49.svg"],
  [/\.ai$/i, "ai", "93636da24d7ab467.svg"],
  [/\.psd$/i, "ps", "1084490cf680dd7c.svg"],
  [/\.(rar|zip|7z|tar|tar\.gz)$/i, "archive", "f89b66e97ea52ba7.svg"],
  [/\.(c\+\+|cpp|cc|c|h|hpp|mm|m|json|js|ts|rb|rake|py|asm|fs|pyc|dtd|cgi|bat|rss|java|graphml|idb|lua|o|gml|prl|sls|conf|cmake|make|sln|vbe|cxx|wbf|vbs|r|wml|php|bash|applescript|fcgi|yaml|ex|exs|sh|ml|actionscript)$/i, "code", "f4bad77442422ded.svg"],
  [/\.(txt|rtf|doc|docx|md|pages|ppt|pptx|pptm|key|log)$/i, "document", "9ebe3ef63aafee84.svg"],
  [/\.(xls|xlsx|numbers|csv)$/i, "spreadsheet", "b8ca4488a6d443bc.svg"],
  [/\.(html|xhtml|htm|xml|xsd|css|styl|svg)$/i, "webcode", "6e688b0c124e0ca8.svg"],
  [/\.(mp3|ogg|opus|wav|aiff|flac|m4a)$/i, "audio", "a6db1d05d35f13d0.svg"],
  [/\.(png|jpe?g|gif|webp|avif|heic)$/i, "image", "5dea307a4037ec4e.svg"],
  [/\.(mp4|mov|webm|qt)$/i, "video", "98178bd2173d947a.svg"],
];

export function attachmentFileIcon(filename: string): { type: string; asset: string } {
  const match = FILE_TYPES.find(([pattern]) => pattern.test(filename));
  return match ? { type: match[1], asset: match[2] } : { type: "unknown", asset: "94660b205108a49f.svg" };
}
