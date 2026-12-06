import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  buildNotificationEmail,
  notificationActionUrl,
  prepareNotificationAttachments,
} from '../server/notification-email.js';
import { sendEmail } from '../server/resend.js';
import { ticketDisplayNumber } from '../server/ticket-number.js';

test('ticket emails use the public ticket number instead of the Firebase document id', () => {
  assert.equal(ticketDisplayNumber({ companyCode: 'VSA', ticketNumber: 1 }, 'firebase-id'), 'VSA-000001');
  assert.equal(ticketDisplayNumber({}, 'ticket123456'), 'TK-TICKET');
});

test('builds a branded email with an audience-appropriate action link and escaped details', () => {
  assert.equal(
    notificationActionUrl('https://cenit.example', 'newComment', 'user'),
    'https://cenit.example/#/tickets/mine',
  );
  assert.equal(
    notificationActionUrl('https://cenit.example', 'newComment', 'agent'),
    'https://cenit.example/#/tickets/all',
  );
  assert.equal(
    notificationActionUrl('https://cenit.example', 'errorReport', 'admin'),
    'https://cenit.example/#/admin/error-reports',
  );

  const email = buildNotificationEmail({
    title: 'Solicitud <123>',
    message: 'Actualización de la solicitud.',
    companyName: 'Empresa & Asociados',
    details: [{ label: 'Solicitante', value: '<script>alert(1)</script>' }],
    actionUrl: 'https://cenit.example/#/tickets/all',
    actionLabel: 'Ver en Cenit',
  });

  assert.match(email.html, /Cenit/);
  assert.match(email.html, /href="https:\/\/cenit\.example\/#\/tickets\/all"/);
  assert.match(email.html, /Solicitud &lt;123&gt;/);
  assert.match(email.html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.doesNotMatch(email.html, /<script>alert/);
  assert.match(email.text, /Solicitante: <script>alert\(1\)<\/script>/);
});

test('downloads only expected ticket attachments and skips files exceeding the email size budget', async () => {
  const downloadedPaths = [];
  const storage = {
    async download(path) {
      downloadedPaths.push(path);
      return { data: new Blob(['evidence']), error: null };
    },
  };
  const expectedPaths = [
    'ticket-attachments/1234/ticket-1/user-1/comment-1-0',
    'ticket-attachments/1234/ticket-1/user-1/comment-1-1',
  ];
  const result = await prepareNotificationAttachments(storage, [
    {
      path: expectedPaths[0],
      name: 'evidence.txt',
      contentType: 'text/plain',
      size: 8,
    },
    {
      path: expectedPaths[1],
      name: 'large video.mp4',
      contentType: 'video/mp4',
      size: 11 * 1024 * 1024,
    },
  ], expectedPaths);

  assert.deepEqual(downloadedPaths, [expectedPaths[0]]);
  assert.deepEqual(result.attachments, [{
    filename: 'evidence.txt',
    contentType: 'text/plain',
    content: Buffer.from('evidence').toString('base64'),
    size: 8,
  }]);
  assert.deepEqual(result.skippedAttachments, ['large video.mp4']);
});

test('rejects attachment metadata that points outside the current comment', async () => {
  await assert.rejects(
    prepareNotificationAttachments(
      { download: async () => ({ data: new Blob(['x']), error: null }) },
      [{
        path: 'ticket-attachments/other-company/ticket-1/user-1/comment-1-0',
        name: 'evidence.txt',
        contentType: 'text/plain',
        size: 1,
      }],
      ['ticket-attachments/1234/ticket-1/user-1/comment-1-0'],
    ),
    /datos de un adjunto/,
  );
});

test('sends branded HTML and base64 files through the Resend API', async () => {
  const previousFetch = globalThis.fetch;
  const previousApiKey = process.env.RESEND_API_KEY;
  let requestBody;
  process.env.RESEND_API_KEY = 'test-key';
  globalThis.fetch = async (_url, options) => {
    requestBody = JSON.parse(options.body);
    return { ok: true };
  };
  try {
    await sendEmail(
      'person@example.com',
      'Nueva solicitud',
      'Se creó una solicitud.',
      undefined,
      'test-idempotency-key',
      {
        actionUrl: 'https://cenit.example/#/tickets/all',
        actionLabel: 'Ver en Cenit',
        attachments: [{
          filename: 'evidence.txt',
          contentType: 'text/plain',
          content: Buffer.from('file content').toString('base64'),
        }],
      },
    );
  } finally {
    globalThis.fetch = previousFetch;
    if (previousApiKey === undefined) delete process.env.RESEND_API_KEY;
    else process.env.RESEND_API_KEY = previousApiKey;
  }

  assert.match(requestBody.html, /Cenit/);
  assert.match(requestBody.html, /Ver en Cenit/);
  assert.deepEqual(requestBody.attachments, [{
    filename: 'evidence.txt',
    content: Buffer.from('file content').toString('base64'),
    content_type: 'text/plain',
  }]);
});
