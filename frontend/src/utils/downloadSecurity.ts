const suspiciousExtensions = new Set([
  "7z", "ade", "adp", "arj", "apk", "appimage", "application", "appx", "appxbundle", "asx", "bas", "bat", "cab", "cer", "chm", "cmd", "cnt", "cpl", "crt", "csh", "deb", "der", "diagcab", "dll", "dmg", "docm", "dotm", "ex", "ex_", "exe", "flatpak", "flatpakref", "fxp", "gadget", "grp", "gz", "hlp", "hpj", "hta", "htc", "inf", "ins", "ipa", "iso", "isp", "its", "jar", "jnlp", "jse", "ksh", "lib", "lnk", "mad", "maf", "mag", "mam", "maq", "mar", "mas", "mat", "mau", "mav", "maw", "mcf", "mda", "mdb", "mde", "mdt", "mdw", "mdz", "msc", "msh", "msh1", "msh1xml", "msh2", "msh2xml", "mshxml", "msi", "msix", "msixbundle", "msp", "mst", "msu", "nsh", "ops", "osd", "pcd", "pif", "pkg", "pl", "plg", "potm", "ppam", "ppsm", "pptm", "prf", "prg", "printerexport", "ps1", "ps1xml", "ps2", "ps2xml", "psc1", "psc2", "psd1", "psdm1", "pst", "py", "pyc", "pyo", "pyw", "pyz", "pyzw", "rar", "reg", "rpm", "scf", "scr", "sct", "shb", "shs", "sldm", "snap", "sys", "theme", "tmp", "url", "vb", "vbe", "vbp", "vbs", "vhd", "vhdx", "vsmacros", "vsw", "vxd", "webpnp", "ws", "wsc", "wsf", "wsh", "xbap", "xlam", "xll", "xlsm", "xltm", "xnk", "z", "zip",
]);

const hostedDownloadPaths: Record<string, RegExp> = {
  "github.com": /\/releases\S*\/download|archive\/refs\/\S*|\/i\/raw\/i\/\S*|\/user-attachments\S*/,
  "bitbucket.org": /\/downloads\S*\/[^/]*/,
  "gitlab.com": /\/downloads\S*\/[^/]*/,
};

export function suspiciousDownloadExtension(url: URL): string | null {
  const allowedPath = Object.hasOwn(hostedDownloadPaths, url.hostname) ? hostedDownloadPaths[url.hostname] : undefined;
  if (allowedPath && !allowedPath.test(url.pathname)) return null;
  let pathname: string;
  try { pathname = decodeURIComponent(url.pathname); } catch { pathname = url.pathname; }
  const components = pathname.split("/");
  let filename: string | null = null, parents = 0;
  for (let index = components.length - 1; index >= 0; index--) {
    const component = components[index];
    if (component === "" || component === ".") continue;
    if (component === "..") { parents++; continue; }
    if (parents > index) break;
    filename = components[index - parents];
    break;
  }
  if (filename == null) return null;
  const parts = filename.split(".");
  if (parts.length < 2) return null;
  const extension = parts.pop()?.toLowerCase();
  return extension != null && suspiciousExtensions.has(extension) ? extension : null;
}
