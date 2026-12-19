jest.mock('../apps/backend/services/logger.service', () => ({
  logger: { error: jest.fn() }
}));

const { errorHandler } = require('../apps/backend/middleware/errors');
const { logger } = require('../apps/backend/services/logger.service');

function respond(err, isApi = true) {
  const req = { isApi, requestId: 'test-request', originalUrl: '/api/auth/login', method: 'POST' };
  const res = { status: jest.fn().mockReturnThis(), json: jest.fn(), send: jest.fn() };
  errorHandler(err, req, res, jest.fn());
  return res;
}

test('API 5xx responses hide internal messages and codes', () => {
  const res = respond(Object.assign(new Error('database tenant not found'), { code: 'P1001' }));
  expect(res.status).toHaveBeenCalledWith(500);
  expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
    error: 'Service temporarily unavailable. Please try again later.',
    code: 'INTERNAL_ERROR',
    requestId: 'test-request'
  }));
  expect(logger.error).toHaveBeenCalledWith('request.error', expect.objectContaining({
    message: 'database tenant not found'
  }));
});

test('API client errors retain their message and code', () => {
  const res = respond(Object.assign(new Error('Invalid input'), { status: 400, code: 'BAD_INPUT' }));
  expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ error: 'Invalid input', code: 'BAD_INPUT' }));
});

test('HTML server errors hide internal messages', () => {
  const res = respond(new Error('database tenant not found'), false);
  expect(res.send).toHaveBeenCalledWith('Unexpected error');
});
