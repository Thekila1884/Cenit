import { escapeHtml } from './escape-html';
import type {
  EquipmentCondition,
  EquipmentContract,
  EquipmentContractDraft,
  InventoryAsset,
  UserProfile,
} from '../types';

export const DEFAULT_EQUIPMENT_CONTRACT_CLAUSES = `1. La persona receptora confirma que recibe el equipo descrito y los accesorios indicados en este documento.
2. Se compromete a utilizarlo para actividades autorizadas y a protegerlo contra pérdida, daño o acceso no autorizado.
3. Informará oportunamente cualquier falla, incidente o cambio en la condición del equipo.
4. Devolverá el equipo y sus accesorios cuando la empresa lo solicite o al finalizar su relación con la organización.
5. Esta constancia registra la entrega y las firmas dibujadas en pantalla; no constituye una certificación de firma electrónica.`;

export interface EquipmentContractFormValues {
  assetId: string;
  recipientUid: string;
  condition: EquipmentCondition;
  accessories: string[];
  observations: string;
  clauses: string;
}

const CONDITION_LABELS: Record<EquipmentCondition, string> = {
  new: 'Nuevo',
  good: 'Buen estado',
  fair: 'Estado regular',
  damaged: 'Con daños observados',
};

function formatContractDate(value: EquipmentContract['deliveredAt']) {
  return value?.toDate().toLocaleString('es', { dateStyle: 'long', timeStyle: 'short' }) ?? 'Fecha no disponible';
}

function formatPreviewDate(value: Date) {
  return value.toLocaleString('es', { dateStyle: 'long', timeStyle: 'short' });
}

function accessoryItems(value: string) {
  return value.split(/\r?\n/).map((item) => item.trim()).filter(Boolean);
}

export function renderEquipmentContractAccessoryField(index: number, value = '', removable = true) {
  return `<div class="equipment-accessory-row" data-equipment-accessory-row>
    <input name="accessories" maxlength="100" value="${escapeHtml(value)}" placeholder="Ej. Cargador" aria-label="Artículo accesorio ${index + 1}">
    <button class="button secondary compact-button" type="button" data-action="remove-contract-accessory" aria-label="Quitar artículo accesorio ${index + 1}" ${removable ? '' : 'hidden'}>−</button>
  </div>`;
}

export function renderEquipmentContractsPage(
  contracts: EquipmentContract[],
  loading: boolean,
  error: string,
) {
  return `
    <section class="equipment-contracts-panel">
      <div class="equipment-contracts-heading">
        <div><p class="eyebrow">ENTREGA DE ACTIVOS</p><h1>Contratos de equipos</h1><p class="muted">Personaliza la constancia de entrega, captura las firmas y conserva cada copia en el expediente del equipo.</p></div>
        <button class="button primary" type="button" data-action="new-equipment-contract" ${loading || Boolean(error) ? 'disabled' : ''}>＋ Preparar entrega</button>
      </div>
      ${error ? `<div class="notice error" role="alert">No se pudieron cargar los contratos. ${escapeHtml(error)}</div>` : ''}
      ${loading
        ? '<div class="inventory-loading"><span class="spinner"></span><p>Cargando contratos de la empresa…</p></div>'
        : contracts.length
          ? `<div class="equipment-contract-list">${contracts.map((contract) => `
            <article class="equipment-contract-row">
              <div class="equipment-contract-row-icon" aria-hidden="true">▤</div>
              <div class="equipment-contract-row-main">
                <strong>${escapeHtml(contract.contractNumber)} · ${escapeHtml(contract.assetName)}</strong>
                <span>${escapeHtml(contract.assetTag)}${contract.model ? ` · ${escapeHtml(contract.model)}` : ''}</span>
                <small>Entregado a ${escapeHtml(contract.recipientName)} · ${escapeHtml(formatContractDate(contract.deliveredAt))}</small>
              </div>
              <button class="button secondary" type="button" data-action="open-equipment-contract" data-id="${escapeHtml(contract.id)}">Ver e imprimir</button>
            </article>`).join('')}</div>`
          : `<div class="empty-state"><div class="empty-icon">▤</div><h2>Aún no hay contratos</h2><p>Prepara una entrega para generar la primera constancia y guardarla junto al equipo.</p></div>`}
    </section>`;
}

