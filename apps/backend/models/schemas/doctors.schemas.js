const { z } = require('zod');

// The API retains its legacy field names, but the form supplies whole IST hours.
function hour(defaultHour, min, max) {
  return z.string().regex(/^\d{0,2}$/).optional()
    .transform((value) => value ? Number(value) : defaultHour)
    .pipe(z.number().int().min(min).max(max));
}

const bulkSchema = z.object({
  date: z.iso.date(),
  startHourUtc: hour(9, 0, 23),
  endHourUtc: hour(17, 1, 24),
  action: z.enum(['make_available', 'make_busy'])
}).refine(({ startHourUtc, endHourUtc }) => startHourUtc < endHourUtc);

const callStateSchema = z.object({
  state: z.enum(['online', 'offline']),
  statusMessage: z.string().max(180).optional().or(z.literal(''))
});

module.exports = { bulkSchema, callStateSchema };
