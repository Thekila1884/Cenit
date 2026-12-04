import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  buildPlatformNotificationTestEmail,
  isNotificationTestEvent,
  parseNotificationTestAttachments,
} from '../server/platform-notification-test.js';

test('builds a clearly marked example email for every supported notification event', () => {
  const eventTypes = ['newTicket', 'newComment', 'assignment', 'statusChange', 'errorReport'];
  for (const eventType of eventTypes) {
    assert.equal(isNotificationTestEvent(eventType), true);
    const email = buildPlatformNotificationTestEmail({
      eventType,
      companyName: 'Empresa Demo',
      companyId: '1234',
      recipient: 'platform@example.com',
      applicationOrigin: 'https://cenit.example',
      attachments: [],
    });
    assert.match(email.subject, /^Prueba de notificación Cenit/);
    assert.match(email.text, /No se creó ni modificó ninguna solicitud real/);
    assert.match(email.text, /platform@example\.com/);
    assert.match(email.html, /#\/platform\/companies/);
  }
  assert.equal(isNotificationTestEvent('unknown'), false);
});

test('accepts valid test attachments and enforces the size and file type limits', () => {
  const content = Buffer.from('document content').toString('base64');
  const files = parseNotificationTestAttachments([{
    name: 'contrato.pdf',
    contentType: 'application/pdf',
    size: Buffer.from(content, 'base64').length,
    content,
  }]);
  assert.equal(files[0].filename, 'contrato.pdf');
  assert.equal(files[0].contentType, 'application/pdf');
  assert.equal(files[0].content, content);

  assert.throws(
    () => parseNotificationTestAttachments([{
      name: 'large.pdf',
      contentType: 'application/pdf',
      size: 2 * 1024 * 1024 + 1,
      content: Buffer.alloc(2 * 1024 * 1024 + 1).toString('base64'),
    }]),
    /no pueden superar 2 MiB/,
  );
  assert.throws(
    () => parseNotificationTestAttachments([{
      name: 'script.exe',
      contentType: 'application/x-msdownload',
      size: 1,
      content: Buffer.from('x').toString('base64'),
    }]),
    /nombre, tipo y contenido/,
  );
});