export function renderEquipmentContractForm(
  assets: InventoryAsset[],
  users: UserProfile[],
  draft?: EquipmentContractDraft,
  values?: EquipmentContractFormValues,
) {
  const deliverableAssets = assets
    .filter((asset) => !asset.archivedAt && ['available', 'assigned'].includes(asset.status))
    .sort((a, b) => a.assetTag.localeCompare(b.assetTag, 'es'));
  const activeUsers = users.filter((user) => user.active).sort((a, b) => a.name.localeCompare(b.name, 'es'));
  const selectedAsset = values?.assetId ?? draft?.assetId ?? deliverableAssets[0]?.id ?? '';
  const selectedRecipient = values?.recipientUid ?? draft?.recipientUid ?? '';
  const selectedCondition = values?.condition ?? draft?.condition ?? 'good';
  const accessories = values?.accessories ?? accessoryItems(draft?.accessories ?? '');
  const accessoryFields = accessories.length ? accessories : [''];
  const observations = values?.observations ?? draft?.observations ?? '';
  const clauses = values?.clauses ?? draft?.clauses ?? DEFAULT_EQUIPMENT_CONTRACT_CLAUSES;
  return `
    <form id="equipment-contract-form" class="dialog-content equipment-contract-form">
      <div class="dialog-heading"><div><p class="eyebrow">CONSTANCIA DE ENTREGA</p><h2>Preparar contrato</h2></div><button class="icon-button" type="button" data-action="close-modal" aria-label="Cerrar">×</button></div>
      <p class="muted">Escanea el QR del activo o selecciónalo de la lista. Luego elige la persona receptora y completa la constancia.</p>
      ${!deliverableAssets.length ? '<div class="notice error">No hay equipos disponibles o asignados para preparar una entrega.</div>' : ''}
      ${!activeUsers.length ? '<div class="notice error">No hay usuarios activos en la empresa.</div>' : ''}
      <div class="form-grid">
        <label>Equipo<div class="equipment-asset-picker"><select name="assetId" required>${deliverableAssets.map((asset) => `<option value="${escapeHtml(asset.id)}" ${selectedAsset === asset.id ? 'selected' : ''}>${escapeHtml(asset.assetTag)} · ${escapeHtml(asset.name)}${asset.assignedToName ? ` · ${escapeHtml(asset.assignedToName)}` : ''}</option>`).join('')}</select><button class="button secondary" type="button" data-action="scan-equipment-contract">▣ Escanear QR</button></div></label>
        <label>Persona receptora<select name="recipientUid" required><option value="">Selecciona una persona</option>${activeUsers.map((user) => `<option value="${escapeHtml(user.uid)}" ${selectedRecipient === user.uid ? 'selected' : ''}>${escapeHtml(user.name)} · ${escapeHtml(user.department || user.role)}</option>`).join('')}</select></label>
        <label>Condición al entregar<select name="condition">${Object.entries(CONDITION_LABELS).map(([key, label]) => `<option value="${key}" ${selectedCondition === key ? 'selected' : ''}>${label}</option>`).join('')}</select></label>
      </div>
      <section class="equipment-accessories-section">
        <div class="equipment-accessories-heading"><div><strong>Accesorios incluidos</strong><small>Agrega cada artículo por separado.</small></div><button class="button secondary compact-button" type="button" data-action="add-contract-accessory">＋ Añadir artículo</button></div>
        <div class="equipment-accessories-list" data-equipment-accessories>${accessoryFields.map((value, index) =>
    renderEquipmentContractAccessoryField(index, value, accessoryFields.length > 1)).join('')}</div>
      </section>
      <label>Observaciones<textarea name="observations" rows="3" maxlength="1000" placeholder="Estado visible, daños previos u otras notas">${escapeHtml(observations)}</textarea></label>
      <label>Cláusulas de entrega<textarea name="clauses" rows="7" maxlength="4000" required>${escapeHtml(clauses)}</textarea></label>
      <div class="dialog-actions"><button class="button secondary" type="button" data-action="close-modal">Cancelar</button><button class="button primary" type="submit" ${!deliverableAssets.length || !activeUsers.length ? 'disabled' : ''}>Vista previa y firmas</button></div>
    </form>`;
}

function renderContractSignature(
  label: string,
  signature: string | undefined,
  role: 'recipient' | 'deliverer',
  editable: boolean,
) {
  if (editable) {
    return `<div class="equipment-signature-block"><div class="equipment-signature-canvas-wrap"><canvas width="640" height="180" data-equipment-signature="${role}" aria-label="Dibuje la firma de ${label}"></canvas><span>Firma dibujada aquí</span></div><div class="equipment-signature-caption"><strong>${escapeHtml(label)}</strong><small>Traza tu firma con el dedo o el cursor</small></div><button class="button secondary compact-button" type="button" data-action="clear-equipment-signature" data-signature="${role}">Borrar firma</button></div>`;
  }
  return `<div class="equipment-signature-block"><div class="equipment-signature-image">${signature ? `<img src="${escapeHtml(signature)}" alt="Firma dibujada de ${escapeHtml(label)}">` : '<span>Sin firma</span>'}</div><div class="equipment-signature-caption"><strong>${escapeHtml(label)}</strong><small>Firma dibujada en pantalla</small></div></div>`;
}

