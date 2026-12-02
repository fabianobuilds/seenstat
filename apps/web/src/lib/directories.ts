// Which websites the AIs used are directories, review sites or platforms, and which of them a business can get listed on.
// Matched by domain label like PLATFORMS of the core: "learn.g2.com" and "g2.com" are g2, "research.com" is not "search".
import { isPlatform, siteOf } from "@seenstat/core";

/**
 * Directories and review sites where a business can have a profile with reviews: the only places a tip may send it to.
 * Big companies and reference sites are never on it (see NEVER_LISTING), even where a business has a page there.
 */
export const LISTING_SITES: readonly string[] = [
  // Software and services
  "g2", "capterra", "getapp", "softwareadvice", "trustradius", "producthunt", "clutch", "sortlist", "goodfirms", "alternativeto",
  // Reviews in general
  "trustpilot", "provenexpert", "yelp", "tripadvisor", "bbb", "trustlocal", "foursquare",
  // Local directories and trades (CH, DE, AT, US, UK)
  "local", "search", "localsearch", "moneyhouse", "ranq", "ofri", "comparis", "renovero", "daibau", "marktindex",
  "schreinervergleich", "cylex", "hotfrog", "11880", "dasoertliche", "gelbeseiten", "herold", "firmenabc", "wlw", "europages",
  "kompass", "werkenntdenbesten", "myhammer", "yellowpages", "houzz", "thumbtack", "angi", "homeadvisor", "checkatrade",
  // Health and jobs
  "jameda", "doctolib", "kununu", "glassdoor",
];

/** Never a place to get listed: big companies and reference sites, whatever page of theirs the AIs used. */
export const NEVER_LISTING: readonly string[] = ["google", "microsoft", "apple", "amazon", "youtube", "wikipedia", "wikimedia", "wikidata"];

const labelsOf = (domain: string) => siteOf(domain).toLowerCase().split(".").slice(0, -1);

/** The label itself, and the part before a hyphen: "cylex-swiss" is cylex, as in the core's PLATFORMS. */
const labelForms = (label: string) => [label, label.split("-")[0] ?? label];

/** A directory or review site a business can get listed on (for tips). */
export function isListingSite(domain: string): boolean {
  const labels = labelsOf(domain);
  if (labels.some((label) => NEVER_LISTING.includes(label))) return false;
  return labels.some((label) => labelForms(label).some((form) => LISTING_SITES.includes(form)));
}

/** Shown in the list "Directories, review sites and platforms": a listing site or a platform the core knows. */
export function isDirectoryOrPlatform(domain: string): boolean {
  return isListingSite(domain) || isPlatform(siteOf(domain));
}
