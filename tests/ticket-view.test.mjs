import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { createServer } from 'vite';

const vite = await createServer({ server: { middlewareMode: true }, appType: 'custom' });
const [
  { renderTicketAssetSearchResults, renderTicketCancellationDialog, renderTicketDetailDialog, renderTicketRows },
  { renderInventoryArchiveDialog, renderInventoryDetailDialog, renderInventoryPage, renderInventoryRestoreDialog },
  { companyTicketCode, ticketDisplayNumber },
] = await Promise.all([
  vite.ssrLoadModule('/src/modules/ticket-view.ts'),
  vite.ssrLoadModule('/src/modules/inventory-view.ts'),
  vite.ssrLoadModule('/src/modules/ticket-number.ts'),
]);

after(async () => {
  await vite.close();
});

const ticket = {
  id: 'ticket123456',
  companyId: 'company',
  title: 'Test request',
  description: 'Details',
  category: 'Support',
  categoryType: 'Hardware',
  issue: 'Monitor',
  priority: 'media',
  status: 'abierto',
  createdBy: 'requester',
  createdByName: 'Requester',
  assignedTo: 'agent',
  assignedToIds: ['agent'],
  assignedTeamIds: ['team'],
  linkedAssetId: 'asset-1',
  createdAt: null,
  dueDate: '',
  updatedAt: null,
  closedAt: null,
};

const options = {
  isStaff: true,
  isAdmin: true,
  users: [
    { uid: 'requester', name: 'Requester', email: 'requester@example.com', role: 'user', active: true },
    { uid: 'agent', name: 'Agent', email: 'agent@example.com', role: 'agent', active: true, department: 'Support' },
  ],
  teams: [{ id: 'team', name: 'Support Team', memberIds: ['agent'] }],
  assets: [{
    id: 'asset-1',
    assetTag: 'IT-A1B2C3D4',
    name: 'Laptop',
    categoryName: 'Portátil',
    serialNumber: 'SN-123',
    manufacturer: 'Example',
    model: 'Model 1',
  }],
  linkedAssetId: 'asset-1',
  linkedAssetLoadError: '',
  currentUserId: 'agent',
  currentUserEmail: 'agent@example.com',
  isLate: () => false,
  formatDate: () => '—',
};

test('staff can edit ticket status and gets checkbox assignment controls', () => {
  const markup = renderTicketDetailDialog(ticket, [], options, true);

  assert.match(markup, /data-ticket-field="status"/);
  assert.match(markup, /ticket-requester-line[\s\S]*ticket-cancel-button/);
  assert.match(markup, /type="checkbox" data-ticket-team-ids[^>]*checked/);
  assert.match(markup, /type="checkbox" data-ticket-assignee-ids[^>]*checked/);
  assert.match(markup, /data-action="save-ticket-assignment"/);
  assert.match(markup, /data-ticket-asset-search/);
  assert.match(markup, /data-action="save-ticket-asset-link"/);
  assert.match(markup, /IT-A1B2C3D4/);
});

test('requesters see ticket status and assignments as read-only', () => {
  const markup = renderTicketDetailDialog(
    ticket,
    [],
    { ...options, isStaff: false, isAdmin: false, currentUserId: 'requester' },
    true,
  );

  assert.match(markup, /class="badge status-abierto"/);
  assert.match(markup, /mailto:requester@example\.com/);
  assert.doesNotMatch(markup, /data-ticket-field="(?:status|priority)"/);
  assert.doesNotMatch(markup, /data-ticket-(?:team|assignee)-ids/);
  assert.doesNotMatch(markup, /data-ticket-asset-search/);
  assert.match(markup, /Laptop/);
});

test('agents can edit ticket status but cannot change assignment', () => {
  const markup = renderTicketDetailDialog(ticket, [], { ...options, isAdmin: false }, true);

  assert.match(markup, /data-ticket-field="status"/);
  assert.doesNotMatch(markup, /data-ticket-(?:team|assignee)-ids/);
});

test('cancelled tickets are terminal and display the cancellation audit', () => {
  const cancelledTicket = {
    ...ticket,
    status: 'anulado',
    cancelledByName: 'Agent',
    cancellationReason: 'Solicitud duplicada',
  };
  const markup = renderTicketDetailDialog(cancelledTicket, [], options, true);

  assert.match(markup, /Tiquete anulado por Agent/);
  assert.match(markup, /Solicitud duplicada/);
  assert.match(markup, /La conversación está cerrada/);
  assert.doesNotMatch(markup, /data-ticket-field=/);
  assert.doesNotMatch(markup, /data-action="cancel-ticket"/);
  assert.doesNotMatch(markup, /id="comment-form"/);
  assert.match(renderTicketCancellationDialog(ticket), /name="reason"[^>]*required/);
});

