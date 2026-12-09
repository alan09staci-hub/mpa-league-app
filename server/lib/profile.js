'use strict';
// Incomplete-profile check (Alan, 2026-12-08): the same required set
// as assertMemberRequired in server/routes/people.js, as plain LABELS,
// for the front-page red flag and the self opt-in gate. person = a
// people row, member = a members row (may be null when the person has
// no member record yet — then email/phone/rating are all missing).
// Only labels are returned — never values — so the list is safe to
// send to the viewer about themself, and nothing about any other
// member ever leaves the server here.
// Last name is deliberately NOT flagged for existing members: a
// genuinely single-word member (Jezer) has nothing to add, matching
// the Admin Edit form's { requireLastName: false }. New sign-ups
// still have to give one.
function missingProfileFields(person, member) {
  const missing = [];
  const name = String((person && person.name) || '').trim();
  if (!name.split(' ')[0]) missing.push('First name');
  const email = member ? member.email : null;
  if (!email || !String(email).includes('@')) missing.push('Email');
  const phone = member ? member.phone : null;
  if (!phone || !String(phone).trim()) missing.push('Phone');
  const phoneType = person ? person.phone_type : null;
  if (!phoneType || !['iphone', 'android'].includes(String(phoneType).toLowerCase())) missing.push('Phone type');
  // Rating path: DUPR ID + rating, or self-rated with a rating 2.5–5.0.
  const duprId = (member && member.dupr_id) || (person && person.dupr_id) || null;
  const rating = member && member.dupr_rating != null ? Number(member.dupr_rating)
    : (person && person.dupr_rating != null ? Number(person.dupr_rating) : null);
  const selfRated = !!(member && member.self_rated);
  const ratingOk = selfRated
    ? rating != null && rating >= 2.5 && rating <= 5.0
    : !!(duprId && rating != null);
  if (!ratingOk) missing.push('Rating');
  return missing;
}

module.exports = { missingProfileFields };
