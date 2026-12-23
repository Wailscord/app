import "@/styles/fonts.css";
import "@/styles/tokens.css";
import "@/styles/base.css";
import "@/styles/text.css";
import { installTransport, isMock } from "@/platform/native";

async function start() {
  if (isMock) installTransport((await import("@/platform/mock")).mockTransport);
  await import("./start");
}

void start();