test('equipment expediente lists linked tickets with an action to open each one', () => {
  const asset = {
    id: 'asset-1',
    assetTag: 'IT-A1B2C3D4',
    name: 'Laptop',
    categoryId: 'category-1',
    categoryName: 'Portátil',
    manufacturer: 'Example',
    model: 'Model 1',
    serialNumber: 'SN-123',
    status: 'available',
    assignedToUid: null,
    assignedToName: null,
    locationId: '',
    locationName: '',
    purchaseDate: '',
    lastMaintenanceDate: '',
    lastInspectionDate: '',
    notes: '',
    specifications: {},
    createdByUid: 'agent',
    createdByName: 'Agent',
    createdAt: null,
    updatedAt: null,
  };
  const markup = renderInventoryDetailDialog(
    asset,
    [],
    false,
    false,
    [{ ...ticket, companyCode: 'VSA', ticketNumber: 1 }],
  );

  assert.match(markup, /Tickets vinculados/);
  assert.match(markup, /data-action="detail" data-id="ticket123456"/);
  assert.match(markup, /VSA-000001/);
  assert.match(markup, /Test request/);
  const staffMarkup = renderInventoryDetailDialog(
    { ...asset, latestEquipmentContractId: 'contract-1' },
    [],
    true,
    false,
  );
  assert.match(staffMarkup, /data-action="open-equipment-contract" data-id="contract-1"/);
});

test('equipment search matches serial numbers and returns selectable results', () => {
  const assets = [{
    id: 'asset-1',
    assetTag: 'IT-A1B2C3D4',
    name: 'Laptop',
    categoryName: 'Portátil',
    serialNumber: 'SN-123',
    manufacturer: 'Example',
    model: 'Model 1',
  }];
  const markup = renderTicketAssetSearchResults(assets, 'sn-123');

  assert.match(markup, /select-ticket-asset/);
  assert.match(markup, /IT-A1B2C3D4/);
});

test('archived equipment is excluded from active listings and ticket search', () => {
  const activeAsset = {
    id: 'active-asset',
    assetTag: 'IT-A1B2C3D4',
    name: 'Laptop',
    categoryId: 'category-1',
    categoryName: 'Portátil',
    manufacturer: 'Example',
    model: 'Model 1',
    serialNumber: 'SN-123',
    status: 'available',
    assignedToUid: null,
    assignedToName: null,
    locationId: '',
    locationName: '',
    purchaseDate: '',
    lastMaintenanceDate: '',
    lastInspectionDate: '',
    notes: '',
    specifications: {},
    createdByUid: 'agent',
    createdByName: 'Agent',
    createdAt: null,
    updatedAt: null,
  };
  const archivedAsset = {
    ...activeAsset,
    id: 'archived-asset',
    assetTag: 'IT-11223344',
    name: 'Archived laptop',
    archivedAt: { toDate: () => new Date() },
    archiveReason: 'Fuera de servicio',
    archivedByName: 'Agent',
  };

  const activeMarkup = renderInventoryPage([activeAsset, archivedAsset], [], [], 'agent', true);
  const archivedMarkup = renderInventoryPage(
    [activeAsset, archivedAsset],
    [],
    [],
    'agent',
    true,
    '',
    false,
    '',
    '',
    '',
    'archived',
  );
  assert.match(activeMarkup, /Laptop/);
  assert.doesNotMatch(activeMarkup, /Archived laptop/);
  assert.match(archivedMarkup, /Archived laptop/);
  assert.match(archivedMarkup, /data-action="inventory-detail"/);
  assert.doesNotMatch(renderTicketAssetSearchResults([archivedAsset], 'Archived'), /select-ticket-asset/);

  const detailMarkup = renderInventoryDetailDialog(archivedAsset, [], true, false);
  assert.match(detailMarkup, /Fuera de servicio/);
  assert.match(detailMarkup, /data-action="inventory-restore"/);
  assert.doesNotMatch(detailMarkup, /data-action="inventory-edit"/);
  assert.doesNotMatch(detailMarkup, /id="inventory-log-form"/);
  assert.match(renderInventoryArchiveDialog(activeAsset), /name="reason"[^>]*required/);
  assert.match(renderInventoryRestoreDialog(archivedAsset), /La bitácora conservará/);
});

test('ticket codes use company initials and a six-digit tenant-local sequence', () => {
  const ticketWithNumber = { ...ticket, companyCode: companyTicketCode('Vendors, S.A.'), ticketNumber: 1 };
  assert.equal(companyTicketCode('Compañía de Tecnología'), 'CDT');
  assert.equal(ticketDisplayNumber(ticketWithNumber), 'VSA-000001');
  assert.equal(ticketDisplayNumber(ticket), 'TK-TICKET');
  assert.match(renderTicketRows([ticketWithNumber], () => false), /VSA-000001/);
  assert.match(renderTicketDetailDialog(ticketWithNumber, [], options, true), /VSA-000001/);
});

test('only admin-enabled global ticket rows render the responsible selector', () => {
  const users = [
    { uid: 'agent', name: 'Agent', role: 'agent', active: true },
    { uid: 'inactive-agent', name: 'Inactive', role: 'agent', active: false },
    { uid: 'requester', name: 'Requester', role: 'user', active: true },
  ];
  const adminMarkup = renderTicketRows([ticket], () => false, users, [], true);
  const staffMarkup = renderTicketRows([ticket], () => false, users);

  assert.match(adminMarkup, /data-ticket-responsible/);
  assert.match(adminMarkup, /value="agent" selected/);
  assert.doesNotMatch(adminMarkup, /option value="inactive-agent"|option value="requester"/);
  assert.doesNotMatch(staffMarkup, /data-ticket-responsible/);
  assert.match(adminMarkup, /Responsables: Agent/);
});
