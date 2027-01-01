import type { ComponentType } from "react";
import { AccessibilityIcon, AngleBracketsIcon, BellIcon, BoostGemIcon, ClipsIcon, CreditCardIcon, GameControllerIcon, GiftIcon, KeyboardIcon, LanguageIcon, LinkIcon, MicrophoneIcon, NitroWheelIcon, PaintPaletteIcon, PuzzlePieceIcon, RefreshIcon, SubscriptionIcon, UserIcon, UserPlatformIcon, ChatShieldIcon, SettingsIcon, ShieldLockIcon, type IconProps } from "@/icons";
import { t, type MessageKey } from "@/i18n";
import { settingTitle } from "./renamed";
import { canSyncForcedColors, type LocalPrefs } from "./prefs";
import { availableKeybindActions } from "@/keybinds";
import { refreshed } from "@/stores/copyRefresh";
import { speechSupported } from "@/stores/speech";
import { AppearancePage, AccessibilityPage, AdvancedPage } from "./Appearance";
import { ExtensionsPage } from "./Extensions";
import { UpdatesPage } from "./Updates";
import { ExtensionUpdatesBadge } from "./extensionUpdates";
import { AccountPage } from "./Account";
import type { AgeSection } from "./AccountAgeGroup";
import { PrivacyPage, MessagingPage, NotificationsPage, advancedNotificationTitles, alwaysReadTitle, mentionBadgeTitle } from "./Privacy";
import { ActivityPrivacyPage } from "./ActivityPrivacy";
import { FamilyCenterBadge } from "./FamilyCenterSummary";
import { soundTitles } from "./SoundSettings";
import { isDeveloperMode } from "@/stores/userSettings";
import { BillingPage } from "./Billing";
import { ServerBoostsPage } from "./ServerBoosts";
import { GiftInventoryPage } from "./GiftInventory";
import { ConnectedAppsPage } from "./ConnectedApps";
import { LanguagePage, SystemPage, VoicePage } from "./Other";
import { GamesPage } from "./GamesPage";
import { WailscordPage, wailscordPage } from "./WailscordPage";
import { startupCategory } from "./StartupSettings";
import { shortcutLabels } from "./shortcutGroups";
import { notificationAccessTerms } from "./NotificationAccess";
import { isAndroid } from "@/platform/phone";
import { ClipsPage } from "@/views/clips/ClipsPage";
import { PartyIcon, PartyModePage } from "@/views/party/PartyModePage";

export interface SettingsCategory {
  id: string;
  label: string;
  terms?: string[];
  controls?: string[];
  rowQuery?: string;
  badge?: ComponentType;
}
export interface SettingsPage { id: string; label: string; icon: ComponentType<IconProps>; component: ComponentType; badge?: ComponentType; categories?: SettingsCategory[]; terms?: string[]; ext?: string; }
export interface SettingsGroup { label?: string; hideLabel?: boolean; pages: SettingsPage[]; }

function titles(...keys: MessageKey[]) {
  return keys.map((key) => settingTitle(key));
}

function voiceCategories(soundmoji: boolean, rooms: boolean, drawing: boolean): SettingsCategory[] {
  const streaming = titles("e3Zz3F");
  if (drawing) streaming.push(settingTitle("rvEHMm"));
  if (typeof AudioWorkletNode !== "undefined") streaming.push(...titles("/jwMtn", "fhEzfj", "zlA23F"));
  return [
    { id: "voice", label: t("K3lovD"), terms: titles("UTM8VP", "xuYQ0n", "OX2Bnr", "eATD2B", "JdUas1", "nuFtHH", "hHMYbb", "dl18zb", "3182VD", "DGq/PR", "Rtsr6w", "aUJ062") },
    { id: "input-mode", label: t(refreshed("pS+K2L", "oAzgfO")), terms: ["ptt", ...titles("tG4Np5", "GCNMM8", "cHCEOJ", "sqUm+k", "LM3U3k", "VZPR0R", "cjPbpT", "iWTwu6", "t8Qhib", "lY6j47", "I1Zuq0")],
      controls: titles("gF8HJo", "jrWHD3", "cUMdH0", "4rsOPQ") },
    { id: "camera", label: t("uje3P9"), terms: [t("F122Gz"), t("vkV93/"), "Camera preview"],
      controls: titles("JIf4v7", "3Ppr1h", "FsQ3OR", "lZTUPs") },
    { id: "streaming", label: t("KDdjou"), terms: typeof AudioWorkletNode !== "undefined" ? titles("LEtTNl", "qrMyvm") : undefined,
      controls: streaming },
    { id: "sounds", label: t("MKWyKc"), terms: titles("eyGEE4", "Q8gkVL"), controls: soundTitles(true) },
    { id: "soundboard", label: t("ABjMWI"), terms: soundmoji ? titles("wQKOBb", "2JbvKw", "nzUc3B") : titles("wQKOBb", "nzUc3B") },
    ...rooms ? [{ id: "living-room", label: t("wRLmM0"), controls: titles("qYzpsI") }] : [],
    { id: "voice-advanced", label: t("UDAU9K"), controls: isDeveloperMode() ? titles("SXfv1v", "0CEP6e") : titles("SXfv1v"),
      terms: isDeveloperMode() ? titles("BTlsWH", "/B4I8H") : undefined },
  ];
}

