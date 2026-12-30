// Stored values (websites, document links) are rendered as <a href>, and React does not
// block javascript: URLs. Only http(s) and relative links are kept; anything else
// returns undefined, so the text still shows but is not clickable.
// Browsers ignore whitespace and control characters inside a scheme ("java\tscript:"),
// so they are removed before the scheme is read.
export const safeHref = (url?: string | null): string | undefined => {
  if (!url || typeof url !== 'string') return undefined;
  // eslint-disable-next-line no-control-regex
  const scheme = url.replace(/[\u0000-\u0020\u007f]/g, '').match(/^([a-z][a-z0-9+.-]*):/i);
  if (!scheme) return url;
  return ['http', 'https'].includes(scheme[1].toLowerCase()) ? url : undefined;
};
