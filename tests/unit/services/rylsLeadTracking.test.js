import Fastify from 'fastify';
import { submitRegistrationSchema } from '../../../src/schemas/admin/rylsRegistrationSchemas.js';
import { UserRylsRegistrationController } from '../../../src/controllers/user/rylsRegistrationController.js';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { recordRylsLead } from '../../../src/services/rylsLeadTracking.js';

const mocks = vi.hoisted(() => ({
  createMany: vi.fn(), getSetting: vi.fn(), sendEvent: vi.fn(), captureEvent: vi.fn(),
  getConfiguredPixelIds: vi.fn(), findUnique: vi.fn(),
}));

vi.mock('../../../src/config/database.js', () => ({ default: { rylsLead: { createMany: mocks.createMany }, rylsPayment: { findUnique: mocks.findUnique } } }));
vi.mock('../../../src/services/admin/systemSettingsService.js', () => ({ systemSettingsService: { getSetting: mocks.getSetting } }));
vi.mock('../../../src/integrations/metaCapi.js', () => ({
  sendEvent: mocks.sendEvent, getConfiguredPixelIds: mocks.getConfiguredPixelIds,
}));
vi.mock('../../../src/config/posthog.js', () => ({ captureEvent: mocks.captureEvent }));

vi.mock('../../../src/services/user/rylsRegistrationService.js', () => ({ rylsRegistrationService: {} }));

const form = { registrationId: 1, paymentId: 2, step1: { email: 'Applicant@example.com', fullName: 'Applicant Name', whatsapp: '08123456789' } };
const request = { headers: { 'user-agent': 'Browser' }, log: { warn: vi.fn() } };

describe('recordRylsLead', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.createMany.mockResolvedValue({ count: 1 });
    mocks.findUnique.mockResolvedValue({ registration_id: 1, status: 'paid', transaction: { customer_email: 'applicant@example.com' } });
    mocks.getSetting.mockResolvedValue(null);
    mocks.sendEvent.mockResolvedValue([{ pixelId: 'primary', accepted: true }]);
    mocks.getConfiguredPixelIds.mockReturnValue(['primary']);
  });

  it('shares an opaque event ID across delivery and the browser receipt', async () => {
    const event = await recordRylsLead(form, request);
    expect(event).toEqual({ eventId: expect.any(String), pixelIds: ['primary'] });
    expect(mocks.sendEvent).toHaveBeenCalledWith(expect.objectContaining({ eventName: 'Lead', eventId: event.eventId }));
    expect(mocks.captureEvent).toHaveBeenCalledWith(null, 'ryls.lead_created', expect.objectContaining({ lead_id: event.eventId }), request);
  });

  it('tracks the prospect internally with Meta disabled', async () => {
    mocks.getSetting.mockResolvedValue({ leadEnabled: false });
    expect(await recordRylsLead(form, request)).toBeUndefined();
    expect(mocks.captureEvent).toHaveBeenCalledOnce();
    expect(mocks.sendEvent).not.toHaveBeenCalled();
  });

  it('still allows browser tracking if CAPI credentials are absent', async () => {
    mocks.getConfiguredPixelIds.mockReturnValue([]);
    expect(await recordRylsLead(form, request)).toEqual({ eventId: expect.any(String), pixelIds: [] });
    expect(mocks.sendEvent).not.toHaveBeenCalled();
  });

  it('records a saved submission without consulting payment status', async () => {
    expect(await recordRylsLead({ ...form, paymentId: undefined }, request))
      .toEqual({ eventId: expect.any(String), pixelIds: ['primary'] });
    expect(mocks.findUnique).not.toHaveBeenCalled();
    expect(mocks.sendEvent).toHaveBeenCalledOnce();
  });

  it('does not track without a saved registration', async () => {
    expect(await recordRylsLead({ ...form, registrationId: undefined }, request)).toBeUndefined();
    expect(mocks.createMany).not.toHaveBeenCalled();
    expect(mocks.sendEvent).not.toHaveBeenCalled();
  });

  it('does not emit conversions again on duplicate submissions', async () => {
    mocks.createMany.mockResolvedValue({ count: 0 });
    expect(await recordRylsLead(form, request)).toBeUndefined();
    expect(mocks.createMany).toHaveBeenCalledOnce();
    expect(mocks.captureEvent).not.toHaveBeenCalled();
    expect(mocks.sendEvent).not.toHaveBeenCalled();
  });
  it('returns the same lead ID through the final-submit response schema only after a successful save', async () => {
    const controller = new UserRylsRegistrationController();
    controller.registrationService = {
      submitRegistration: vi.fn()
        .mockRejectedValueOnce(new Error('Missing required fields'))
        .mockResolvedValueOnce({ registrationId: 1, submissionId: 1 }),
    };
    const app = Fastify();
    app.post('/submit', { schema: submitRegistrationSchema }, controller.submitRegistration);
    const payload = {
      step1: {
        ...form.step1, residence: 'Bandung', nationality: 'Indonesia', institution: 'Test',
        dateOfBirth: '2000-02-12', gender: 'FEMALE', discoverSource: 'FRIENDS',
        scholarshipType: 'FULLY_FUNDED',
      },
      tracking: { utm_source: 'meta' },
    };
    try {
      const failed = await app.inject({ method: 'POST', url: '/submit', payload });
      expect(failed.statusCode).toBe(400);
      expect(mocks.sendEvent).not.toHaveBeenCalled();

      const saved = await app.inject({ method: 'POST', url: '/submit', payload });
      expect(saved.statusCode).toBe(201);
      const { metaLead } = saved.json().data;
      expect(metaLead).toEqual({ eventId: expect.any(String), pixelIds: ['primary'] });
      expect(mocks.sendEvent).toHaveBeenCalledWith(expect.objectContaining({ eventId: metaLead.eventId }));
      expect(mocks.captureEvent).toHaveBeenCalledWith(null, 'ryls.lead_created', expect.objectContaining({ utm_source: 'meta' }), expect.anything());
    } finally {
      await app.close();
    }
  });

});
