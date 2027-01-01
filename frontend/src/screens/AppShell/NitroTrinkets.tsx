import { proxied } from "@/platform/native";

const content = "https://cdn.discordapp.com/assets/content/";
const flying = "082012af2fe8bfa66ce6630e1549a146738936af43a8e60c780f9976fa333d93";
const jumping = "30b4235a9a15735cae3f814c3389942356e6138fe5651945028afff3b421202b";
const trinkets = {
  bolt: "ae5638c61a572593c6b03b92e80d3846e0cfe7a9e893f3faf05aecd670a4017d",
  car: "6cb761e3e97838c7927f738882b67bd825d5eeed89633e0af126bda5f9d4e71d",
  hammer: "b39a5f2755e6da320fce10c8a4a10bdebef9926b671256b1681976198c5656d4",
  key: "7c23a220a6f31150648930e2ebb435aa7cc89ad57895275bed6f1900869f4de0",
  star: "0b1a59149e615fc048010a3c7f109f8695c8b2004712e99417fcb0dec43fcb44",
};

export function NitroTrinkets({ footer = false }: { footer?: boolean }) {
  return <div className={footer ? "nitro-trinkets nitro-trinkets-footer" : "nitro-trinkets"} aria-hidden>
    {Object.entries({ wumpus: footer ? jumping : flying, ...trinkets }).map(([name, hash]) =>
      <img key={name} className={`nitro-trinket-${name}`} src={proxied(`${content}${hash}.png`)} alt="" draggable={false} />)}
  </div>;
}
