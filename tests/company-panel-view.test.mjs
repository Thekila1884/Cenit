import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { createServer } from 'vite';

const vite = await createServer({ server: { middlewareMode: true }, appType: 'custom' });
const [{ renderCompanies }, { renderCompanyPanelPreview }, router] = await Promise.all([
  vite.ssrLoadModule('/src/modules/companies-view.ts'),
  vite.ssrLoadModule('/src/modules/company-panel-view.ts'),
  vite.ssrLoadModule('/src/modules/router.ts'),
]);

after(async () => {
  await vite.close();
});

const panel = {
  companyId: '1234',
  companyName: 'Empresa Ejemplo',
  status: 'active',
  metrics: {
    tickets: 12,
    openTickets: 4,
    activeUsers: 7,
    assets: 9,
    assignedAssets: 6,
    contracts: 5,
  },
  recentTickets: [{
    id: 'ticket-1',
    ticketNumber: 23,
    title: 'No funciona <impresora>',
    status: 'abierto',
    priority: 'alta',
    createdByName: 'Usuario Ejemplo',
    createdAt: Date.parse('2026-12-01T10:00:00Z'),
  }],
};

test('company management offers a panel preview for each listed company', () => {
  const markup = renderCompanies([{
    companyId: '1234',
    name: 'Empresa Ejemplo',
    status: 'active',
    createdAt: null,
  }]);

  assert.match(markup, /data-action="view-company-panel" data-id="1234">Ver panel/);
});

test('company panel route preserves the selected company ID from the hash', () => {
  const hash = `${router.routeHref('company-panel')}?company=1234`;

  assert.equal(router.routeFromHash(hash), 'company-panel');
  assert.equal(router.companyIdFromHash(hash), '1234');
  assert.equal(router.routeHref('companies'), '#/platform/companies');
});

test('company panel preview clearly identifies tenant and return path in read-only mode', () => {
  const markup = renderCompanyPanelPreview(panel, '1234', false, '');

  assert.match(markup, /Estás dentro de la vista de Empresa Ejemplo/);
  assert.match(markup, /MODO DE INSPECCIÓN · SOLO LECTURA/);
  assert.match(markup, /Volver al panel global/);
  assert.match(markup, /Tickets activos<\/span><strong>4<\/strong>/);
  assert.match(markup, /No funciona &lt;impresora&gt;/);
  assert.doesNotMatch(markup, /No funciona <impresora>/);
});

test('company panel preview displays load failures without hiding the global return button', () => {
  const markup = renderCompanyPanelPreview(null, '1234', false, 'Sin permiso.');

  assert.match(markup, /No se pudo cargar el panel\. Sin permiso\./);
  assert.match(markup, /Volver al panel global/);
});
