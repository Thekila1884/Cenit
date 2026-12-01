import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { after, before, beforeEach, test } from 'node:test';
import { assertFails, assertSucceeds, initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { doc, getDoc, serverTimestamp, setDoc, updateDoc, writeBatch } from 'firebase/firestore';

const projectId = 'demo-cenit-rules';
let testEnvironment;

before(async () => {
  const rules = await readFile(new URL('../firestore.rules', import.meta.url), 'utf8');
  testEnvironment = await initializeTestEnvironment({
    projectId,
    firestore: { rules },
  });
});

beforeEach(async () => {
  await testEnvironment.clearFirestore();
  await testEnvironment.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    await Promise.all([
      setDoc(doc(db, 'companies/1234'), { active: true }),
      setDoc(doc(db, 'companies/5678'), { active: true }),
      setDoc(doc(db, 'users/admin-1234'), {
        uid: 'admin-1234',
        name: 'Admin Example',
        active: true,
        role: 'admin',
        companyId: '1234',
      }),
      setDoc(doc(db, 'users/agent-1234'), {
        uid: 'agent-1234',
        name: 'Agent Example',
        active: true,
        role: 'agent',
        companyId: '1234',
      }),
    ]);
  });
});

after(async () => {
  await testEnvironment.cleanup();
});

test('requires a recent server-issued TOTP claim for administrators', async () => {
  const adminWithoutMfa = testEnvironment.authenticatedContext('admin-1234', {
    active: true,
    role: 'admin',
    companyId: '1234',
  }).firestore();
  const adminWithTotp = testEnvironment.authenticatedContext('admin-1234', {
    active: true,
    role: 'admin',
    companyId: '1234',
    mfaVerified: true,
    mfaVerifiedAt: Date.now(),
  }).firestore();
  const adminWithExpiredMfa = testEnvironment.authenticatedContext('admin-1234', {
    active: true,
    role: 'admin',
    companyId: '1234',
    mfaVerified: true,
    mfaVerifiedAt: Date.now() - 8 * 60 * 60 * 1000 - 1,
  }).firestore();

  await assertFails(getDoc(doc(adminWithoutMfa, 'companies/1234')));
  await assertSucceeds(getDoc(doc(adminWithTotp, 'companies/1234')));
  await assertFails(getDoc(doc(adminWithExpiredMfa, 'companies/1234')));
});

test('allows an active agent without MFA and denies cross-company reads', async () => {
  const agent = testEnvironment.authenticatedContext('agent-1234', {
    active: true,
    role: 'agent',
    companyId: '1234',
  }).firestore();

  await assertSucceeds(getDoc(doc(agent, 'companies/1234')));
  await assertFails(getDoc(doc(agent, 'companies/5678')));
});

test('never permits client writes to user profiles', async () => {
  const adminWithTotp = testEnvironment.authenticatedContext('admin-1234', {
    active: true,
    role: 'admin',
    companyId: '1234',
    mfaVerified: true,
    mfaVerifiedAt: Date.now(),
  }).firestore();

  await assertFails(setDoc(doc(adminWithTotp, 'users/admin-1234'), {
    uid: 'admin-1234',
    active: true,
    role: 'admin',
    companyId: '1234',
    department: 'Changed by client',
  }));
});

test('never permits client access to encrypted MFA factors', async () => {
  const adminWithTotp = testEnvironment.authenticatedContext('admin-1234', {
    active: true,
    role: 'admin',
    companyId: '1234',
    mfaVerified: true,
    mfaVerifiedAt: Date.now(),
  }).firestore();

  await assertFails(getDoc(doc(adminWithTotp, 'adminMfaFactors/admin-1234')));
  await assertFails(setDoc(doc(adminWithTotp, 'adminMfaFactors/admin-1234'), {
    enabled: false,
  }));
});

test('allows an active tenant administrator to configure departments', async () => {
  const adminWithTotp = testEnvironment.authenticatedContext('admin-1234', {
    active: true,
    role: 'admin',
    companyId: '1234',
    mfaVerified: true,
    mfaVerifiedAt: Date.now(),
  }).firestore();

  await assertSucceeds(setDoc(doc(adminWithTotp, 'companySettings/1234'), {
    companyId: '1234',
    ticketCategories: { 'Soporte TI': { General: ['Otro'] } },
    departments: ['Soporte TI', 'Infraestructura'],
    updatedAt: serverTimestamp(),
  }, { merge: true }));
});

test('rejects department catalog changes by non-admin tenant members', async () => {
  const agent = testEnvironment.authenticatedContext('agent-1234', {
    active: true,
    role: 'agent',
    companyId: '1234',
  }).firestore();

  await assertFails(setDoc(doc(agent, 'companySettings/1234'), {
    companyId: '1234',
    ticketCategories: { 'Soporte TI': { General: ['Otro'] } },
    departments: ['Finanzas'],
    updatedAt: serverTimestamp(),
  }, { merge: true }));
});

