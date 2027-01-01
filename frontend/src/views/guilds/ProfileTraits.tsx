import { useLayoutEffect, useRef, useState } from "react";
import { Tooltip } from "@/components/common";
import type { GuildProfile } from "@/stores/actions/guilds";
import { t } from "@/i18n";
import { emojiURL } from "@/utils/cdn";
import { snowflake } from "@/utils/snowflake";

type Trait = NonNullable<GuildProfile["traits"]>[number];

function TraitPill({ trait }: { trait: Trait }) {
  return <span>{snowflake(trait.emoji_id) ? <img alt="" src={emojiURL(trait.emoji_id, false, 32)} width={16} height={16} /> : trait.emoji_name}<span>{trait.label}</span></span>;
}

export function ProfileTraits({ traits }: { traits: readonly Trait[] }) {
  const list = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState(traits.length);
  const [measured, setMeasured] = useState(traits);
  if (measured !== traits) { setMeasured(traits); setShown(traits.length); }
  useLayoutEffect(() => {
    const items = [...list.current?.children ?? []] as HTMLElement[];
    const lines = new Set(items.map((item) => item.offsetTop));
    if (lines.size > 2 && shown > 1) setShown(shown - 1);
  }, [shown, traits]);
  const rest = traits.slice(shown);
  return <div className="discovery-traits" ref={list}>
    {traits.slice(0, shown).map((trait) => <TraitPill key={trait.position} trait={trait} />)}
    {rest.length > 0 && <Tooltip text={<div className="discovery-traits">{rest.map((trait) => <TraitPill key={trait.position} trait={trait} />)}</div>}>
      <span tabIndex={0}><span>{t("vGclWm", { count: rest.length })}</span></span>
    </Tooltip>}
  </div>;
}
