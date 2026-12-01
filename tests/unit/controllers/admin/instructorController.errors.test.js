import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../../src/services/shared/instructorService.js', () => ({
  instructorService: {
    createInstructor: vi.fn(),
    updateInstructor: vi.fn(),
  },
}));

const { adminInstructorController: controller } = await import('../../../../src/controllers/admin/instructorController.js');
const { instructorService } = await import('../../../../src/services/shared/instructorService.js');

function makeReply() {
  const reply = { send: vi.fn(() => reply), status: vi.fn(() => reply) };
  return reply;
}

describe('AdminInstructorController — errors reach the global errorHandler', () => {
  beforeEach(() => vi.clearAllMocks());

  it('rethrows service failures instead of replying HTTP 200 with success:false', async () => {
    const failure = new Error('db down');
    instructorService.createInstructor.mockRejectedValue(failure);
    const reply = makeReply();

    await expect(controller.createInstructor({ body: {} }, reply)).rejects.toBe(failure);
    expect(reply.send).not.toHaveBeenCalled();
  });

  it('replies 404 with a real HTTP status when the instructor is missing', async () => {
    instructorService.updateInstructor.mockResolvedValue(null);
    const reply = makeReply();

    await controller.updateInstructor({ params: { id: '9' }, body: {} }, reply);

    expect(reply.status).toHaveBeenCalledWith(404);
    expect(reply.send).toHaveBeenCalledWith(expect.objectContaining({ success: false }));
  });
});
