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
    collection(name) {
      return {
        where(field, operator, value) {
          assert.equal(operator, '==');
          return {
            async get() {
              const prefix = `${name}/`;
              const docs = [...documents.entries()]
                .filter(([path, data]) => path.startsWith(prefix)
                  && path.slice(prefix.length).indexOf('/') < 0
                  && data?.[field] === value)
                .map(([path, data]) => ({
                  id: path.slice(prefix.length),
                  data: () => data,
                }));
              return { docs };
            },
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
        events: {
          newTicket: true,
          newComment: true,
          assignment: true,
          statusChange: true,
          errorReport: true,
        },
        channels: { inApp: true, email: true },
        userIds: ['user-1'],
        emails: ['extra@example.com'],
      },
    },
    'users/user-1': {
      uid: 'user-1',
      active: true,
      companyId: '1234',
      role: 'agent',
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

test('applies separate role preferences and limits user notices to their own ticket', async () => {
  process.env.RESEND_API_KEY = 'test-key';
  const enabledEvents = {
    newTicket: true,
    newComment: true,
    assignment: true,
    statusChange: true,
    errorReport: true,
  };
  const disabledEvents = Object.fromEntries(Object.keys(enabledEvents).map((key) => [key, false]));
  const services = createServices({
    'companyNotificationSettings/1234': {
      settings: {
        roles: {
          admin: { events: enabledEvents, channels: { email: true, inApp: true } },
          agent: { events: enabledEvents, channels: { email: false, inApp: true } },
          user: {
            events: { ...disabledEvents, newComment: true },
            channels: { email: true, inApp: true },
          },
        },
        additionalRecipients: {
          events: disabledEvents,
          channels: { email: false, inApp: false },
          userIds: [],
          emails: [],
        },
      },
    },
    'users/admin-1': {
      uid: 'admin-1',
      active: true,
      companyId: '1234',
      role: 'admin',
      email: 'admin@example.com',
    },
    'users/agent-1': {
      uid: 'agent-1',
      active: true,
      companyId: '1234',
      role: 'agent',
      email: 'agent@example.com',
    },
    'users/user-owner': {
      uid: 'user-owner',
      active: true,
      companyId: '1234',
      role: 'user',
      email: 'owner@example.com',
    },
    'users/user-other': {
      uid: 'user-other',
      active: true,
      companyId: '1234',
      role: 'user',
      email: 'other@example.com',
    },
  });
  const requests = [];
  globalThis.fetch = async (url, options) => {
    requests.push({ url, options });
    return { ok: true };
  };

  const delivery = await notifyCompanyRecipients(services, {
    ...event,
    eventType: 'newComment',
    eventId: 'comment-1',
    ticketOwnerUid: 'user-owner',
    applicationOrigin: 'https://cenit.example',
    companyName: 'Acme Support',
    emailDetails: [{ label: 'Prioridad', value: 'Alta' }],
    emailAttachments: [{
      filename: 'evidence.txt',
      contentType: 'text/plain',
      content: Buffer.from('evidence').toString('base64'),
      size: 8,
    }],
  });

  assert.deepEqual(delivery, { emailCount: 2, inAppCount: 3 });
  assert.equal(requests.length, 2);
  assert.deepEqual(
    requests.map(({ options }) => JSON.parse(options.body).to[0]).sort(),
    ['admin@example.com', 'owner@example.com'],
  );
  const emailsByRecipient = new Map(requests.map(({ options }) => {
    const body = JSON.parse(options.body);
    return [body.to[0], body];
  }));
  assert.match(emailsByRecipient.get('admin@example.com').html, /#\/tickets\/all/);
  assert.match(emailsByRecipient.get('owner@example.com').html, /#\/tickets\/mine/);
  assert.match(emailsByRecipient.get('admin@example.com').html, /Prioridad/);
  assert.deepEqual(emailsByRecipient.get('owner@example.com').attachments, [{
    filename: 'evidence.txt',
    content: Buffer.from('evidence').toString('base64'),
    content_type: 'text/plain',
  }]);
  const noticePaths = [...services.documents.keys()].filter((path) => path.includes('/notifications/'));
  assert.equal(noticePaths.length, 3);
  assert.ok(noticePaths.some((path) => path.startsWith('users/admin-1/')));
  assert.ok(noticePaths.some((path) => path.startsWith('users/agent-1/')));
  assert.ok(noticePaths.some((path) => path.startsWith('users/user-owner/')));
  assert.ok(noticePaths.every((path) => !path.startsWith('users/user-other/')));
});

test('does not deliver events disabled in company settings', async () => {
  const services = createServices({
    'companyNotificationSettings/1234': {
      settings: {
        events: {
          newTicket: false,
          newComment: false,
          assignment: false,
          statusChange: false,
          errorReport: false,
        },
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
