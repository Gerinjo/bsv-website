const start = '<!--bsv-youth-promotions-->';
const end = '<!--/bsv-youth-promotions-->';

// PHP keeps the original Förderverein block as a fallback. Only replace this
// range, never the application status, verification links or consent summary.
function promotionSlot(content) {
  const from = content.lastIndexOf(start);
  const to = content.indexOf(end, from + start.length);
  if (from < 0 || to < 0) return null;
  const fallback = content.slice(from + start.length, to);
  return (value = fallback) => content.slice(0, from) + value + content.slice(to + end.length);
}

export async function withMembershipPromotions(body, parts, loadPromotions) {
  if (body.messageType !== 'applicant' || body.youthApplicant !== true) return parts;
  const html = promotionSlot(parts.html), text = promotionSlot(parts.text);
  if (!html || !text) return parts;

  try {
    const promos = await loadPromotions({
      newsletterRequested: body.emailNewsletterAccepted === true,
      supporterRequested: body.supporterRequested === true,
    });
    if (promos?.html?.trim() && promos?.text?.trim()) {
      return { html: html(promos.html), text: text(promos.text.trim() + '\n\n') };
    }
  } catch { /* Optional event information must not block an application receipt. */ }
  return { html: html(), text: text() };
}
