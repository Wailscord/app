export function giftLink(input: string): string | undefined {
  const link = input.trim();
  if (/^https:\/\/(?:discord\.gift\/|discord\.com\/gifts\/)[A-Za-z0-9]{16,24}$/.test(link)) return link;
}

export function appendGift(draft: string, link: string): string {
  return draft && !/\s$/.test(draft) ? `${draft} ${link}` : draft + link;
}
