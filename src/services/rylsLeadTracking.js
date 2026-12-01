import { createHash, randomUUID } from 'node:crypto';
import prisma from '../config/database.js';
import { captureEvent } from '../config/posthog.js';
import { getConfiguredPixelIds, sendEvent } from '../integrations/metaCapi.js';
import { systemSettingsService } from './admin/systemSettingsService.js';

const SOURCE_URL = 'https://risesocial.org/programs/rise-young-leaders-summit/registration';

export async function recordRylsLead({ draftId, email, step, formData, scholarshipType, tracking }, request) {
  const contact = formData?.step1;
  if (!draftId || step !== 2 || typeof contact?.fullName !== 'string' || !contact.fullName.trim()
    || typeof contact.whatsapp !== 'string' || !contact.whatsapp.trim()) return;

  const edition = process.env.RYLS_TRACKING_EDITION || '2027';
  const eventId = randomUUID();
  const emailHash = createHash('sha256').update(email.trim().toLowerCase()).digest('hex');
  const { count } = await prisma.rylsLead.createMany({
    data: { event_id: eventId, edition, email_hash: emailHash, draft_id: draftId },
    skipDuplicates: true,
  });
  if (!count) return;

  const utm = Object.fromEntries(['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term']
    .filter((key) => typeof tracking?.[key] === 'string' && tracking[key].trim())
    .map((key) => [key, tracking[key].trim()]));
  captureEvent(null, 'ryls.lead_created', {
    source: 'backend', lead_id: eventId, edition, scholarship_type: scholarshipType ?? null, ...utm,
  }, request);

  const settings = await systemSettingsService.getSetting('ryls_meta_tracking');
  if (settings?.leadEnabled === false) return;

  const pixelIds = getConfiguredPixelIds();
  if (!pixelIds.length) {
    request.log.warn({ eventId }, 'RYLS Meta Lead CAPI skipped: no configured pixel credentials');
    return { eventId, pixelIds };
  }

  // Keep registration independent of Meta latency. The browser gets the accepted lead ID immediately.
  void sendEvent({
    eventName: 'Lead',
    eventId,
    eventSourceUrl: SOURCE_URL,
    userData: { email, phone: contact.whatsapp },
    customData: { content_name: 'RYLS Registration', content_category: 'RYLS' },
    fbp: tracking?.fbp,
    fbc: tracking?.fbc,
    clientIp: request.ip,
    userAgent: request.headers['user-agent'],
    retryTransient: true,
  }).then((results) => {
    for (const result of results) {
      if (!result.accepted) request.log.warn({ eventId, pixelId: result.pixelId }, 'RYLS Meta Lead delivery failed');
    }
  }).catch(() => request.log.warn({ eventId }, 'RYLS Meta Lead delivery failed'));

  return { eventId, pixelIds };
}
