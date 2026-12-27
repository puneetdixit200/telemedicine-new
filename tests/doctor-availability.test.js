jest.mock('../apps/backend/models/db', () => ({
  prisma: {
    slot: { createMany: jest.fn(), updateMany: jest.fn(), findMany: jest.fn() },
    user: { findUnique: jest.fn() },
    $transaction: jest.fn()
  }
}));
jest.mock('../apps/backend/services/presence.service', () => ({}));
jest.mock('../apps/backend/services/doctor-trust.service', () => ({}));

const { prisma } = require('../apps/backend/models/db');
const { doctorsController } = require('../apps/backend/controllers/doctors.controller');

const range = { date: '2031-01-02', startHourUtc: '9', endHourUtc: '10', action: 'make_available' };
async function submit(body) {
  const res = { status: jest.fn().mockReturnThis(), json: jest.fn(), render: jest.fn() };
  const next = jest.fn();
  await doctorsController.bulkUpdateSlots({ user: { id: 'doctor' }, body }, res, next);
  expect(next).not.toHaveBeenCalled();
  return res;
}

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(Date, 'now').mockReturnValue(Date.parse('2031-01-01T00:00:00Z'));
  prisma.slot.createMany.mockReturnValue('insert');
  prisma.slot.updateMany.mockReturnValue('update');
  prisma.$transaction.mockResolvedValue([{ count: 2 }, { count: 3 }]);
});
afterEach(() => jest.restoreAllMocks());

test.each([['make_available', 'available'], ['make_busy', 'busy']])(
  '%s guards booked rows within the transaction and preserves linked appointments',
  async (action, status) => {
    const res = await submit({ ...range, action });
    const times = ['03:30', '03:45', '04:00', '04:15'].map(t => new Date('2031-01-02T' + t + ':00Z'));
    expect(prisma.slot.createMany).toHaveBeenCalledWith({
      data: times.map(startAt => ({ doctorId: 'doctor', startAt, status })), skipDuplicates: true
    });
    expect(prisma.slot.updateMany).toHaveBeenCalledWith({
      where: { doctorId: 'doctor', startAt: { in: times }, status: { in: ['available', 'busy'] }, appointment: null },
      data: { status }
    });
    expect(prisma.$transaction).toHaveBeenCalledWith(['insert', 'update']);
    expect(res.render).toHaveBeenCalledWith('doctor-slots', expect.objectContaining({
      message: expect.stringContaining('Booked slots were preserved')
    }));
  }
);

test.each([
  { date: '2031-02-29' }, { date: '2031-02-30' }, { date: '2031-01-01T01:00' },
  { date: '2030-12-31' }, { startHourUtc: '-1' }, { endHourUtc: '25' },
  { startHourUtc: '9.5' }, { endHourUtc: 'Infinity' }, { endHourUtc: '9' }, { endHourUtc: '8' }
])('rejects invalid or past ranges before writing %j', async patch => {
  const res = await submit({ ...range, ...patch });
  expect(res.status).toHaveBeenCalledWith(400);
  expect(prisma.$transaction).not.toHaveBeenCalled();
});

test('skips elapsed intervals today and preserves default working hours', async () => {
  Date.now.mockReturnValue(Date.parse('2031-01-02T03:45:00Z'));
  await submit({ date: range.date, action: range.action, startHourUtc: '', endHourUtc: '' });
  const { data } = prisma.slot.createMany.mock.calls[0][0];
  expect(data).toHaveLength(30);
  expect(data[0].startAt.toISOString()).toBe('2031-01-02T04:00:00.000Z');
  expect(data.at(-1).startAt.toISOString()).toBe('2031-01-02T11:15:00.000Z');
});

test('accepts midnight and converts from IST to the previous UTC date', async () => {
  await submit({ ...range, startHourUtc: '0', endHourUtc: '1' });
  const { data } = prisma.slot.createMany.mock.calls[0][0];
  expect(data).toHaveLength(4);
  expect(data[0].startAt.toISOString()).toBe('2031-01-01T18:30:00.000Z');
});

test.each(['make_busy', 'make_available'])('a booking claimed before the %s update stays linked', async action => {
  const slot = { status: 'available', appointment: null };
  prisma.slot.updateMany.mockImplementationOnce(({ where, data }) => () => {
    if (!where.status.in.includes(slot.status) || slot.appointment !== where.appointment) return { count: 0 };
    Object.assign(slot, data);
    return { count: 1 };
  });
  prisma.$transaction.mockImplementationOnce(async ([, update]) => {
    // Model the patient winning the row lock between insert and guarded update.
    Object.assign(slot, { status: 'booked', appointment: 'patient-appointment' });
    return [{ count: 0 }, update()];
  });
  await submit({ ...range, action });
  expect(slot).toEqual({ status: 'booked', appointment: 'patient-appointment' });
});
