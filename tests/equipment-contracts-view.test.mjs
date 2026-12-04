import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { createServer } from 'vite';

const vite = await createServer({ server: { middlewareMode: true }, appType: 'custom' });
const {
  DEFAULT_EQUIPMENT_CONTRACT_CLAUSES,
  renderEquipmentContractForm,
  renderEquipmentContractPreview,
  renderEquipmentContractsPage,
} = await vite.ssrLoadModule('/src/modules/equipment-contracts-view.ts');

after(async () => {
  await vite.close();
});

const asset = {
  id: 'asset-1',
  assetTag: 'IT-A1B2C3D4',
  name: 'Laptop',
  categoryId: 'computers',
  categoryName: 'Computadoras',
  manufacturer: 'Example',
  model: 'Model 1',
  serialNumber: 'SN-123',
  status: 'assigned',
  assignedToUid: 'old-user',
  assignedToName: 'Usuario anterior',
  specifications: { RAM: '16 GB' },
};

const user = {
  uid: 'recipient',
  name: 'Usuario receptor',
  email: 'recipient@example.com',
  companyId: '1234',
  department: 'Operaciones',
  role: 'user',
  active: true,
};

const draft = {
  companyId: '1234',
  companyName: 'Empresa Ejemplo',
  contractNumber: 'CT-1A2B3C4D',
  assetId: asset.id,
  assetTag: asset.assetTag,
  assetName: asset.name,
  categoryName: asset.categoryName,
  manufacturer: asset.manufacturer,
  model: asset.model,
  serialNumber: asset.serialNumber,
  specifications: asset.specifications,
  recipientUid: user.uid,
  recipientName: user.name,
  recipientEmail: user.email,
  recipientDepartment: user.department,
  previousRecipientUid: asset.assignedToUid,
  previousRecipientName: asset.assignedToName,
  deliveredByUid: 'agent',
  deliveredByName: 'Agente de soporte',
  condition: 'good',
  accessories: 'Cargador\nEstuche',
  observations: 'Sin daños visibles',
  clauses: DEFAULT_EQUIPMENT_CONTRACT_CLAUSES,
  preparedAt: new Date('2026-03-01T10:00:00Z'),
};

test('contract form only offers active deliverable assets and active recipients', () => {
  const markup = renderEquipmentContractForm(
    [asset, { ...asset, id: 'retired', status: 'retired' }, { ...asset, id: 'archived', archivedAt: {} }],
    [user, { ...user, uid: 'inactive', active: false }],
  );

  assert.match(markup, /id="equipment-contract-form"/);
  assert.match(markup, /IT-A1B2C3D4 · Laptop/);
  assert.doesNotMatch(markup, /value="retired"/);
  assert.doesNotMatch(markup, /value="archived"/);
  assert.match(markup, /Usuario receptor/);
  assert.doesNotMatch(markup, /value="inactive"/);
  assert.match(markup, /name="clauses"/);
  assert.match(markup, /data-action="scan-equipment-contract"/);
  assert.match(markup, /Escanear QR/);
});

test('contract form keeps entered details when restoring the form after scanning', () => {
  const markup = renderEquipmentContractForm([asset], [user], undefined, {
    assetId: 'asset-1',
    recipientUid: 'recipient',
    condition: 'fair',
    accessories: ['Dock', 'Mouse'],
    observations: 'Pequeño rayón',
    clauses: 'Cláusulas personalizadas',
  });

  assert.match(markup, /name="assetId" required><option value="asset-1" selected/);
  assert.match(markup, /name="recipientUid" required><option value="">Selecciona una persona<\/option><option value="recipient" selected/);
  assert.match(markup, /option value="fair" selected/);
  assert.match(markup, /value="Dock"/);
  assert.match(markup, /value="Mouse"/);
  assert.match(markup, /data-action="add-contract-accessory"/);
  assert.equal((markup.match(/data-equipment-accessory-row/g) ?? []).length, 2);
  assert.match(markup, /Pequeño rayón/);
  assert.match(markup, /Cláusulas personalizadas/);
});

test('contract preview includes delivery details, clauses and two signature pads', () => {
  const markup = renderEquipmentContractPreview(draft, true);

  assert.match(markup, /Constancia de entrega de equipo/);
  assert.match(markup, /IT-A1B2C3D4 · Laptop/);
  assert.match(markup, /Usuario anterior/);
  assert.match(markup, /Cargador/);
  assert.match(markup, /<li>Cargador<\/li><li>Estuche<\/li>/);
  assert.match(markup, /confirma que recibe el equipo/);
  assert.match(markup, /data-equipment-signature="recipient"/);
  assert.match(markup, /data-equipment-signature="deliverer"/);
  assert.match(markup, /data-action="save-equipment-contract" disabled/);
  assert.match(markup, /id="equipment-contract-print-area"/);
});

test('saved contracts provide a printable read-only copy and list action', () => {
  const saved = {
    ...draft,
    id: 'contract-1',
    historyEntryId: 'history-1',
    recipientSignature: 'data:image/png;base64,AA==',
    delivererSignature: 'data:image/png;base64,AA==',
    deliveredAt: { toDate: () => new Date('2026-03-01T10:00:00Z') },
  };
  const preview = renderEquipmentContractPreview(saved, false);
  const list = renderEquipmentContractsPage([saved], false, '');

  assert.match(preview, /data-action="print-equipment-contract"/);
  assert.match(preview, /alt="Firma dibujada de Usuario receptor"/);
  assert.doesNotMatch(preview, /data-equipment-signature=/);
  assert.match(list, /data-action="open-equipment-contract" data-id="contract-1"/);
  assert.match(list, /CT-1A2B3C4D/);
});
