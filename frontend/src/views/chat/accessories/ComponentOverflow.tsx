import { useState } from "react";
import { Button, ContextMenu, MenuGroup, MenuItem, Popout, Spinner } from "@/components/common";
import type { Component, Emoji, Message } from "@/discord/types";
import { LinkExternalSmallIcon, MoreHorizontalIcon } from "@/icons";
import { t } from "@/i18n";
import { openContentLink } from "@/markdown/links";
import { interactComponent } from "@/stores/actions";
import { AccessoryEmoji } from "./emoji";
import "./ComponentOverflow.css";

interface ActionItem extends Component {
  label: string;
  description?: string;
  emoji?: Emoji;
  style: 1 | 2 | 3;
  url?: string;
  disabled?: boolean;
}

function PendingIcon() {
  return <Spinner type="pulsingEllipsis" />;
}

export function ComponentOverflow({ component, message, disabled }: { component: Component; message: Message; disabled: boolean }) {
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const groups = component.groups as { label?: string; components: ActionItem[] }[] | undefined;
  if (!groups?.some((group) => group.components.some((item) => item.type === 26))) return null;

  async function execute(item: ActionItem, id: string, close: () => void) {
    setPending(id);
    setError(null);
    try { await interactComponent(message, item); }
    catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)); }
    finally { setPending(null); close(); }
  }

  const label = t("asPo8x");
  return <div className="componentOverflow">
    <Popout position="bottom" align="left" animation="fade" renderPopout={({ closePopout }) => (
      <ContextMenu inline className="componentOverflowMenu" aria-label={label} onClose={closePopout}>
        {groups.map((group, groupIndex) => <MenuGroup key={groupIndex} label={group.label}>
          {group.components.map((item, index) => {
            if (item.type !== 26) return null;
            const id = String(item.id ?? `${groupIndex}-${index}`);
            const link = item.style === 3;
            const url = item.url;
            let action: (() => void) | undefined;
            if (!item.disabled) {
              if (link && url) action = () => openContentLink(url);
              else if (!link && !disabled && pending === null && item.custom_id) action = () => void execute(item, id, closePopout);
            }
            return <MenuItem key={id} id={id} action={action} disabled={!action} keepOpen={!link}
              label={<>{item.emoji && <AccessoryEmoji emoji={item.emoji} />}{item.label}</>}
              subtext={item.description} color={item.style === 2 ? "danger" : undefined}
              icon={link ? LinkExternalSmallIcon : pending === id ? PendingIcon : undefined} />;
          })}
        </MenuGroup>)}
      </ContextMenu>
    )}>
      <Button size="small" variant="secondary" icon={MoreHorizontalIcon} aria-haspopup="menu" aria-label={label} />
    </Popout>
    {error && <span className="accessoryError" role="alert">{error}</span>}
  </div>;
}
