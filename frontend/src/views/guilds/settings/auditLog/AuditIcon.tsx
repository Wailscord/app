import { getTheme, useUserSetting } from "@/stores/userSettings";
import { assetURL } from "@/utils/cdn";
import { Action, actionType, isAutoModAction, targetType, type TargetType } from "./records";

const badges = { create: "9dabbd95e9e8a278.svg", delete: "273a82a28d0e1160.svg", update: "f50ede2a8b3701be.svg", all: undefined };

type Artwork = [dark: string, light: string];
const channel: Artwork = ["b120d96b118bf2c1.svg", "39fa213330e56d4a.svg"];
const guild: Artwork = ["ac84ae8206a6f5e1.svg", "4161f29c69130cdd.svg"];
const member: Artwork = ["69a57bf1542db6d0.svg", "e168c3c034c1d0cb.svg"];
const onboarding: Artwork = ["e35fcd676e720a43.svg", "0f665f281fbc0180.svg"];
const event: Artwork = ["06e0c61b48f72f6d.svg", "83d40d9ba3a9db6f.svg"];
const webhook: Artwork = ["91bd7f1643fe02ff.svg", "10d3479da12f9040.svg"];
const message: Artwork = ["14bedd367511ce89.svg", "feaccc58464f03a4.svg"];

const artwork: Partial<Record<TargetType, Artwork>> = {
  all: ["df1be54a7d6a8857.svg", "573976ea56ebddcd.svg"], guild, channel, overwrite: channel, user: member,
  role: ["eea18d5e3a85428c.svg", "e850e1e3d9500baa.svg"], prompt: onboarding, onboarding, homeSettings: onboarding,
  integration: ["0f213e7334ec406b.svg", "90a2a4f8d8fa159f.svg"], invite: ["83713b6ddb3aaba9.svg", "440d208fccbaba65.svg"], webhook,
  emoji: ["e8e77b2ca603a44a.svg", "b59ebc1822da2a0e.svg"], sticker: ["6d6c4298fbda978b.svg", "d6e3f94f5910677c.svg"],
  stage: ["b81e4773a96fb05d.svg", "c7cf6befa3c699d9.svg"], event, eventException: event, thread: ["f31aad3177a6c7c8.svg", "608c1103a1687613.svg"],
  command: ["3934256e60927112.svg", "c54e976df2bc84cb.svg"], rule: webhook, home: ["606a039f64780e30.svg", "69869694b4135993.svg"],
  sound: ["547b254784ef1abb.svg", "f21dd7f12034e6cb.svg"], voiceStatus: channel, verification: member, profile: guild,
};

export function AuditIcon({ action, type = actionType(action) }: { action?: number; type?: ReturnType<typeof actionType> }) {
  const light = useUserSetting(getTheme) === "light";
  const art = action === Action.MESSAGE_DELETE ? message : action != null && isAutoModAction(action) ? webhook : artwork[targetType(action)];
  const images = [badges[type], art?.[light ? 1 : 0]].filter((file) => file != null);
  return <span className="auditIcon" aria-hidden style={{ backgroundImage: images.map((file) => `url("${assetURL(file)}")`).join(", ") }} />;
}
