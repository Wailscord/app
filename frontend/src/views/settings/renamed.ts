import { t, type MessageKey } from "@/i18n";
import { refreshed } from "@/stores/copyRefresh";

const next: Partial<Record<MessageKey, MessageKey>> = {
  "S3z+pV": "MW38El", aZlePv: "SOHEMI", nemtgW: "jb9xpo", uSOPWm: "GMaFt1", Ji2EVJ: "gYctu8", b3XBzg: "3KLxQh", "2gFUEw": "Y62YxC",
  "C/5V0A": "lixgAV", nKRoPv: "InFeJC", LM3U3k: "ZmQTxC", wQKOBb: "8XMhxz", "/jwMtn": "8W4PqT", fhEzfj: "rQZMmV", rvEHMm: "coXxDN",
  dJ5MUh: "QIsmgw",
};

export function settingTitle(key: MessageKey): string {
  const renamed = next[key];
  return t(renamed ? refreshed(key, renamed) : key);
}
