import assert from 'node:assert/strict';
import { test } from 'node:test';
import { errorReportAttachmentAccess } from '../server/error-report-attachments.js';

test('admins retain download access to attachments on their own reports', () => {
  assert.equal(errorReportAttachmentAccess('admin', true), 'admin');
  assert.equal(errorReportAttachmentAccess('admin', false), 'admin');
});

test('non-admin reporters can access their report attachments only', () => {
  assert.equal(errorReportAttachmentAccess('agent', true), 'reporter');
  assert.equal(errorReportAttachmentAccess('user', true), 'reporter');
  assert.equal(errorReportAttachmentAccess('agent', false), null);
});
