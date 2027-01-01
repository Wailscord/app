import type { Channel } from "@/discord/types";
import { murmurhash3 } from "@/utils/murmurhash";
import { GUILDS } from "./fixtures/guilds";
import { storedImage } from "./storeAssets";
import { MEDIA } from "./fixtures/kit";
import rally from "./fixtures/rally.mp4";
import gamesCoachmark from "./fixtures/gamesCoachmark.svg?url";
import memberVerification from "./fixtures/memberVerification.svg?url";
import voiceVerification from "./fixtures/voiceVerification.svg?url";
import boostLevel1 from "./fixtures/boostLevel1.riv?url";
import boostLevel2 from "./fixtures/boostLevel2.riv?url";
import boostLevel3 from "./fixtures/boostLevel3.riv?url";
import guildSpaceDiscovery from "./fixtures/guildSpaceDiscovery.riv?url";
import questEntrypointGradient from "./fixtures/questEntrypointGradient.riv?url";
import expressiveButton from "./fixtures/expressiveButton.riv?url";
import officialMessageMask from "./fixtures/officialMessageMask.png?url";
import officialColorAvatar from "./fixtures/officialColorAvatar.png?url";
import rolePreviewDark from "./fixtures/rolePreviewDark.svg?url";
import rolePreviewLight from "./fixtures/rolePreviewLight.svg?url";
import roleIconSparkles from "./fixtures/roleIconSparkles.svg?url";
import guildSpaceWinner1 from "./fixtures/guildSpaceWinner1.png?url";
import guildSpaceWinner2 from "./fixtures/guildSpaceWinner2.png?url";
import guildSpaceWinner3 from "./fixtures/guildSpaceWinner3.png?url";
import guildWhiteboard from "./fixtures/guildWhiteboard.svg?url";
import installSuccess from "./fixtures/installSuccess.svg?url";
import nitroSquad from "./fixtures/nitroSquad.svg?url";
import nitroSquadReview from "./fixtures/nitroSquadReview.png";
import nitroSquadActivated from "./fixtures/nitroSquadActivated.png";
import nitroSquadInvited from "./fixtures/nitroSquadInvited.png";
import nitroTrial from "./fixtures/nitroTrial.svg?url";
import sharedTrials from "./fixtures/sharedTrials.svg?url";
import shareTrials from "./fixtures/shareTrials.svg?url";
import trialProgress from "./fixtures/trialProgress.svg?url";
import trialOrbs from "./fixtures/trialOrbs.png?url";
import trialMotion from "./fixtures/trialOrbs.webm?url";
import trialDiscount from "./fixtures/trialDiscount.png?url";
import invalidTrial from "./fixtures/invalidTrial.svg?url";
import reviewSent from "./fixtures/reviewSent.png?url";
import reportAccepted from "./fixtures/reportAccepted.svg?url";
import qrLogo from "./fixtures/qrLogo.png?url";
import familyTeen from "./fixtures/familyTeen.svg?url";
import familyParent from "./fixtures/familyParent.svg?url";
import messageLength from "./fixtures/messageLength.svg?url";
import uploadCode from "./fixtures/uploadCode.svg?url";
import uploadDocument from "./fixtures/uploadDocument.svg?url";
import uploadImage from "./fixtures/uploadImage.svg?url";
import uploadUnknown from "./fixtures/uploadUnknown.svg?url";
import uploadWebCode from "./fixtures/uploadWebCode.svg?url";
import familyConnect from "./fixtures/familyConnect.svg?url";
import familyGuardian from "./fixtures/familyGuardian.svg?url";
import familyRequestSent from "./fixtures/familyRequestSent.svg?url";
import ageVerification from "./fixtures/ageVerification.svg?url";
import familyEmpty from "./fixtures/familyEmpty.svg?url";
import authenticatorApp from "./fixtures/authenticatorApp.png";
import authenticatorCode from "./fixtures/authenticatorCode.svg?url";
import giftBasic from "./fixtures/giftBasic.svg?url";
import giftClassic from "./fixtures/giftClassic.svg?url";
import giftNitro from "./fixtures/giftNitro.svg?url";
import { animationChunk } from "./fixtures/animationChunk";
import giftBoost from "./fixtures/giftBoost.svg?url";
import giftPromotion from "./fixtures/giftPromotion.svg?url";
import giftPromotionFailed from "./fixtures/giftPromotionFailed.svg?url";
import giftCardCredit from "./fixtures/giftCardCredit.png?url";
import billingBlockedLight from "./fixtures/billingBlockedLight.svg?url";
import billingBlockedDark from "./fixtures/billingBlockedDark.svg?url";
import { ALL_USERS, ME } from "./fixtures/users";
import { mockEmojiImage } from "./rest/guildEmoji";
import { mockSoundboard } from "./rest/guildSoundboard";
import { mockStickerImage } from "./rest/guildSticker";
import { backgroundImage } from "./rest/videoBackgrounds";
import { presets } from "@/discord/videoBackground";
import { shopMedia } from "./rest/shop";
import { mockState } from "./state";
import { bouncingBallGif, imageHash } from "./recentAvatars";
import emojiAssets from "@/markdown/emoji/assets.json";

