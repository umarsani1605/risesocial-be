import { beforeEach, describe, expect, it, vi } from 'vitest';
import { recordRylsLead } from '../../../src/services/rylsLeadTracking.js';

const mocks = vi.hoisted(() => ({
  createMany: vi.fn(), getSetting: vi.fn(), sendEvent: vi.fn(), captureEvent: vi.fn(),
  getConfiguredPixelIds: vi.fn(),
}));

vi.mock('../../../src/config/database.js', () => ({ default: { rylsLead: { createMany: mocks.createMany } } }));
vi.mock('../../../src/services/admin/systemSettingsService.js', () => ({ systemSettingsService: { getSetting: mocks.getSetting } }));
vi.mock('../../../src/integrations/metaCapi.js', () => ({
  sendEvent: mocks.sendEvent, getConfiguredPixelIds: mocks.getConfiguredPixelIds,
}));
vi.mock('../../../src/config/posthog.js', () => ({ captureEvent: mocks.captureEvent }));

const form = { draftId: 1, email: 'Applicant@example.com', step: 2, formData: { step1: { fullName: 'Applicant Name', whatsapp: '08123456789' } } };
const request = { headers: { 'user-agent': 'Browser' }, log: { warn: vi.fn() } };

describe('recordRylsLead', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.createMany.mockResolvedValue({ count: 1 });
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

  it('does not emit conversions again on duplicate saves or later steps', async () => {
    mocks.createMany.mockResolvedValue({ count: 0 });
    expect(await recordRylsLead(form, request)).toBeUndefined();
    expect(await recordRylsLead({ ...form, step: 3 }, request)).toBeUndefined();
    expect(mocks.createMany).toHaveBeenCalledOnce();
    expect(mocks.captureEvent).not.toHaveBeenCalled();
    expect(mocks.sendEvent).not.toHaveBeenCalled();
  });
});
