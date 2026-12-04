import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { createServer } from 'vite';

const vite = await createServer({ server: { middlewareMode: true }, appType: 'custom' });
const [{ renderCompanies }, { renderCompanyPanelPreview }, exporters, router] = await Promise.all([
  vite.ssrLoadModule('/src/modules/companies-view.ts'),
  vite.ssrLoadModule('/src/modules/company-panel-view.ts'),
  vite.ssrLoadModule('/src/modules/company-panel-export.ts'),
  vite.ssrLoadModule('/src/modules/router.ts'),
]);

after(async () => {
  await vite.close();
});

const panel = {
  companyId: '1234',
  companyName: 'Empresa Ejemplo',
  status: 'active',
  createdAt: Date.parse('2026-01-01T10:00:00Z'),
  primaryAdmin: {
    uid: 'user-1',
    name: 'Usuario Ejemplo',
    email: 'admin@example.com',
    department: 'Operaciones',
    role: 'admin',
    active: true,
  },
  metrics: {
    tickets: 12,
    openTickets: 4,
    activeUsers: 7,
    assets: 9,
    assignedAssets: 6,
    contracts: 5,
    errorReports: 1,
  },
  ticketStatuses: { abierto: 4, progreso: 0, revision: 0, resuelto: 8, anulado: 0 },
  tickets: [{
    id: 'ticket-1',
    ticketNumber: 23,
    title: 'No funciona <impresora>',
    status: 'abierto',
    priority: 'alta',
    createdBy: 'user-1',
    createdByName: 'Usuario Ejemplo',
    assignedTo: null,
    assignedToIds: [],
    assignedTeamIds: [],
    category: 'Hardware',
    createdAt: Date.parse('2026-12-01T10:00:00Z'),
  }],
  myTickets: [{
    id: 'ticket-1',
    ticketNumber: 23,
    title: 'No funciona <impresora>',
    status: 'abierto',
    priority: 'alta',
    createdBy: 'user-1',
    createdByName: 'Usuario Ejemplo',
    assignedTo: null,
    assignedToIds: [],
    assignedTeamIds: [],
    category: 'Hardware',
    createdAt: Date.parse('2026-12-01T10:00:00Z'),
  }],
  users: [{
    uid: 'user-1',
    name: 'Usuario Ejemplo',
    email: 'admin@example.com',
    department: 'Operaciones',
    role: 'admin',
    active: true,
  }],
  settings: {
    ticketCategories: [],
    ticketTeams: [],
    ticketRouting: [],
    departments: [],
    notificationSettings: null,
  },
  assets: [],
  contracts: [],
  notifications: [],
  errorReports: [],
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
  const hash = router.companyPanelHref('1234', 'users');

  assert.equal(router.routeFromHash(hash), 'company-panel');
  assert.equal(router.companyIdFromHash(hash), '1234');
  assert.equal(router.companyPanelModuleFromHash(hash), 'users');
  assert.equal(router.companyPanelHref(router.companyIdFromHash(hash), router.companyPanelModuleFromHash(hash)), hash);
  assert.equal(router.routeHref('companies'), '#/platform/companies');
});

