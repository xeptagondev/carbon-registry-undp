// Schemes that run code when a stored value is rendered as a link.
const SCRIPT_SCHEMES = ["javascript", "vbscript", "data"];

const SCHEME_PATTERN = /^([a-z][a-z0-9+.-]*):/i;

// Browsers ignore whitespace and control characters when reading a scheme, so
// "java\tscript:alert(1)" still runs. They are removed before the scheme is read.
function schemeOf(value: string): string | undefined {
  const compact = value.replace(/[\u0000-\u0020\u007f]/g, "");
  return compact.match(SCHEME_PATTERN)?.[1].toLowerCase();
}

/** True for an absolute http(s) URL. */
export function isHttpUrl(value: string): boolean {
  const scheme = schemeOf(value);
  return scheme === "http" || scheme === "https";
}

/**
 * True when a value would run script if used as a link (javascript:, vbscript:, data:).
 * For free-text fields that may legitimately hold something other than a URL.
 */
export function isScriptUrl(value: unknown): boolean {
  if (typeof value !== "string") return false;
  const scheme = schemeOf(value);
  return scheme !== undefined && SCRIPT_SCHEMES.includes(scheme);
}
