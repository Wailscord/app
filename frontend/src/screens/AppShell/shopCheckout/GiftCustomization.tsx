import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Button, Modal, Popout, Text, TextArea, TextButton } from "@/components/common";
import { SearchableSelect } from "@/components/common/Select";
import type { User } from "@/discord/types";
import { t, type MessageKey } from "@/i18n";
import { navigate } from "@/router";
import { api } from "@/stores/actions/messages";
import { Kind, type ShopProduct } from "@/stores/actions/shop";
import { getFriendNickname, isBlockedOrIgnored, isFriend, useRelationships } from "@/stores/relationship";
import { loadUserAffinities, useUserAffinities } from "@/stores/userAffinities";
import { getUser, useUserStore } from "@/stores/user";
import { displayName } from "@/utils/names";
import type { GiftDelivery } from "@/views/gameProfile/commerce/data";
import { commerceAccount, guardCheckout } from "@/views/gameProfile/commerce/data";
import { ShopAmount, useShopPrices, isOrbPrice } from "../ShopPrice";
import { ShopPreview } from "../ShopPreview";
import { ShopProductPreview } from "../ShopProductPreview";
import "./giftCustomization.css";

const messageLimit = 190;
const kinds: Partial<Record<number, MessageKey>> = {
  [Kind.decoration]: "7v0T9P", [Kind.nameplate]: "x5CoXR", [Kind.effect]: "wR5wOo", [Kind.frame]: "GWrZOd",
};

async function canReceive(recipient: string, sku: string) {
  try {
    const { valid } = await api<{ valid: boolean }>("GET", "/users/@me/valid-collectibles-gift-recipient", undefined, { sku_id: [sku], recipient_id: [recipient] });
    return valid;
  } catch { return false; }
}

function useRecipients(account: string, preset?: string) {
  const relationships = useRelationships();
  const affinities = useUserAffinities((state) => state.users);
  useUserStore((state) => state.v);
  useEffect(() => { void loadUserAffinities(); }, []);
  return useMemo(() => {
    const score = new Map(affinities.map((row) => [row.other_user_id, row]));
    const ids = new Set(relationships.filter(({ id }) => isFriend(id)).map(({ id }) => id));
    for (const [id, row] of score) if ((row.communication_probability ?? 0) >= .1 || (row.vc_probability ?? 0) >= .1) ids.add(id);
    if (preset) ids.add(preset);
    const users: User[] = [];
    for (const id of ids) {
      const user = getUser(id) ?? relationships.find((row) => row.id === id)?.user;
      if (user && !user.bot && !user.system && id !== account && !isBlockedOrIgnored(id)) users.push(user);
    }
    const rank = (user: User) => score.get(user.id)?.communication_probability ?? 0;
    return users.sort((a, b) => rank(b) - rank(a));
  }, [relationships, affinities, account, preset]);
}

const nameOf = (user: User) => getFriendNickname(user.id) ?? displayName(user);

function GiftTile({ product, recipient, error }: { product: ShopProduct; recipient?: User; error?: string }) {
  const { prices, source } = useShopPrices(product, "fiat");
  const price = prices.find((entry) => !isOrbPrice(entry));
  const [open, setOpen] = useState(false);
  const kind = kinds[product.items?.[0]?.type ?? -1];
  const previewable = recipient && product.type !== Kind.bundle && product.type !== Kind.nameplate;
  return <div className="shopGiftItem">
    <div className="shopGiftHeading">
      <Text variant="body-md/medium" color="text-strong">{t("PpoJzt")}</Text>
      {previewable && <Popout position="right" shouldShow={open} onRequestOpen={() => setOpen(true)} onRequestClose={() => setOpen(false)}
        renderPopout={() => <div role="dialog" aria-label={t("2GnJQL")} className="shopGiftPreview"><ShopProductPreview product={product} slide={0} user={recipient} /></div>}>
        <button type="button" className="shopGiftLink wc-focus-ring">{t("2GnJQL")}</button>
      </Popout>}
    </div>
    <div className="shopGiftTile" data-invalid={!!error || undefined}>
      <div className="shopGiftArt"><ShopPreview product={product} /></div>
      <div className="shopGiftName">
        <Text variant="body-md/semibold">{product.name}</Text>
        {kind && product.type !== Kind.bundle && <Text variant="heading-xs/medium">{t(kind)}</Text>}
      </div>
      {price && <Text tag="span" variant="body-md/semibold"><ShopAmount price={price} source={source} /></Text>}
    </div>
    {error && <Text variant="body-sm/normal" color="text-feedback-critical" role="alert">{error}</Text>}
  </div>;
}