test('company panel preview clearly identifies tenant and return path in read-only mode', () => {
  const markup = renderCompanyPanelPreview(panel, '1234', 'overview', false, '', 'Plataforma');

  assert.match(markup, /Estás viendo los módulos de Empresa Ejemplo/);
  assert.match(markup, /MODO DE INSPECCIÓN · SOLO LECTURA/);
  assert.match(markup, /Volver al panel global/);
  assert.match(markup, /Todos los tickets/);
  assert.match(markup, /Usuarios/);
  assert.match(markup, /Inventario/);
  assert.match(markup, /Contratos de equipos/);
  assert.match(markup, /Tickets activos<\/span><strong>4<\/strong>/);
  assert.match(markup, /Código de empresa<\/span><strong>1234<\/strong>/);
  assert.match(markup, /No funciona &lt;impresora&gt;/);
  assert.doesNotMatch(markup, /No funciona <impresora>/);
  assert.doesNotMatch(markup, /Buscar solicitudes/);
  assert.doesNotMatch(markup, /data-action="(?!signout)/);
});

test('company modules render only the selected tenant snapshot and remain read-only', () => {
  const markup = renderCompanyPanelPreview(panel, '1234', 'users', false, '', 'Plataforma');

  assert.match(markup, /Usuarios/);
  assert.match(markup, /admin@example\.com/);
  assert.match(markup, /Datos aislados de esta empresa/);
  assert.doesNotMatch(markup, /Preparar entrega|Invitar usuario|Nueva solicitud/);
});

test('company panel preview displays load failures without hiding the global return button', () => {
  const markup = renderCompanyPanelPreview(null, '1234', 'overview', false, 'Sin permiso.', 'Plataforma');

  assert.match(markup, /No se pudo cargar el panel\. Sin permiso\./);
  assert.match(markup, /Volver al panel global/);
});

test('inventory and contracts modules offer CSV downloads for the selected company', () => {
  const inventoryMarkup = renderCompanyPanelPreview(panel, '1234', 'inventory', false, '', 'Plataforma');
  const contractsMarkup = renderCompanyPanelPreview(panel, '1234', 'contracts', false, '', 'Plataforma');

  assert.match(inventoryMarkup, /data-action="download-company-inventory"/);
  assert.match(contractsMarkup, /data-action="download-company-contracts"/);
});

test('inventory CSV contains tenant identity and safely escapes spreadsheet formulas', () => {
  const csv = exporters.buildCompanyInventoryCsv('Empresa Ejemplo', '1234', [{
    id: 'asset-1',
    assetTag: 'A-1',
    name: '=2+2',
    categoryName: 'Cómputo',
    manufacturer: 'Marca',
    model: 'Modelo',
    serialNumber: 'SN-1',
    status: 'assigned',
    assignedToName: 'Usuario Ejemplo',
    locationName: 'Oficina',
    purchaseDate: '2026-01-01',
    lastMaintenanceDate: '',
    lastInspectionDate: '',
    notes: 'Con "detalle"',
    specifications: { RAM: '16 GB' },
    archived: false,
    updatedAt: null,
  }]);

  assert.ok(csv.startsWith('\uFEFF'));
  assert.match(csv, /"Empresa","ID de empresa"/);
  assert.match(csv, /"1234"/);
  assert.match(csv, /"'=2\+2"/);
  assert.match(csv, /"Con ""detalle"""/);
  assert.match(csv, /"\{""RAM"":""16 GB""\}"/);
});

test('contracts CSV includes contract details without exporting signature image data', () => {
  const csv = exporters.buildCompanyContractsCsv('Empresa Ejemplo', '1234', [{
    id: 'contract-1',
    contractNumber: 'CT-1',
    assetTag: 'A-1',
    assetName: 'Laptop',
    categoryName: 'Cómputo',
    manufacturer: 'Marca',
    model: 'Modelo',
    serialNumber: 'SN-1',
    specifications: { RAM: '16 GB' },
    recipientName: 'Usuario Ejemplo',
    recipientEmail: 'user@example.com',
    recipientDepartment: 'Operaciones',
    previousRecipientName: '',
    deliveredByName: 'Soporte',
    condition: 'good',
    accessories: 'Cargador\nMouse',
    observations: 'Sin daños',
    clauses: 'Condiciones del contrato',
    recipientSigned: true,
    delivererSigned: false,
    deliveredAt: Date.parse('2026-12-01T10:00:00Z'),
  }]);

  assert.match(csv, /"Número de contrato"/);
  assert.match(csv, /"CT-1"/);
  assert.match(csv, /"Cargador\nMouse"/);
  assert.match(csv, /"Condiciones del contrato"/);
  assert.match(csv, /"Sí","No"/);
  assert.doesNotMatch(csv, /data:image/);
});