const NATIVE_ARTWORK = new Map([
  ["/assets/13460a65f1622591.png", officialMessageMask],
  ["/assets/content/2532e8cd0600ccfbc61ff81c21959bde90a6645d0e71644a92f6cde5bfc48439.png", officialColorAvatar],
  ["/assets/6263c90899ad6dae.svg", rolePreviewDark],
  ["/assets/36799e0a695f945e.svg", rolePreviewLight],
  ["/assets/4c12db677c616b52.svg", roleIconSparkles],
  ["/assets/content/7cac91fa7947d949e265315fad6d550d743b3e422de7c61a36bdf58228e55903.svg", gamesCoachmark],
  ["/assets/60e9812b94a3894e.png", reviewSent],
  ["/assets/dd05fd1ea37e7747.png", qrLogo],
  ["/assets/bd5e5eca11a11a9a.svg", memberVerification],
  ["/assets/dc0be2895b8884fd.svg", voiceVerification],
  ["/assets/12ee06c12c73e78e.svg", familyTeen],
  ["/assets/f47ef22a8aeff32a.svg", familyEmpty],
  ["/assets/c0a09bd4b521cbd2.png", authenticatorApp],
  ["/assets/2e11aacc339bafc1.svg", authenticatorCode],
  ["/assets/bc9100f5e54f39a8.svg", familyParent],
  ["/assets/content/71434d6165d424a507d31be66e432476085b844eb057084509afb67c43deb129.svg", messageLength],
  ["/assets/f4bad77442422ded.svg", uploadCode],
  ["/assets/9ebe3ef63aafee84.svg", uploadDocument],
  ["/assets/5dea307a4037ec4e.svg", uploadImage],
  ["/assets/94660b205108a49f.svg", uploadUnknown],
  ["/assets/6e688b0c124e0ca8.svg", uploadWebCode],
  ["/assets/content/bb4093f4ae937ad09bc359b162988c3cbb7d49d924073fee7d66a763e738fc67.svg", familyConnect],
  ["/assets/content/44bd4374a38e08c34fd75fe1140d58962ea08af99b619592b7f259cad5944d4a.svg", familyGuardian],
  ["/assets/content/88cde2b0ab4c8015cee8fdb8732b85b01df4fc78a75b3aa5e621539ea94b1803.svg", familyRequestSent],
  ["/assets/content/78be134dd5dcecb7d0b26e1aead0c61f79a95c93893a4acc82c9828c87d2165a.svg", ageVerification],
  ["/assets/content/9d1441338ce9090a7c1e9fab8fe34e58daa2ab7df4ac84fa280c308869d8f27b.svg", reportAccepted],
  ["/assets/c47cde3effbffb30.svg", giftBasic],
  ["/assets/5b41410c522dfd57.svg", giftClassic],
  ["/assets/0a42f21f13b4957e.svg", giftNitro],
  ["/assets/3b0cd1fe84ffaa66.svg", nitroSquad],
  ["/assets/content/60fb932c6ca2a353188680784e8689fa8384d04e7b7abbb8660c25dbb70afb9c.svg", nitroTrial],
  ["/assets/content/7d3bb543f57192ba573ca7c515ef59c9cf5c285538f43508ccd8e10637ccd902.svg", sharedTrials],
  ["/assets/3b9b1649f78941df.svg", shareTrials],
  ["/assets/content/f55a25cc26b81c0d72e110bb7fd978e6aff78e847f53b34011ba4600be592975.svg", trialProgress],
  ["/assets/content/419e2d501b25943940a58157c174bce6883f02782cd8a9781952c00442687423.png", trialOrbs],
  ["/assets/content/759ca0dd0fedd8b1c983f6b2f457fc85cf6656be30a8538e7eab546704f43a47.webm", trialMotion],
  ["/assets/content/4b6d1bae3926b139a45292de129eda3bdcd1dfb3832de97684e5dca001b3dd1f.png", trialDiscount],
  ["/assets/eb4644cbe2f3e90f.svg", invalidTrial],
  ["/assets/content/e73f685093cfc29d516c588ba27f23a1e03e9dbe02edcbe92a7ac79170c1931d.png", nitroSquadReview],
  ["/assets/content/b0bb3929d31ac9ae0bf431b4b92ee6c334165d518a03e286a9d664691750ad04.png", nitroSquadActivated],
  ["/assets/content/824b13be7b78cc0e651ea50dbb8e459044a59c44a6c15678761d9ef2739c7fc8.png", nitroSquadInvited],
  ["/assets/2dee6e01eeecffcf.svg", giftBoost],
  ["/assets/1ab7d1a0b0204a75.svg", giftPromotion],
  ["/assets/26eafe176b5b3454.svg", giftPromotionFailed],
  ["/assets/74570649d239edc8.svg", billingBlockedLight],
  ["/assets/72378d7e29e72358.svg", billingBlockedDark],
  ["/assets/content/1c92f87ed8f6873f46e22c5927ad50b262fab8d6eec56387ed86c682e9d3b040.png", giftCardCredit],
  ["/assets/content/068d7e953bf2dd5c6e2e63bb703245f76c75d991e7f3d14d3216f6e8175d7c79.riv", questEntrypointGradient],
  ["/assets/content/bd712b6e0f8e5ee33f7f102f7bb02e40850fe06ccdf425523f3093c838ef6a28.riv", expressiveButton],
  ["/assets/content/43b5fa41a3e3cada2b5bb7dfdc456d22a834d01c2947ffc986b4996ee40c063b.riv", boostLevel1],
  ["/assets/content/f6be7075b3756dfb89ce77617b82d7a9a863a31483e03dfedb07377038197910.riv", boostLevel2],
  ["/assets/content/3f8d8cb2278b39eb8975ff5c252ed36a67addd54ae228a2b0d34691ddffa9104.riv", boostLevel3],
  ["/assets/content/67d52916de05ae5374f3644778bee66c05ae690f07026521e7d55ff97dd80850.riv", guildSpaceDiscovery],
  ["/assets/content/e3ff12ce9ff6af64661e245a86c558e608cffbcb918af93a1114fe79804d7861.png", guildSpaceWinner1],
  ["/assets/content/8f5f221111fa3615d69d879043b508468a28555a8f79f1d8c2c72c02d341f6cd.png", guildSpaceWinner2],
  ["/assets/content/7932e36c4b8669c5e63659892d67e50374cd334d7d34026d428db30055172f4a.png", guildSpaceWinner3],
  ["/assets/content/b501ac4c5a78c462100d3870ce7ab50a78ea7d9b2af6b8ee7a08b11bab82fb01.svg", guildWhiteboard],
  ["/assets/content/f7a6b755e6c2a5228c797a994ec09f9689fd695cafb96eae119c82f72edfe50d.svg", installSuccess],
]);

