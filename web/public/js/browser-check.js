// Sends unsupported browsers (no querySelector, or Internet Explorer) to the fallback page.
// Kept in a file rather than inline in index.html for the Content-Security-Policy.
var isJSsupported = 'querySelector' in document;
var isIE = window.navigator.userAgent.match(/(MSIE|Trident)/i);
if (!isJSsupported || isIE) {
  window.location.href = 'fallback.html';
}
