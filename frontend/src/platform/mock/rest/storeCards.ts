import { storeCardMode } from "../fixtures/linkDemos";
import { ok, type Route } from "./core";

const card = (id: string, nitro: boolean) => ({
  sku: {
    id, application_id: "521842831262875670", name: nitro ? "Nitro" : "Midnight Rally", flags: 4, premium: nitro, product_line: nitro ? 1 : 3, exclusive: true,
    price: { amount: 1999, currency: "usd", sale_amount: 999, sale_percentage: 50 },
  },
  tagline: nitro ? "Bigger uploads, custom emoji anywhere and more." : "Race through the city until the sun comes up.",
  thumbnail: { id: "521842831262875001" }, preview_video: { id: "521842831262875002", mime_type: "video/mp4" },
});

export const storeCardRoutes: Route[] = storeCardMode ? [
  { method: "GET", pattern: /^\/store\/published-listings\/skus\/(\d+)$/, matches: ({ params: [id] }) => id.startsWith("52184283126287510"),
    handler: ({ params: [id] }) => ok(card(id, id.endsWith("1"))) },
] : [];
