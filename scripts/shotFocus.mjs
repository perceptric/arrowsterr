// Where to cut a full-page screenshot so the words a person asked for are in it. Pure, so tests can load it.
export const FOCUS_TOP_PAD = 80;
export const FOCUS_MAX_H = 1400;
export const SHOT_H = 900;
const PAD_SIDES = 2;

/** The clip for a box on the page: full width, a little room above, and never past the page's edges. */
export function focusClip(box, page) {
  const height = Math.min(FOCUS_MAX_H, Math.max(SHOT_H, box.height + FOCUS_TOP_PAD * PAD_SIDES), page.height);
  const y = Math.max(0, Math.min(box.y - FOCUS_TOP_PAD, page.height - height));
  return { x: 0, y, width: page.width, height };
}

export const SHOT_TIMEZONE = "America/New_York";
export const SHOT_LANGUAGE = "en-US,en;q=0.9";

/** The browser context options for a screenshot: a US visitor, through the proxy when one is set. Pure. */
export function shotContextOptions(proxy) {
  return {
    viewport: { width: 1440, height: 900 },
    locale: "en-US",
    timezoneId: SHOT_TIMEZONE,
    extraHTTPHeaders: { "Accept-Language": SHOT_LANGUAGE },
    serviceWorkers: "block",
    acceptDownloads: false,
    ...(proxy ? { proxy: { server: proxy } } : {}),
  };
}

// A browser error that says the proxy failed: matches "net::ERR_PROXY_CONNECTION_FAILED", not "net::ERR_NAME_NOT_RESOLVED".
// Tester: https://regex101.com/?regex=ERR_(%3F%3APROXY%7CTUNNEL_CONNECTION_FAILED%7CNO_SUPPORTED_PROXIES)&testString=net%3A%3AERR_PROXY_CONNECTION_FAILED
const PROXY_ERROR = /ERR_(?:PROXY|TUNNEL_CONNECTION_FAILED|NO_SUPPORTED_PROXIES)/;

/** True when a goto failed because the proxy did. */
export const isProxyError = (error) => error instanceof Error && PROXY_ERROR.test(error.message);
