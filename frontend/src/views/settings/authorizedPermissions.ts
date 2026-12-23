import { scopePermissions } from "@/discord/oauthScopes";
import { t } from "@/i18n";

export function authorizedPermissions(scopes: readonly string[]): string[] {
  return scopes.flatMap((scope) => {
    const permissions = scopePermissions(scope, scopes);
    if (scope === "applications.commands") permissions.push(t("Ls2XRq"));
    return permissions;
  });
}