function notificationCategories(showDowntime: boolean, serverEvents: boolean, mentionColors: boolean): SettingsCategory[] {
  const overview = [...titles("/0WCll", "xSmFQG", "FSNIvs", "NjOMvh", "sQQgFj", ...(serverEvents ? ["G8NPz6"] as const : []), "xBLMhQ", "Wxj9Hp"), alwaysReadTitle];
  if (showDowntime) overview.push(t("onrAy7"), t("z9h8Ym"));
  return [
    { id: "notifications-overview", label: t("/dp6yY"), controls: overview, terms: [...titles("hi4dSk"), ...(isAndroid ? notificationAccessTerms : [])] },
    { id: "sounds", label: t("LweOYy"), terms: titles("MMy+lm", "fgSHf8"), controls: soundTitles(false) },
    { id: "badges", label: t("l6w3Vj"), controls: [...titles("VH8AIJ", ...(mentionColors ? ["6qM+lz"] as const : [])), ...(isAndroid ? [] : [mentionBadgeTitle])] },
    { id: "email", label: t("w/qqKK"), controls: titles("B75+xe", "sxn7lR", "EkxXhe", "jNrkrM", "E8g1l8", "Ra9Pwk"), terms: ["email", "unsubscribe"] },
    { id: "notifications-advanced", label: t("31DySj"), terms: ["push timeout", "tts", "text-to-speech"], controls: advancedNotificationTitles(speechSupported()) },
  ];
}

function accountCategories(ageSection: AgeSection): SettingsCategory[] {
  const ageTerms = ageSection ? titles("/52UYy", "piqs0o", "DVywUB", "9KiIz6", "pBMSie") : [];
  const statusLayout = ageSection === "account-standing";
  return [
    { id: "account-info", label: t("apNo4l"), controls: titles("qqhR3L", "tlZllC", "kerONq"), terms: ageSection === "account-info" ? ageTerms : undefined },
    { id: "password-security", label: t("0iH2vc"), controls: titles("CIGa+7", "m0FidJ", "mEndXM"),
      terms: ["MFA", "2FA", "logged in devices", ...titles("IBq4Y3", "NIFmCJ", "RumMFo", "fC9qV0", "y7SXYX", "LLS19o", "xx1MWc", "lSWsrd")] },
    { id: "account-standing", label: t(statusLayout ? "GI2mea" : "16r9jm"),
      terms: [...titles("16r9jm", "GI2mea", "XJ2YVR", "SzGV0g"), "violations", ...(statusLayout ? ageTerms : [])] },
    { id: "family-center", label: t("RZqaJn"), badge: FamilyCenterBadge, terms: titles("bdBmqy", "gVWG+6", "ahKIJO", "8SLtqb", "IcMQUP", "n8wrn/") },
    { id: "account-removal", label: "Account Removal", controls: titles("p/Tjtp", "gIpzR+"), terms: titles("jf5GGb", "8lQ2rR") },
  ];
}

