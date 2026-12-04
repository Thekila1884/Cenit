import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { test } from 'node:test';
import { getApiHandler } from '../server/api-dispatcher.js';

const routeNames = [
  'admin-mfa',
  'contact-sales',
  'delete-user',
  'error-report-attachments',
  'inventory-attachments',
  'invite-user',
  'platform-companies',
  'platform-error-reports',
  'reactivate-user',
  'send-error-report',
  'send-platform-notification',
  'sync-user-profile',
  'ticket-attachments',
  'update-user-department',
  'users-history',
];

test('dispatches each existing API URL to its code handler', () => {
  routeNames.forEach((routeName) => {
    assert.equal(typeof getApiHandler(`/api/${routeName}`), 'function', routeName);
    assert.equal(typeof getApiHandler(`/api/index?route=${routeName}`), 'function', routeName);
  });
  assert.equal(getApiHandler('/api/contact-sales?route=admin-mfa'), getApiHandler('/api/contact-sales'));
  assert.equal(getApiHandler('/api/index?route=contact-sales&route=admin-mfa'), undefined);
  assert.equal(getApiHandler('/api/not-a-route'), undefined);
  assert.equal(getApiHandler('/api/ticket-attachments/extra'), undefined);
});

test('keeps one Vercel function entrypoint and rewrites every API route to it', async () => {
  const apiFiles = await readdir(new URL('../api/', import.meta.url));
  const config = JSON.parse(await readFile(new URL('../vercel.json', import.meta.url), 'utf8'));

  assert.deepEqual(apiFiles, ['index.js']);
  assert.deepEqual(
    config.rewrites.map(({ source }) => source).sort(),
    routeNames.map((routeName) => `/api/${routeName}`).sort(),
  );
  assert.ok(config.rewrites.every(({ destination }) => destination.startsWith('/api/index?route=')));
});
