import { loadSponsors, renderNewsletterEmail } from '../newsletter/emails.mjs';
import { applyEmailBrand, createEmailBrandLoader, loadEmailBrand } from './club-email-brand.mjs';

// The subscription queue saves final HTML, including its confirmation link.
// Render once before enqueueing, never restyle an already stored delivery.
export async function subscriptionEmail(options, fetcher = fetch) {
  const loadBrand = fetcher === fetch ? loadEmailBrand : createEmailBrandLoader({ fetcher });
  const [sponsors, brand] = await Promise.all([loadSponsors(fetcher), loadBrand()]);
  return applyEmailBrand(renderNewsletterEmail({ ...options, sponsors }), brand);
}