const anyone = () => Promise.resolve(true);

export function GiftStep({ recipientId, check = anyone, item, onContinue, onClose }: {
  recipientId?: string; check?(recipient: string): Promise<boolean>; item(recipient: User | undefined, error: string | undefined): ReactNode;
  onContinue(delivery: GiftDelivery): void; onClose(): void;
}) {
  const [scope] = useState(commerceAccount);
  const recipients = useRecipients(scope.account, recipientId);
  const [selected, select] = useState(recipientId);
  const [message, setMessage] = useState(() => t("ZkOo1U"));
  const [checked, setChecked] = useState<{ id: string; valid: boolean }>();
  const latest = useRef(selected);
  const recipient = recipients.find((user) => user.id === selected);
  latest.current = selected;
  useEffect(() => {
    if (!selected) return;
    void check(selected).then((valid) => { if (latest.current === selected) setChecked({ id: selected, valid }); });
  }, [selected, check]);
  const options = useCallback((query: string) => {
    const wanted = query.trim().toLowerCase();
    return recipients.filter((user) => !wanted || [nameOf(user), user.username, user.global_name].some((name) => name?.toLowerCase().includes(wanted)))
      .map((user) => ({ value: user.id, label: nameOf(user) === user.username ? user.username : `${nameOf(user)} (${user.username})` }));
  }, [recipients]);
  const result = checked?.id === selected ? checked : undefined;
  const error = result && !result.valid ? t("4kgVqQ") : undefined;
  return <Modal title={t("JCFN/y")} onClose={onClose} className="shopGiftCustomization" footer={<>
    <Button variant="secondary" onClick={onClose}>{t("ETE/oC")}</Button>
    <Button submitting={!!recipient && !result} disabled={!recipient || !!error || message.length > messageLimit} onClick={() => {
      guardCheckout(scope);
      if (recipient && result?.valid) onContinue({ recipientId: recipient.id, message: message.trim() });
    }}>{t("3PatSz")}</Button>
  </>}>
    <label className="shopGiftField"><Text tag="span" variant="body-md/medium" color="text-strong">{t("xFn72s")}</Text>
      <SearchableSelect label={t("xFn72s")} placeholder={t("R0vK0N")} value={selected ?? ""} text={recipient ? nameOf(recipient) : ""} options={options} onChange={select} /></label>
    <TextArea label={t("B3miE8")} value={message} onChange={setMessage} rows={2} maxLength={messageLimit} showCharacterCount />
    {item(recipient, error)}
  </Modal>;
}

export function GiftCustomization({ product, recipientId, onContinue, onClose }: {
  product: ShopProduct; recipientId?: string; onContinue(delivery: GiftDelivery): void; onClose(): void;
}) {
  const check = useCallback((recipient: string) => canReceive(recipient, product.sku_id), [product.sku_id]);
  return <GiftStep recipientId={recipientId} check={check} onContinue={onContinue} onClose={onClose} item={(recipient, error) => <>
    <GiftTile product={product} recipient={recipient} error={error} />
    {recipientId && <TextButton textVariant="body-sm/medium" className="shopGiftView" onClick={() => { onClose(); navigate(`/shop#itemSkuId=${product.sku_id}`); }}>{t("J82mpK")}</TextButton>}
  </>} />;
}