test('allows tenant admins to save bounded error report solutions only within their company', async () => {
  await testEnvironment.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    await Promise.all([
      setDoc(doc(db, 'errorReports/report-1234'), {
        companyId: '1234',
        description: 'Error al abrir la pantalla.',
        reviewStatus: 'pending',
      }),
      setDoc(doc(db, 'errorReports/report-5678'), {
        companyId: '5678',
        description: 'Error al abrir la pantalla.',
        reviewStatus: 'pending',
      }),
    ]);
  });

  const admin = testEnvironment.authenticatedContext('admin-1234', {
    active: true,
    role: 'admin',
    companyId: '1234',
    mfaVerified: true,
    mfaVerifiedAt: Date.now(),
  }).firestore();
  const agent = testEnvironment.authenticatedContext('agent-1234', {
    active: true,
    role: 'agent',
    companyId: '1234',
  }).firestore();

  await assertSucceeds(updateDoc(doc(admin, 'errorReports/report-1234'), {
    solution: 'Se corrigió la configuración del servicio y se validó el acceso.',
  }));
  await assertSucceeds(updateDoc(doc(admin, 'errorReports/report-1234'), { reviewStatus: 'reviewed' }));
  await assertFails(updateDoc(doc(admin, 'errorReports/report-1234'), { solution: 's'.repeat(2001) }));
  await assertFails(updateDoc(doc(admin, 'errorReports/report-5678'), { solution: 'Cambio no autorizado.' }));
  await assertFails(updateDoc(doc(agent, 'errorReports/report-1234'), { solution: 'Cambio no autorizado.' }));
});

test('allows scoped error report image, document, and video attachments', async () => {
  await testEnvironment.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    await Promise.all([
      setDoc(doc(db, 'errorReports/report-1234'), {
        companyId: '1234',
        description: 'Error al abrir la pantalla.',
        reviewStatus: 'pending',
      }),
      setDoc(doc(db, 'errorReports/report-5678'), {
        companyId: '5678',
        description: 'Error al abrir la pantalla.',
        reviewStatus: 'pending',
      }),
    ]);
  });

  const admin = testEnvironment.authenticatedContext('admin-1234', {
    active: true,
    role: 'admin',
    companyId: '1234',
    mfaVerified: true,
    mfaVerifiedAt: Date.now(),
  }).firestore();
  const agent = testEnvironment.authenticatedContext('agent-1234', {
    active: true,
    role: 'agent',
    companyId: '1234',
  }).firestore();
  const attachments = [
    {
      path: 'error-report-attachments/1234/report-1234/admin-1234/batch-0',
      name: 'captura.png',
      contentType: 'image/png',
      size: 1024,
    },
    {
      path: 'error-report-attachments/1234/report-1234/admin-1234/batch-1',
      name: 'informe.pdf',
      contentType: 'application/pdf',
      size: 2048,
    },
    {
      path: 'error-report-attachments/1234/report-1234/admin-1234/batch-2',
      name: 'video.mp4',
      contentType: 'video/mp4',
      size: 4096,
    },
  ];

  await assertSucceeds(updateDoc(doc(admin, 'errorReports/report-1234'), { attachments }));
  await assertFails(updateDoc(doc(admin, 'errorReports/report-1234'), {
    attachments: [{ ...attachments[0], contentType: 'application/x-executable' }],
  }));
  await assertFails(updateDoc(doc(admin, 'errorReports/report-1234'), {
    attachments: [{ ...attachments[0], path: 'error-report-attachments/5678/report-1234/admin-1234/batch-0' }],
  }));
  await assertFails(updateDoc(doc(admin, 'errorReports/report-1234'), {
    attachments: Array.from({ length: 6 }, (_, index) => ({
      ...attachments[0],
      path: `error-report-attachments/1234/report-1234/admin-1234/batch-${index}`,
    })),
  }));
  await assertFails(updateDoc(doc(admin, 'errorReports/report-5678'), { attachments }));
  await assertFails(updateDoc(doc(agent, 'errorReports/report-1234'), { attachments }));
});

test('allows image and video attachments in a ticket conversation', async () => {
  await testEnvironment.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), 'tickets/ticket-123'), {
      companyId: '1234',
      createdBy: 'agent-1234',
    });
  });
  const agent = testEnvironment.authenticatedContext('agent-1234', {
    active: true,
    role: 'agent',
    companyId: '1234',
  }).firestore();

  await assertSucceeds(setDoc(doc(agent, 'tickets/ticket-123/comments/comment-123'), {
    authorId: 'agent-1234',
    authorName: 'Agent Example',
    text: '',
    createdAt: serverTimestamp(),
    attachments: [
      {
        path: 'ticket-attachments/1234/ticket-123/agent-1234/comment-123-0',
        name: 'screen.png',
        contentType: 'image/png',
        size: 1024,
      },
      {
        path: 'ticket-attachments/1234/ticket-123/agent-1234/comment-123-1',
        name: 'clip.mp4',
        contentType: 'video/mp4',
        size: 4096,
      },
    ],
  }));
});

