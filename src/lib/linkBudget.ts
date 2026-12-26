// Links in an article: which page one points to, whether it's the brand's own, and how many read as heavy. Pure.

const WORDS_PER_LINK = 150;
const FEW_LINKS = 8;
/** All the links an article of this length can carry before it reads as heavy, for the draft score. */
export const maxLinks = (words: number) => Math.max(FEW_LINKS, Math.round(words / WORDS_PER_LINK));

export const linkKey = (u: string) => u.replace(/#.*$/, "").replace(/^https?:\/\/(www\.)?/i, "").replace(/\/+$/, "").toLowerCase();
export const hostOf = (u: string) => {
  try {
    return new URL(u).hostname.replace(/^www\./, "").toLowerCase();
  } catch {
    return "";
  }
};
/** Whether a link goes to the brand's own site. */
export const onSite = (url: string, domain: string) => {
  const [host, own] = [hostOf(url), domain.replace(/^www\./, "").toLowerCase()];
  return Boolean(own) && (host === own || host.endsWith(`.${own}`));
};
