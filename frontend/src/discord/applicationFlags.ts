export const ApplicationFlag = {
  EmbeddedReleased: 1n << 1n,
  ContextlessActivity: 1n << 9n,
  SocialLayer: (1n << 10n) | (1n << 27n),
  CloudGamingDemo: 1n << 11n,
  Presence: 3n << 12n,
  GuildMembers: 3n << 14n,
  MessageContent: 3n << 18n,
  Promoted: 1n << 29n,
  Partner: 1n << 30n,
  Parent: 1n << 33n,
} as const;

export function applicationFlags(app: { flags?: number | string | null; flags_new?: number | string | null }): bigint {
  const flags = app.flags_new ?? app.flags;
  if (flags == null) return 0n;
  if (typeof flags === "string" ? !/^\d{1,20}$/.test(flags) : !Number.isSafeInteger(flags) || flags < 0) return 0n;
  const mask = BigInt(flags);
  return mask <= 0xffffffffffffffffn ? mask : 0n;
}