test('allows scoped inventory reports and history files, and rejects invalid attachments', async () => {
  await testEnvironment.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    await Promise.all([
      setDoc(doc(db, 'companies/1234/inventoryCategories/category-1'), { active: true }),
      setDoc(doc(db, 'companies/1234/inventoryLocations/location-1'), { active: true }),
    ]);
  });
  const agent = testEnvironment.authenticatedContext('agent-1234', {
    active: true,
    role: 'agent',
    companyId: '1234',
  }).firestore();
  const assetData = () => ({
    assetTag: 'IT-1234ABCD',
    name: 'Laptop',
    categoryId: 'category-1',
    categoryName: 'Computadoras',
    manufacturer: '',
    model: '',
    serialNumber: '',
    status: 'available',
    assignedToUid: null,
    assignedToName: null,
    locationId: 'location-1',
    locationName: 'Oficina',
    purchaseDate: '',
    lastMaintenanceDate: '',
    lastInspectionDate: '',
    notes: '',
    specifications: {},
    createdByUid: 'agent-1234',
    createdByName: 'Agent Example',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  const report = {
    path: 'inventory-attachments/1234/asset-123/reports/asset-123/agent-1234/batch-0',
    name: 'informe.pdf',
    contentType: 'application/pdf',
    size: 1024,
  };
  const reportVideo = {
    path: 'inventory-attachments/1234/asset-123/reports/asset-123/agent-1234/batch-1',
    name: 'inspeccion.mp4',
    contentType: 'video/mp4',
    size: 4096,
  };

  await assertSucceeds(setDoc(
    doc(agent, 'companies/1234/inventoryAssets/asset-123'),
    assetData(),
  ));
  await assertSucceeds(updateDoc(
    doc(agent, 'companies/1234/inventoryAssets/asset-123'),
    { attachments: [report], updatedAt: serverTimestamp() },
  ));
  await assertSucceeds(updateDoc(
    doc(agent, 'companies/1234/inventoryAssets/asset-123'),
    { attachments: [report, reportVideo], updatedAt: serverTimestamp() },
  ));
  await assertFails(updateDoc(
    doc(agent, 'companies/1234/inventoryAssets/asset-123'),
    {
      attachments: [{ ...report, path: report.path.replace('asset-123', 'asset-other') }],
      updatedAt: serverTimestamp(),
    },
  ));
  const excessiveReports = Array.from({ length: 6 }, (_, index) => ({
    ...report,
    path: `inventory-attachments/1234/asset-123/reports/asset-123/agent-1234/batch-${index}`,
  }));
  await assertFails(updateDoc(
    doc(agent, 'companies/1234/inventoryAssets/asset-123'),
    { attachments: excessiveReports, updatedAt: serverTimestamp() },
  ));

  const historyBatch = writeBatch(agent);
  historyBatch.update(doc(agent, 'companies/1234/inventoryAssets/asset-123'), {
    lastMaintenanceDate: '2026-01-01',
    updatedAt: serverTimestamp(),
  });
  historyBatch.set(doc(agent, 'companies/1234/inventoryAssets/asset-123/history/entry-123'), {
      type: 'maintenance',
      description: 'Mantenimiento preventivo',
      actorUid: 'agent-1234',
      actorName: 'Agent Example',
      createdAt: serverTimestamp(),
      attachments: [{
        path: 'inventory-attachments/1234/asset-123/history/entry-123/agent-1234/batch-0',
        name: 'equipo.png',
        contentType: 'image/png',
        size: 2048,
      }, {
        path: 'inventory-attachments/1234/asset-123/history/entry-123/agent-1234/batch-1',
        name: 'reporte.pdf',
        contentType: 'application/pdf',
        size: 8192,
      }, {
        path: 'inventory-attachments/1234/asset-123/history/entry-123/agent-1234/batch-2',
        name: 'video.mp4',
        contentType: 'video/mp4',
        size: 4096,
      }],
  });
  await assertSucceeds(historyBatch.commit());
  await assertFails(setDoc(
    doc(agent, 'companies/1234/inventoryAssets/asset-123/history/entry-invalid'),
    {
      type: 'inspection',
      description: 'Revisión del equipo',
      actorUid: 'agent-1234',
      actorName: 'Agent Example',
      createdAt: serverTimestamp(),
      attachments: [{
        path: 'inventory-attachments/1234/asset-123/history/entry-invalid/agent-1234/batch-0',
        name: 'archivo.bin',
        contentType: 'application/octet-stream',
        size: 2048,
      }],
    },
  ));
});
