export function fuzzy(needle: string, haystack: string): boolean {
  if (needle.length > haystack.length) return false;
  let j = 0;
  for (const c of needle) {
    j = haystack.indexOf(c, j);
    if (j < 0) return false;
    j++;
  }
  return true;
}