function contentFilters(safetyAlerts: boolean): SettingsCategory {
  const controls = titles("gvC6q7", "L+yTsa");
  if (safetyAlerts) controls.unshift(t("qFsx5q"));
  return { id: "content-filters", label: t("3upKU8"), terms: titles("c/UOwL", "Hj/But", "GYpoAq", "16/3Bi", "+uI23H", "Yh+HX1", "FP+a42", "N/oRI+", "QVdYsK", "aWD+tu", "5mnTa7", "K0OWP+"), controls };
}

function chatBoxCategory(format: LocalPrefs["expressionPickerFormat"] | undefined): SettingsCategory {
  const controls = titles("AqGrEI", "79qal8", "d+It2U", "c0oFDw", "I/5LyL");
  if (format) controls.push(...titles("ZTH4j4", "AxRAWt"));
  if (format === "flexible") controls.push(...titles("WggFoO", "YErWkD", "k7oNEz", "Ar0krj"));
  return { id: "chat-box", label: t("Ob7VMB"), controls, terms: format ? titles("onqU6o", "cFNDh5") : titles("onqU6o") };
}

function messageSettings(sticky: boolean): SettingsCategory {
  const controls = titles("U47N1p", "VP11No", "5bK9vw");
  if (sticky) controls.push(...titles("U+euTf", "+WyIeu"));
  controls.push(...titles("zge/fP", "QgwmVz", "AInv5m", "JgjNG3"));
  return { id: "messages", label: t("OIgYlQ"), terms: [...titles("9nyle0", "/VQax8", "UDr3Iy"), "inline media", "spoilers"], controls };
}

function accessibilityCategories(hdr: boolean, cursor: boolean): SettingsCategory[] {
  return [
    { id: "text-readability", label: t("bxh/R7"), terms: ["font size"], controls: titles("rT3Pq5", "OLZFB8", "2gFUEw") },
    { id: "visual-density", label: t("VKYWk8"), terms: ["spacing", "compact", "cozy", ...titles("ZEoGMd", "ip0uSf")], controls: titles("C/5V0A", "nKRoPv", "Q6lKkg", "i19n5L") },
    { id: "color-contrast", label: t("JqvyiY"), controls: [...titles("5PWWCY", "OCJg5f", "aZlePv", "uSOPWm", "nC2XBl", "S3z+pV"), ...(canSyncForcedColors() ? titles("cguiec") : []),
      ...(hdr ? titles("nemtgW") : []), ...(cursor ? titles("+Isihb") : [])], terms: hdr ? ["HDR", t("O/Gjvn")] : undefined },
    { id: "motion", label: t("e3TR1b"), controls: titles("b3XBzg", "oL55A6", "3oxlia", "wqsK7q", "iIaOlc", "sBHIh0") },
    { id: "audio-screen-reader", label: t("XVR0Rb"), terms: ["tts", "text-to-speech", t("lsW5Ev")], controls: titles("XYvMIX", "TZ2hZH") },
  ];
}

function clipCategories(): SettingsCategory[] {
  return [
    { id: "clip-capture", label: t("rWKv+e"), terms: titles("h8rgrK", "pf54EU", "QyB/jK", "s52pju") },
    { id: "clip-quality", label: t("TGwzMe"), terms: titles("OgfUio", "2wScL1", "aFudZJ", "8bZyov", "3zwNf6") },
    { id: "clip-storage", label: t("0Q+pdZ"), terms: titles("s4773E", "svjwGh", "6AJPpT") },
    { id: "clip-gallery", label: t("5pE8FG"), terms: titles("MXaLEM", "WH/V85", "AGDDkH") },
  ];
}

