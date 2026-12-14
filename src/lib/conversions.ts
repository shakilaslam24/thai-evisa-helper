"use client";

/**
 * Tells the ad platforms an enquiry happened.
 *
 * The tags were already loaded from Global Settings, but nothing ever reported
 * a conversion — so Google Ads and Meta could show that someone arrived and
 * never that they got in touch, which is the only number that decides whether
 * an ad is worth paying for.
 *
 * Everything here is best-effort and silent. An ad blocker, a declined cookie
 * banner or a typo in an id must never stop a customer's enquiry from being
 * confirmed on screen.
 */

type AdsConfig = { awId: string; label: string };

declare global {
  interface Window {
    /** Set by the Analytics component from Global Settings. */
    __dreamflyAds?: AdsConfig;
    gtag?: (...args: unknown[]) => void;
    fbq?: (...args: unknown[]) => void;
    dataLayer?: unknown[];
  }
}

export function reportEnquiryConversion(enquiryType: string): void {
  if (typeof window === "undefined") return;

  try {
    const ads = window.__dreamflyAds;
    if (ads?.awId) {
      // With a label, this counts against one named conversion action; without
      // one, Google Ads still records the event against the account.
      const sendTo = ads.label ? `${ads.awId}/${ads.label}` : ads.awId;
      window.gtag?.("event", "conversion", { send_to: sendTo });
    }

    // GA4 and Tag Manager both read this, so one push covers either setup.
    window.gtag?.("event", "generate_lead", { enquiry_type: enquiryType });
    window.dataLayer?.push({ event: "dreamfly_enquiry", enquiry_type: enquiryType });

    window.fbq?.("track", "Lead", { content_category: enquiryType });
  } catch {
    // Reporting a conversion is never worth an error in front of a customer.
  }
}
