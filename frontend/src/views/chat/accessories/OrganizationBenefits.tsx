import { useRef, useState, type PointerEvent } from "react";
import { Heading, Text } from "@/components/common";
import { t } from "@/i18n";
import { proxied } from "@/platform/native";

const benefits = [
  ["I3pNto", "a8657a9c456c0aefdec707d59e7313ad51068b73d6f0fef93709143f102f26ec"],
  ["mhny0J", "4d9566d8a1024c5d82716f48abf416a06846af5693bdffb3d73c4c00afcf83f0"],
  ["2aSwl1", "269d3b470672819a9d2a378e0e915fa616c4481680b7f0d7969fbded4fee21ae"],
] as const;

function offsets(list: HTMLElement) {
  const cards = [...list.children] as HTMLElement[];
  const end = list.scrollWidth - list.clientWidth;
  return cards.map((card) => Math.min(Math.abs(card.offsetLeft - cards[0].offsetLeft), end));
}

function nearest(list: HTMLElement) {
  const at = Math.abs(list.scrollLeft);
  let best = 0;
  for (const [index, offset] of offsets(list).entries()) if (Math.abs(offset - at) <= Math.abs(offsets(list)[best] - at)) best = index;
  return best;
}

export function OrganizationBenefits({ displayNoun, heading }: { displayNoun: string; heading: boolean }) {
  const list = useRef<HTMLUListElement>(null);
  const drag = useRef<{ pointer: number; x: number; left: number; index: number } | null>(null);
  const [active, setActive] = useState(0);
  const [dragging, setDragging] = useState(false);
  function show(index: number) {
    const node = list.current;
    if (!node) return;
    const sign = getComputedStyle(node).direction === "rtl" ? -1 : 1;
    node.scrollTo({ left: sign * offsets(node)[index] });
  }
  function start(event: PointerEvent<HTMLUListElement>) {
    if (event.pointerType !== "mouse" || event.button !== 0) return;
    const node = event.currentTarget;
    node.setPointerCapture(event.pointerId);
    drag.current = { pointer: event.pointerId, x: event.clientX, left: node.scrollLeft, index: nearest(node) };
    setDragging(true);
  }
  function move(event: PointerEvent<HTMLUListElement>) {
    if (drag.current?.pointer === event.pointerId) event.currentTarget.scrollLeft = drag.current.left - (event.clientX - drag.current.x);
  }
  function end(event: PointerEvent<HTMLUListElement>) {
    const from = drag.current;
    if (from?.pointer !== event.pointerId) return;
    drag.current = null;
    setDragging(false);
    const node = event.currentTarget;
    const moved = Math.abs(node.scrollLeft) - Math.abs(from.left);
    let index = nearest(node);
    if (index === from.index && Math.abs(moved) > 40) index = Math.min(Math.max(index + Math.sign(moved), 0), benefits.length - 1);
    requestAnimationFrame(() => show(index));
  }
  return <section className="organizationBenefits">
    {heading && <Heading variant="heading-md/semibold" color="text-strong">{t("Tt5YbA")}</Heading>}
    <ul ref={list} tabIndex={0} aria-label={t("Tt5YbA")} data-dragging={dragging || undefined} onScroll={(event) => setActive(nearest(event.currentTarget))}
      onPointerDown={start} onPointerMove={move} onLostPointerCapture={end} onDragStart={(event) => event.preventDefault()}>
      {benefits.map(([label, hash]) => <li key={label}>
        <img alt="" src={proxied(`https://cdn.discordapp.com/assets/content/${hash}.svg`)} width={228} height={152} />
        <Text variant="body-sm/medium" color="text-subtle">{t(label, { displayNoun })}</Text>
      </li>)}
    </ul>
    <div className="organizationDots">
      {benefits.map(([label], index) => <button key={label} type="button" aria-label={t("2SXOrM", { pageNumber: index + 1 })}
        aria-current={index === active || undefined} onClick={() => show(index)} />)}
    </div>
  </section>;
}