export function clientSettingsGroups(showDowntime: boolean, ageSection: AgeSection, hasLibrary: boolean, showClips: boolean,
  pickerFormat: LocalPrefs["expressionPickerFormat"] | undefined, typingIndicator: boolean, soundmoji: boolean, safetyAlerts: boolean, tabs: boolean, sticky: boolean, rooms: boolean, drawing: boolean,
  hdr: boolean, cursor: boolean, topics: boolean, system: { gameMode: boolean; labs: boolean; party: boolean; serverEvents: boolean; mentionColors: boolean }): SettingsGroup[] {
  return [
    { label: t("ShSTDe"), hideLabel: true, pages: [
      { id: "account", label: t("ldCE/p"), icon: UserIcon, component: AccountPage, terms: ["my account"], categories: accountCategories(ageSection) },
      { id: "data-privacy", label: t("OAuOHD"), icon: ShieldLockIcon, component: PrivacyPage, categories: [
        { id: "data-usage", label: t("QDAriI"), controls: [...titles("D60Gfj", "XuADY2", "MNKzyg", ...(topics ? [] : ["sJYh5t"] as const), "AGDDkH", "qfFFos"), ...(topics ? [] : titles("CyLYKZ", "VkS7Yd")), "Use data to improve message filtering"] },
        ...(topics ? [{ id: "sponsored-content", label: t("XUj46U"), controls: titles("sJYh5t", "CyLYKZ", "foQaI1"), terms: titles("VkS7Yd") }] : []),
        { id: "profile-privacy", label: t("ul884f"), controls: [t("Qnf32C"), t("F3llsQ"), "Show my local time"] },
        { id: "voice-security", label: t("bTwjaz"), terms: titles("5b3FNI") },
      ] },
      { id: "messaging-permissions", label: t("Cz07t8"), icon: ChatShieldIcon, component: MessagingPage, terms: ["content social", "trusted links"], categories: [
        contentFilters(safetyAlerts),
        { id: "spam-filters", label: t("Qwuoic"), controls: titles("puwSkY"), terms: titles("JzaP4h", "H9XOl3", "k4W40P") },
        { id: "direct-messages", label: t("YUU0RF"), terms: [...titles("Y5GYcX", "PMsfcH", "RAQUSN", "3o2ojh"), "personalized messages"] },
        { id: "friend-requests", label: t("fyA115"), terms: titles("5gxWrt", "wTdS6S"), controls: titles("7x9dyE", "NfeuZ3", "qsMfsH", "jK+wdr") },
        { id: "connected-games", label: t("YpCiMt"), terms: titles("RyvebU", "WhdCGP", "T+nevN") },
        { id: "ignore-block", label: t("+Iryf3"), terms: titles("PFOUKW", "93ZDWE") },
      ] },
      { id: "notifications", label: t("HcoRu0"), icon: BellIcon, component: NotificationsPage, categories: notificationCategories(showDowntime, system.serverEvents, system.mentionColors) },
    ] },
    { label: t("oeUm2s"), pages: [
      { id: "nitro", label: t("Ipxkog"), icon: NitroWheelIcon, component: BillingPage },
      { id: "server-boost", label: t("+CbP2v"), icon: BoostGemIcon, component: ServerBoostsPage, terms: titles("Nn1lJy") },
      { id: "subscriptions", label: t("trSpHX"), icon: SubscriptionIcon, component: BillingPage, terms: titles("2GKrvn") },
      { id: "gift-inventory", label: t("jcSP+g"), icon: GiftIcon, component: GiftInventoryPage,
        terms: titles("il+VCo", "YzjdWJ", "FWe6CP", "sFokBp", "26tjwd", "vwMEHS") },
      { id: "billing", label: t("oeUm2s"), icon: CreditCardIcon, component: BillingPage, categories: [{ id: "payment-methods", label: t("W26xGQ"), terms: titles("3pIjBH") }, { id: "transactions", label: t("obLrcK") }] },
    ] },
    { label: t("gcyH1J"), pages: [
      { id: "voice-video", label: t("B1fFpf"), icon: MicrophoneIcon, component: VoicePage, categories: voiceCategories(soundmoji, rooms, drawing) },
      { id: "appearance", label: t("iHH+ky"), icon: PaintPaletteIcon, component: AppearancePage, categories: [
        { id: "theme", label: t("Ksh3ik"), terms: ["dark", "light", "ash", "onyx", "gradient",
          ...titles("EpSHAQ", "/B+kEV", "0EzVst", "hjV0fZ", "E+COuA", "c445ix", "NoFvjZ", "EgvHH/", "C00w4l")] },
        { id: "in-app-icon", label: t("RPh2ou"), terms: titles("gnwxvT") },
        messageSettings(sticky),
        chatBoxCategory(pickerFormat),
        ...(typingIndicator ? [{ id: "typing-indicator", label: t("pT+BVM"), terms: titles("l8CZ7+", "iVKTbA", "yFm1cC") }] : []),
        { id: "search", label: t("5h0QOP"), terms: titles("t4+fbe", "E9JM4J", "Kr+lPi"), controls: titles("VkoLsy") },
        { id: "streamer-mode", label: t("S5GfOW"), terms: ["obs", "streamlabs", "twitch studio", t("xYhOEh")], controls: titles("TGNg6T", "IxjaoF", "LSBUGR", "uWBOri", "OrqYDP", "sUAbLd") },
        ...(hasLibrary ? [{ id: "appearance-advanced", label: t("8/udY0"), controls: titles("fi3UQN") }] : []),
      ] },
      { id: "accessibility", label: t("G0neg7"), icon: AccessibilityIcon, component: AccessibilityPage, categories: accessibilityCategories(hdr, cursor) },
      ...(system.party ? [{ id: "party-mode", label: t("AtCukI"), icon: PartyIcon, component: PartyModePage, terms: titles("mqxwJO", "wVS5Sd", "Xz0ole", "Ax+IoW", "6jI0hd", "s0KCgF") }] : []),
      { id: "system", label: t("VJ/qKo"), icon: KeyboardIcon, component: SystemPage, terms: ["startup", "keyboard"], categories: [
        ...(isAndroid ? [] : [startupCategory()]),
        { id: "keybinds", label: t("069nVT"), terms: availableKeybindActions(tabs).map((action) => action.label) },
        { id: "default-keybinds", label: t("Lz5KHI"), controls: shortcutLabels(tabs) },
        ...(system.gameMode ? [{ id: "game-mode", label: t("QG0axY"), controls: titles("rea2Ar") }] : []),
        ...(system.labs ? [{ id: "discord-labs", label: t("vErq21"), terms: titles("MyLuM+", "QXv0ze", "3WQXBU") }] : []),
      ] },
      { id: "language", label: t("KyFVyi"), icon: LanguageIcon, component: LanguagePage, terms: ["locale", "time format", ...titles("mx+sp7", "dyamEI")] },
    ] },
    { label: t("BA9200"), pages: [
      ...(isAndroid ? [] : [{ id: "registered-games", label: t("AVDyEj"), icon: GameControllerIcon, component: GamesPage, categories: [{ id: "current-game", label: t("MY9/Oe") }, { id: "added-games", label: t("jCOdvx") }] }]),
      ...(showClips ? [{ id: "clips", label: t("z2jK6X"), icon: ClipsIcon, component: ClipsPage, categories: clipCategories() }] : []),
      { id: "activity-privacy", label: t("Cq98yL"), icon: UserPlatformIcon, component: ActivityPrivacyPage, categories: [
        { id: "activity-sharing", label: t("WmsPis"), controls: [...titles("WhdCGP", "A0FVCV", "9l5u6A"), "Share your recent game activity"], terms: titles("8ka8li") },
        { id: "activity-where", label: t("bwqjL9"), controls: titles("/LHVbt") },
        { id: "game-joining", label: t("89YBr5"), controls: titles("khuuzv", "Uz5Ipi"), terms: titles("VOszPA") },
      ] },
      { id: "connected-apps", label: t("lrVuZO"), icon: LinkIcon, component: ConnectedAppsPage, categories: [
        { id: "connections", label: t("3fe7U5"), terms: titles("Zhcj9X", "QqTz8b", "+/hZM/", "bsbMVz", "f7yOAX", "FYKGsL", "+KCMSi") }, { id: "authorized-apps", label: t("f6kk+r"), terms: ["oauth"] },
      ] },
    ] },
    { label: "Wailscord", pages: [
      { id: wailscordPage.id, label: wailscordPage.title, icon: SettingsIcon, component: WailscordPage,
        terms: ["login link", "one-time login", "discord://", ...(isAndroid ? notificationAccessTerms : ["game detection", "automatic games"])] },
      { id: "wailscord-extensions", label: "Extensions", icon: PuzzlePieceIcon, component: ExtensionsPage, badge: ExtensionUpdatesBadge },
      { id: "wailscord-updates", label: "Updates", icon: RefreshIcon, component: UpdatesPage, terms: ["new version", "check for updates"] },
    ] },
    { pages: [{ id: "advanced", label: t("0BRxRp"), icon: AngleBracketsIcon, component: AdvancedPage, terms: ["advanced", t("ObIb1Q"), "application test"] }] },
  ];
}

