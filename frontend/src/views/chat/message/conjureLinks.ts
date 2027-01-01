export interface ProjectLink { applicationId: string; href: string; ticket?: string }

const path = /^\/(\d{17,20})\/[a-z0-9-]{1,48}(?:\/([A-Za-z0-9_-]{16,200}\.[A-Za-z0-9_-]{16,64}))?\/?$/;

export function projectLink(raw: string): ProjectLink | undefined {
  const url = URL.parse(raw);
  if (!url || !/^https?:$/.test(url.protocol) || url.port || url.username || !/^(?:www\.)?conjure\.(?:town|city)$/.test(url.hostname)) return;
  const [, applicationId, ticket] = path.exec(url.pathname) ?? [];
  if (applicationId) return { applicationId, href: url.href, ...(ticket && { ticket }) };
}
