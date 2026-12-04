import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { createServer } from 'vite';

const vite = await createServer({ server: { middlewareMode: true }, appType: 'custom' });
const [
  { renderNotifications },
  { renderErrorReportDialog },
  { formatConsoleError },
] = await Promise.all([
  vite.ssrLoadModule('/src/modules/notifications-view.ts'),
  vite.ssrLoadModule('/src/modules/reports-view.ts'),
  vite.ssrLoadModule('/src/modules/console-error-capture.ts'),
]);

after(async () => {
  await vite.close();
});

test('notifications offer a view action for tickets and error reports', () => {
  const notifications = [
    {
      id: 'notice-ticket',
      companyId: '1234',
      eventType: 'newTicket',
      title: 'Nueva solicitud',
      message: 'Se creó una solicitud.',
      relatedRecordId: 'ticket-1',
      read: false,
      createdAt: null,
    },
    {
      id: 'notice-report',
      companyId: '1234',
      eventType: 'errorReport',
      title: 'Nuevo reporte de error',
      message: 'Se recibió un reporte.',
      relatedRecordId: 'report-1',
      read: true,
      createdAt: null,
    },
  ];
  const markup = renderNotifications(notifications, '', () => 'Ahora');

  assert.equal((markup.match(/data-action="view-notification"/g) ?? []).length, 2);
  assert.match(markup, /data-id="notice-ticket">Ver/);
  assert.match(markup, /data-id="notice-report">Ver/);
  assert.match(markup, /data-action="mark-notification-read"/);
});

test('error report form previews captured console errors and allows including them', () => {
  const markup = renderErrorReportDialog(
    'user@example.com',
    '#/notifications',
    '1234',
    true,
    true,
    ['FirebaseError: permission-denied <details>'],
  );

  assert.match(markup, /Se detectaron errores de consola/);
  assert.match(markup, /&lt;details&gt;/);
  assert.match(markup, /name="includeConsoleErrors" type="checkbox" checked/);
  assert.match(markup, /name="consoleErrors"/);
});

test('console error text keeps diagnostic codes and redacts credentials', () => {
  const diagnostic = formatConsoleError([
    'Firestore rejected:',
    { name: 'FirebaseError', code: 'permission-denied' },
    'Bearer private-value token=private-token',
  ]);

  assert.match(diagnostic, /permission-denied/);
  assert.match(diagnostic, /Bearer \[redactado\]/);
  assert.match(diagnostic, /token=\[redactado\]/);
  assert.doesNotMatch(diagnostic, /private-value|private-token/);
});
