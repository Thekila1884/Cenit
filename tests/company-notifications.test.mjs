import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { notifyCompanyRecipients } from '../server/company-notifications.js';

const originalFetch = globalThis.fetch;
const originalApiKey = process.env.RESEND_API_KEY;
const originalSender = process.env.RESEND_FROM_EMAIL;

afterEach(() => {
  globalThis.fetch = originalFetch;
  if (originalApiKey === undefined) delete process.env.RESEND_API_KEY;
  else process.env.RESEND_API_KEY = originalApiKey;
  if (originalSender === undefined) delete process.env.RESEND_FROM_EMAIL;
  else process.env.RESEND_FROM_EMAIL = originalSender;
});

function createServices(config) {
  const documents = new Map(Object.entries(config));
  const db = {
    doc(path) {
      return {
        id: path.split('/').at(-1),
        path,
        async get() {
          const value = documents.get(path);
          return {
            exists: value !== undefined,
            id: path.split('/').at(-1),
            data: () => value,
            get: (field) => value?.[field],
          };
        },
      };
    },
    async runTransaction(callback) {
      return callback({
        async get(reference) {
          const value = documents.get(reference.path);
          return { exists: value !== undefined };
        },
        create(reference, value) {
          documents.set(reference.path, value);
        },
      });
    },
  };
  return {
    db,
    FieldValue: { serverTimestamp: () => 'server-timestamp' },
    documents,
  };
}

const event = {
  companyId: '1234',
  eventType: 'newTicket',
  eventId: 'ticket-1',
  title: 'Nueva solicitud',
  message: 'Se creó una solicitud.',
  relatedRecordId: 'ticket-1',
};

test('sends configured mail through Resend and creates private, deduplicated notices', async () => {
  process.env.RESEND_API_KEY = 'test-key';
  process.env.RESEND_FROM_EMAIL = 'Cenit <soporte@example.com>';
  const services = createServices({
    'companyNotificationSettings/1234': {
      settings: {
        events: { newTicket: true },
        channels: { inApp: true, email: true },
        userIds: ['user-1'],
        emails: ['extra@example.com'],
      },
    },
    'users/user-1': {
      active: true,
      companyId: '1234',
      email: 'user@example.com',
    },
  });
  const requests = [];
  globalThis.fetch = async (url, options) => {
    requests.push({ url, options });
    return { ok: true };
  };

  const first = await notifyCompanyRecipients(services, event);
  const second = await notifyCompanyRecipients(services, event);

  assert.deepEqual(first, { emailCount: 2, inAppCount: 1 });
  assert.deepEqual(second, { emailCount: 2, inAppCount: 0 });
  assert.equal(services.documents.size, 3);
  assert.equal(requests.length, 4);
  assert.ok(requests.every(({ url }) => url === 'https://api.resend.com/emails'));
  assert.equal(
    requests[0].options.headers['Idempotency-Key'],
    requests[2].options.headers['Idempotency-Key'],
  );
});

test('does not deliver events disabled in company settings', async () => {
  const services = createServices({
    'companyNotificationSettings/1234': {
      settings: {
        events: { newTicket: false },
        channels: { inApp: true, email: true },
        userIds: [],
        emails: [],
      },
    },
  });
  let requestCount = 0;
  globalThis.fetch = async () => {
    requestCount += 1;
    return { ok: true };
  };

  assert.deepEqual(await notifyCompanyRecipients(services, event), { emailCount: 0, inAppCount: 0 });
  assert.equal(requestCount, 0);
});
