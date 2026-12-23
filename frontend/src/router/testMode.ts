export const testModeRoot = "/settings/advanced/activate-application-test-mode";

export interface TestModeRequest {
  applicationId: string;
  openGameProfile: boolean;
}

export function testModeRequest(path: string): TestModeRequest | undefined {
  if (!path.startsWith(`${testModeRoot}?`)) return;
  const hash = path.indexOf("#");
  const query = new URLSearchParams(path.slice(testModeRoot.length, hash < 0 ? undefined : hash));
  const ids = query.getAll("applicationId");
  if (ids.length !== 1 || !/^[1-9]\d{0,18}$/.test(ids[0])) return;
  const flags = query.getAll("openGameProfile");
  return { applicationId: ids[0], openGameProfile: flags.length === 1 && flags[0] === "true" };
}

export function testModePath(path: string): string | undefined {
  const request = testModeRequest(path);
  if (request) return `${testModeRoot}?applicationId=${request.applicationId}${request.openGameProfile ? "&openGameProfile=true" : ""}`;
}