export function renderEquipmentContractPreview(
  contract: EquipmentContractDraft | EquipmentContract,
  editableSignatures: boolean,
) {
  const savedContract = 'id' in contract ? contract : null;
  const saved = Boolean(savedContract);
  const equipmentDetails = [
    ['Fabricante y modelo', [contract.manufacturer, contract.model].filter(Boolean).join(' ') || '—'],
    ['Número de serie', contract.serialNumber || '—'],
    ['Categoría', contract.categoryName || '—'],
  ];
  const specifications = Object.entries(contract.specifications).filter(([, value]) => value.trim());
  const accessories = accessoryItems(contract.accessories);
  const preparedDate = 'deliveredAt' in contract
    ? formatContractDate(contract.deliveredAt)
    : formatPreviewDate(contract.preparedAt);
  return `
    <section class="equipment-contract-preview">
      <div class="equipment-contract-preview-actions no-print">
        <button class="button secondary" type="button" data-action="${saved ? 'close-modal' : 'edit-equipment-contract'}">${saved ? 'Cerrar' : 'Volver a editar'}</button>
        ${saved
          ? '<button class="button primary" type="button" data-action="print-equipment-contract">Imprimir / Guardar PDF</button>'
          : '<button class="button primary" type="button" data-action="save-equipment-contract" disabled>Guardar contrato y asignar equipo</button>'}
      </div>
      ${!saved ? '<p class="equipment-signature-notice no-print">Firma en ambas áreas para habilitar el guardado. Las firmas dibujadas se conservarán en el expediente del equipo.</p>' : ''}
      <article id="equipment-contract-print-area" class="equipment-contract-paper">
        <header class="equipment-contract-paper-header">
          <div class="equipment-contract-brand"><span class="equipment-contract-brand-mark">C</span><span>Cenit <small>GESTIÓN DE ACTIVOS</small></span></div>
          <div class="equipment-contract-code"><small>CONSTANCIA</small><strong>${escapeHtml(contract.contractNumber)}</strong></div>
        </header>
        <div class="equipment-contract-title"><p>ENTREGA Y RESPONSABILIDAD</p><h1>Constancia de entrega de equipo</h1><span>Registro interno de asignación de activos</span></div>
        <p class="equipment-contract-intro">En <strong>${escapeHtml(contract.companyName)}</strong>, se deja registro de la entrega del equipo detallado a continuación.</p>
        <section class="equipment-contract-section">
          <h2><span>01</span> Identificación del equipo</h2>
          <div class="equipment-contract-data-grid">
            <div class="equipment-contract-data-highlight"><small>Activo</small><strong>${escapeHtml(contract.assetTag)} · ${escapeHtml(contract.assetName)}</strong></div>
            ${equipmentDetails.map(([label, value]) => `<div><small>${escapeHtml(label)}</small><strong>${escapeHtml(value)}</strong></div>`).join('')}
            ${specifications.map(([label, value]) => `<div><small>${escapeHtml(label)}</small><strong>${escapeHtml(value)}</strong></div>`).join('')}
          </div>
        </section>
        <section class="equipment-contract-section">
          <h2><span>02</span> Datos de entrega</h2>
          <div class="equipment-contract-data-grid">
            <div><small>Persona receptora</small><strong>${escapeHtml(contract.recipientName)}</strong></div>
            <div><small>Correo</small><strong>${escapeHtml(contract.recipientEmail || '—')}</strong></div>
            <div><small>Departamento</small><strong>${escapeHtml(contract.recipientDepartment || '—')}</strong></div>
            <div><small>Entrega realizada por</small><strong>${escapeHtml(contract.deliveredByName)}</strong></div>
            <div><small>Condición</small><strong>${CONDITION_LABELS[contract.condition]}</strong></div>
            <div><small>Fecha de entrega</small><strong>${escapeHtml(preparedDate)}</strong></div>
            ${contract.previousRecipientName ? `<div><small>Responsable anterior</small><strong>${escapeHtml(contract.previousRecipientName)}</strong></div>` : ''}
            <div class="equipment-contract-data-wide"><small>Accesorios incluidos</small>${accessories.length
    ? `<ul class="equipment-contract-accessory-list">${accessories.map((item) => `<li>${escapeHtml(item)}</li>`).join('')}</ul>`
    : '<strong>No se registraron accesorios</strong>'}</div>
            <div class="equipment-contract-data-wide"><small>Observaciones</small><strong>${escapeHtml(contract.observations || 'Sin observaciones')}</strong></div>
          </div>
        </section>
        <section class="equipment-contract-section equipment-contract-clauses">
          <h2><span>03</span> Condiciones de entrega</h2>
          <div>${escapeHtml(contract.clauses)}</div>
        </section>
        <section class="equipment-contract-section equipment-contract-signatures">
          <h2><span>04</span> Firmas de constancia</h2>
          <div class="equipment-signature-grid">
            ${renderContractSignature(contract.recipientName, savedContract?.recipientSignature, 'recipient', editableSignatures)}
            ${renderContractSignature(contract.deliveredByName, savedContract?.delivererSignature, 'deliverer', editableSignatures)}
          </div>
        </section>
        <footer class="equipment-contract-footer"><span>${escapeHtml(contract.companyName)} · Documento interno</span><span>${escapeHtml(contract.contractNumber)}</span></footer>
      </article>
    </section>`;
}
