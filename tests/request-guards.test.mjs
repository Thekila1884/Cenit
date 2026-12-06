import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isRateLimited } from '../server/request-guards.js';

test('authenticated rate limits are isolated per user instead of shared by IP', () => {
  const request = { headers: { 'x-forwarded-for': '192.0.2.1' } };
  const route = `users-history-${crypto.randomUUID()}`;

  assert.equal(isRateLimited(request, route, 'admin-one'), false);
  assert.equal(isRateLimited(request, route, 'admin-two'), false);
  assert.equal(isRateLimited(request, route, 'admin-one'), true);
});
