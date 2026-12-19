/**
 * Returns `value` if it is a same-site relative path, else `fallback`.
 * Used for post-login redirects (`?next=`), so a crafted link can't send a
 * user to another site. Rejects protocol-relative `//host`, the browser
 * equivalent `/\host`, and control characters (browsers strip tabs/newlines,
 * which can turn `/\t/host` into `//host`). No imports: unit-tested.
 */
export function safeRedirectPath(value: string | null | undefined, fallback = "/"): string {
  if (!value || !value.startsWith("/")) return fallback;
  if (value.includes("\\") || /[\u0000-\u001f\u007f]/.test(value)) return fallback;
  if (value.startsWith("//")) return fallback;
  return value;
}