const EMOJI_ASSETS = new Map<string, string>();
for (const [sequence, hash] of Object.entries(emojiAssets)) EMOJI_ASSETS.set(`${hash}.svg`, sequence);

const cache = new Map<string, string>();
const changelogMode = new URLSearchParams(globalThis.location?.search).get("changelog");
const AVATARS = ["18e336a74a159cfd.png", "788f05731f8aa02e.png", "9855d7e3b9780976.png", "2ccd8ae8b2379360.png", "411d8a698dd15ddf.png", "320d5a40d309f942.png"];
const PALETTE = ["#5865f2", "#99aab5", "#3ba55c", "#faa61a", "#ed4245", "#eb459e"];

function xml(value: string): string {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
}

function svg(body: string, width: number, height: number): string {
  const image = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${body}</svg>`;
  return `data:image/svg+xml,${encodeURIComponent(image).replace(/[()']/g, (c) => `%${c.charCodeAt(0).toString(16)}`)}`;
}

function unicodeEmoji(sequence: string): string {
  const points = sequence.split("-").map((hex) => Number.parseInt(hex, 16));
  let glyph = String.fromCodePoint(...points);
  if (points.length === 1 && !/\p{Emoji_Presentation}/u.test(glyph)) glyph += "\ufe0f";
  if (points[1] === 0x20e3) glyph = `${glyph[0]}\ufe0f\u20e3`;
  return svg(`<text x="32" y="51" text-anchor="middle" font-family="Apple Color Emoji, Segoe UI Emoji, Noto Color Emoji, emoji" font-size="52">${xml(glyph)}</text>`, 64, 64);
}

function emojiSheet(mask: boolean): string {
  const features = "M6 8a1.2 1.6 0 1 0 2.4 0a1.2 1.6 0 1 0-2.4 0M11.6 8a1.2 1.6 0 1 0 2.4 0a1.2 1.6 0 1 0-2.4 0M5 11Q10 19 15 11Q10 14 5 11";
  const face = mask
    ? `<path fill-rule="evenodd" d="M1 10a9 9 0 1 0 18 0a9 9 0 1 0-18 0${features}"/>`
    : `<circle cx="10" cy="10" r="9" fill="#ffcc4d"/><path fill="#664500" d="${features}"/>`;
  return svg(`<defs><pattern id="face" width="20" height="20" patternUnits="userSpaceOnUse">${face}</pattern></defs><rect width="400" height="80" fill="url(#face)"/>`, 400, 80);
}

function avatar(url: URL, seed: number, builtin: number): string {
  const id = /\/avatars\/(\d+)/.exec(url.pathname)?.[1];
  const u = ALL_USERS.find((u) => u.id === id);
  const initials = (u?.global_name ?? u?.username ?? "").split(/[\s._-]+/).slice(0, 2).map((w) => w[0]).join("").toUpperCase();
  const color = PALETTE[builtin >= 0 ? builtin : seed % PALETTE.length];
  const shape = initials !== ""
    ? `<text x="64" y="78" fill="#fff" font-size="42" text-anchor="middle" font-family="sans-serif" font-weight="600">${xml(initials)}</text>`
    : '<path fill="#fff" d="M91 33c-7-3-13-5-20-6l-3 7c-7-1-14-1-21 0l-3-7c-7 1-13 3-20 6-12 18-15 36-13 54 9 7 18 11 28 14l6-10-9-5 2-2c17 8 35 8 52 0l2 2-9 5 6 10c10-3 19-7 28-14 3-21-3-39-13-54ZM44 73c-5 0-8-5-8-10s3-10 8-10 8 5 8 10-3 10-8 10Zm40 0c-5 0-8-5-8-10s3-10 8-10 8 5 8 10-3 10-8 10Z"/>';
  return svg(`<rect width="128" height="128" rx="64" fill="${color}"/>${shape}`, 128, 128);
}

export function saveGroupIcon(channel: Channel, data: string | null): string | null {
  return saveImage(`/channel-icons/${channel.id}/`, channel.icon, data);
}

export function saveImage(path: string, previous: string | null | undefined, data: string | null, archivedHash?: string): string | null {
  if (previous != null) cache.delete(`${path}${previous}`);
  if (data == null) return null;
  const hash = archivedHash ?? imageHash(data);
  cache.set(`${path}${hash}`, data);
  return hash;
}

function notificationTone() {
  const rate = 8000;
  const pcm = new Uint8Array(rate);
  pcm.fill(128);
  for (let i = 0; i < rate / 4; i++) {
    pcm[i] += Math.round(14 * Math.sin(2 * Math.PI * 440 * i / rate) * Math.sin(Math.PI * i * 4 / rate));
  }
  const header = new DataView(new ArrayBuffer(44));
  header.setUint32(0, 0x52494646);
  header.setUint32(4, pcm.length + 36, true);
  header.setUint32(8, 0x57415645);
  header.setUint32(12, 0x666d7420);
  header.setUint32(16, 16, true);
  header.setUint16(20, 1, true);
  header.setUint16(22, 1, true);
  header.setUint32(24, rate, true);
  header.setUint32(28, rate, true);
  header.setUint16(32, 1, true);
  header.setUint16(34, 8, true);
  header.setUint32(36, 0x64617461);
  header.setUint32(40, pcm.length, true);
  return `data:audio/wav;base64,${btoa(String.fromCharCode(...new Uint8Array(header.buffer), ...pcm))}`;
}

function profileImage(url: URL): string | undefined {
  if (url.hostname === "media.tenor.com" && /^\/mock-\d+\/original\.gif$/.test(url.pathname)) return bouncingBallGif;
  if (!url.pathname.startsWith("/avatars/") || !url.pathname.includes("/archived/")) return;
  const archive = /^\/avatars\/(\d+)\/archived\/(\d+)\/((?:a_)?[\da-f]+)\.(?:png|webp|gif)$/.exec(url.pathname);
  if (!archive || url.hostname !== "cdn.discordapp.com" || archive[1] !== ME.id) return "data:,";
  return mockState().recentAvatars.find((entry) => entry.id === archive[2] && entry.storage_hash === archive[3])?.data ?? "data:,";
}

function cameraBackground(url: URL) {
  if (url.hostname !== "cdn.discordapp.com") return;
  const background = /^\/video-filter-assets\/\d+\/(\d+)\/([av_0-9a-f]+)\./.exec(url.pathname);
  if (background) return backgroundImage(mockState(), background[1], background[2]) ?? "data:,";
  if (url.pathname.endsWith(".mp4") && presets.some(p => url.pathname === "/assets/content/" + p.file)) return rally;
}

const voidArt = /^\/assets\/content\/(?:09b88257|4ace3ad5|a1c1ab55|a5e059af|66f00596|c8e34520|edeec4bb|d9503e74)/;
const remoteArt = new URLSearchParams(globalThis.location?.search).has("void");

export function media(url: URL): string {
  if (remoteArt && voidArt.test(url.pathname)) return url.href;
  const store = /^\/app-assets\/(\d+)\/store\/(\d+)\./.exec(url.pathname);
  const image = store ? storedImage(store[1], store[2]) : profileImage(url);
  if (image) return image;
  if (url.hostname === "cdn.discordapp.com" && url.pathname.startsWith("/changelogs/")) {
    const id = "1569878307770728568";
    const json = (value: unknown) => `data:application/json,${encodeURIComponent(JSON.stringify(value))}`;
    if (url.pathname === "/changelogs/config_0.json") {
      return json({ [id]: { min_version: changelogMode === "outdated" ? 710000 : 676376, show_on_startup: true } });
    }
    if (changelogMode === "failed" || url.pathname !== `/changelogs/0/${id}/en-US.json`) return json(null);
    const video = changelogMode === "video";
    return json({ changelog_id: id, date: "2026-11-19", locale: "en-US", asset_type: video ? 0 : 1,
      asset: video ? "jfKfPfyJRdk" : "https://cdn.discordapp.com/attachments/42/43/notes.png?width=864&height=480",
      content: "Keep track of conversations and send messages when the time is right.\n\nBookmarks and reminders {added}\n====================\n\nRight-click a message to **bookmark it** or set a reminder. Find your saved messages in your Inbox.\n\nScheduled messages {added}\n==================\n\nOpen the attachment menu to choose a delivery time.\n\nMore updates {improved marginTop}\n=============\n\n[Explore Nitro](https://discord.com/nitro) or [read past changelogs](https://discord.com/tags/changelog)." });
  }
  if (url.hostname === "cdn.discordapp.com" || url.hostname === "discord.com") {
    const artwork = NATIVE_ARTWORK.get(url.pathname);
    if (artwork) return artwork;
  }
  if (url.hostname === "discord.com" && /^\/assets\/[0-9a-f]{16}\.js$/.test(url.pathname)) return animationChunk;
  const background = cameraBackground(url);
  if (background) return background;
  if (url.href === MEDIA.video || (url.hostname === "cdn.discordapp.com" && url.pathname === "/attachments/board/rally.mp4")) return rally;
  if (url.hostname === "cdn.discordapp.com" && /^\/app-assets\/\d+\/store\/\d+\.mp4$/.test(url.pathname)) return rally;
  if (url.hostname === "cdn.discordapp.com" && url.pathname.startsWith("/attachments/board/") && url.pathname.endsWith(".mp4")) {
    return mockState().clips?.media.get(url.pathname) ?? "data:,";
  }
  const sound = /^\/soundboard-sounds\/(\d+)$/.exec(url.pathname);
  if (sound) {
    const entry = mockSoundboard(mockState()).get(sound[1]);
    if (!entry) return "data:,";
    if (entry.audio) return entry.audio;
  }
  if (sound || (url.pathname.startsWith("/assets/") && url.pathname.endsWith(".mp3"))) {
    const tone = cache.get("tone") ?? notificationTone();
    cache.set("tone", tone);
    return tone;
  }
  const shop = shopMedia(url);
  if (shop) return shop;
  const expression = /^\/(emojis|stickers)\/(\d+)\./.exec(url.pathname);
  if (expression) {
    const image = expression[1] === "emojis" ? mockEmojiImage(expression[2]) : mockStickerImage(expression[2]);
    if (image) return image;
  }
  const key = /^\/(?:icons|channel-icons|role-icons|avatars|banners|splashes|discovery-splashes|home-headers|resource-channels|new-member-actions|guilds\/\d+\/users\/\d+\/(?:avatars|banners)|guild-space\/\d+\/(?:banner|image-text-widget\/\d+))\//.test(url.pathname)
    ? url.pathname.replace(/\.[a-z]+$/, "")
    : url.href;
  const cached = cache.get(key);
  if (cached != null) return cached;
  const seed = murmurhash3(key), file = url.pathname.split("/").at(-1) ?? "";
  const builtin = AVATARS.indexOf(file);
  const sequence = EMOJI_ASSETS.get(url.pathname.startsWith("/badge-icons/") ? file.replace(/\.png$/, ".svg") : file);
  let result: string;
  if (builtin >= 0 || /\/(?:avatars|embed\/avatars)\//.test(url.pathname)) {
    result = avatar(url, seed, builtin);
  } else if (/^\/promotions\/\d+\/logo-(?:dark|light)$/.test(url.pathname)) {
    result = unicodeEmoji("1f3ae");
  } else if (/\/icons\//.test(url.pathname)) {
    const id = /\/icons\/(\d+)/.exec(url.pathname)?.[1];
    const name = GUILDS.find((g) => g.id === id)?.properties.name ?? "Group";
    const initials = name.split(/\s+/).slice(0, 3).map((w) => w[0]).join("");
    result = svg(`<rect width="128" height="128" rx="32" fill="${PALETTE[seed % PALETTE.length]}"/><text x="64" y="78" text-anchor="middle" font-family="sans-serif" font-size="36" fill="white">${xml(initials)}</text>`, 128, 128);
  } else if (file === "1b05b930a77fbff9.png" || file === "decf85f79e02d276.png") {
    result = emojiSheet(file === "decf85f79e02d276.png");
  } else if (sequence) {
    result = unicodeEmoji(sequence);
  } else if (/\/emojis\//.test(url.pathname)) {
    result = svg('<circle cx="32" cy="32" r="29" fill="#ffcc4d"/><circle cx="22" cy="26" r="3" fill="#664500"/><circle cx="42" cy="26" r="3" fill="#664500"/><path d="M18 37q14 18 28 0" fill="none" stroke="#664500" stroke-width="4" stroke-linecap="round"/>', 64, 64);
  } else {
    const pathSize = /\/(\d+)\/(\d+)(?:\.[a-z]+)?$/.exec(url.pathname);
    const width = Math.min(1920, Math.max(32, Number(url.searchParams.get("width") ?? pathSize?.[1] ?? (url.pathname.includes("banner") ? 600 : 800))));
    const height = Math.min(1200, Math.max(32, Number(url.searchParams.get("height") ?? pathSize?.[2] ?? (url.pathname.includes("banner") ? 240 : 500))));
    result = svg(`<defs><linearGradient id="g" x2="1" y2="1"><stop stop-color="${PALETTE[seed % PALETTE.length]}"/><stop offset="1" stop-color="#232428"/></linearGradient></defs><rect width="${width}" height="${height}" fill="url(#g)"/><circle cx="${width * 0.78}" cy="${height * 0.22}" r="${height * 0.12}" fill="#ffffff20"/><path d="M0 ${height}L${width * 0.35} ${height * 0.35}L${width * 0.65} ${height * 0.8}L${width * 0.85} ${height * 0.5}L${width} ${height}Z" fill="#00000026"/>`, width, height);
  }
  cache.set(key, result);
  return result;
}
