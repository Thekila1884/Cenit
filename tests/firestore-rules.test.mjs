import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { after, before, beforeEach, test } from 'node:test';
import { assertFails, assertSucceeds, initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { collection, deleteField, deleteDoc, doc, getDoc, getDocs, orderBy, query, runTransaction, serverTimestamp, setDoc, updateDoc, where, writeBatch } from 'firebase/firestore';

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

async function seedEquipmentContractAsset() {
  await testEnvironment.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    await Promise.all([
      setDoc(doc(db, 'users/recipient-1234'), {
        uid: 'recipient-1234',
        name: 'Recipient Example',
        email: 'recipient@example.com',
        department: 'Operations',
        active: true,
        role: 'user',
        companyId: '1234',
      }),
      setDoc(doc(db, 'users/agent-5678'), {
        uid: 'agent-5678',
        name: 'Other Agent',
        active: true,
        role: 'agent',
        companyId: '5678',
      }),
      setDoc(doc(db, 'companies/1234/inventoryAssets/contract-asset'), {
        assetTag: 'IT-1234ABCD',
        name: 'Laptop',
        categoryName: 'Computers',
        manufacturer: 'Example',
        model: 'Model 1',
        serialNumber: 'SN-123',
        status: 'available',
        assignedToUid: null,
        assignedToName: null,
      }),
    ]);
  });
}

function equipmentContractBatch(db, {
  includeHistory = true,
  previousRecipientUid = null,
  previousRecipientName = null,
} = {}) {
  const assetRef = doc(db, 'companies/1234/inventoryAssets/contract-asset');
  const contractRef = doc(db, 'companies/1234/equipmentContracts/contract-123');
  const historyRef = doc(db, 'companies/1234/inventoryAssets/contract-asset/history/delivery-123');
  const batch = writeBatch(db);
  batch.update(assetRef, {
    status: 'assigned',
    assignedToUid: 'recipient-1234',
    assignedToName: 'Recipient Example',
    latestEquipmentContractId: contractRef.id,
    updatedAt: serverTimestamp(),
  });
  batch.set(contractRef, {
    companyId: '1234',
    companyName: 'Example Company',
    contractNumber: 'CT-AB12CD34',
    assetId: 'contract-asset',
    assetTag: 'IT-1234ABCD',
    assetName: 'Laptop',
    categoryName: 'Computers',
    manufacturer: 'Example',
    model: 'Model 1',
    serialNumber: 'SN-123',
    specifications: {},
    recipientUid: 'recipient-1234',
    recipientName: 'Recipient Example',
    recipientEmail: 'recipient@example.com',
    recipientDepartment: 'Operations',
    previousRecipientUid,
    previousRecipientName,
    deliveredByUid: 'agent-1234',
    deliveredByName: 'Agent Example',
    condition: 'good',
    accessories: 'Charger',
    observations: '',
    clauses: 'Equipment delivery terms',
    historyEntryId: historyRef.id,
    recipientSignature: 'data:image/png;base64,AA==',
    delivererSignature: 'data:image/png;base64,AA==',
    deliveredAt: serverTimestamp(),
  });
  if (includeHistory) {
    batch.set(historyRef, {
      type: 'delivery',
      description: 'Contract delivered to Recipient Example',
      contractId: contractRef.id,
      actorUid: 'agent-1234',
      actorName: 'Agent Example',
      createdAt: serverTimestamp(),
    });
  }
  return { batch, contractRef, assetRef };
}

test('allows an atomic equipment contract, assignment and delivery history for tenant staff', async () => {
  await seedEquipmentContractAsset();
  const agent = testEnvironment.authenticatedContext('agent-1234', {
    active: true,
    role: 'agent',
    companyId: '1234',
  }).firestore();
  const { batch, contractRef, assetRef } = equipmentContractBatch(agent);

  await assertSucceeds(batch.commit());
  await assertSucceeds(getDoc(contractRef));
  const updatedAsset = await getDoc(assetRef);
  assert.equal(updatedAsset.data().assignedToUid, 'recipient-1234');
  assert.equal(updatedAsset.data().latestEquipmentContractId, contractRef.id);
  await assertFails(updateDoc(contractRef, { clauses: 'Changed' }));
  await assertFails(deleteDoc(contractRef));

  const otherTenantAgent = testEnvironment.authenticatedContext('agent-5678', {
    active: true,
    role: 'agent',
    companyId: '5678',
  }).firestore();
  await assertFails(getDoc(doc(otherTenantAgent, 'companies/1234/equipmentContracts/contract-123')));
});

test('allows a new contract when reassigning an already assigned asset', async () => {
  await seedEquipmentContractAsset();
  await testEnvironment.withSecurityRulesDisabled(async (context) => {
    await updateDoc(doc(context.firestore(), 'companies/1234/inventoryAssets/contract-asset'), {
      status: 'assigned',
      assignedToUid: 'agent-1234',
      assignedToName: 'Agent Example',
    });
  });
  const agent = testEnvironment.authenticatedContext('agent-1234', {
    active: true,
    role: 'agent',
    companyId: '1234',
  }).firestore();
  const { batch, assetRef } = equipmentContractBatch(agent, {
    previousRecipientUid: 'agent-1234',
    previousRecipientName: 'Agent Example',
  });

  await assertSucceeds(batch.commit());
  const updatedAsset = await getDoc(assetRef);
  assert.equal(updatedAsset.data().status, 'assigned');
  assert.equal(updatedAsset.data().assignedToUid, 'recipient-1234');
});

test('allows a new contract when the assigned recipient remains the same', async () => {
  await seedEquipmentContractAsset();
  await testEnvironment.withSecurityRulesDisabled(async (context) => {
    await updateDoc(doc(context.firestore(), 'companies/1234/inventoryAssets/contract-asset'), {
      status: 'assigned',
      assignedToUid: 'recipient-1234',
      assignedToName: 'Recipient Example',
    });
  });
  const agent = testEnvironment.authenticatedContext('agent-1234', {
    active: true,
    role: 'agent',
    companyId: '1234',
  }).firestore();
  const { batch, assetRef } = equipmentContractBatch(agent, {
    previousRecipientUid: 'recipient-1234',
    previousRecipientName: 'Recipient Example',
  });

  await assertSucceeds(batch.commit());
  const updatedAsset = await getDoc(assetRef);
  assert.equal(updatedAsset.data().status, 'assigned');
  assert.equal(updatedAsset.data().assignedToUid, 'recipient-1234');
});

test('rejects contracts that are not atomically linked to their asset history', async () => {
  await seedEquipmentContractAsset();
  const agent = testEnvironment.authenticatedContext('agent-1234', {
    active: true,
    role: 'agent',
    companyId: '1234',
  }).firestore();
  const { batch } = equipmentContractBatch(agent, { includeHistory: false });

  await assertFails(batch.commit());
  await assertFails(setDoc(doc(agent, 'companies/1234/inventoryAssets/contract-asset/history/fake-delivery'), {
    type: 'delivery',
    description: 'Unlinked delivery',
    contractId: 'missing-contract',
    actorUid: 'agent-1234',
    actorName: 'Agent Example',
    createdAt: serverTimestamp(),
  }));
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

test('allows only tenant administrators to manage notification recipients and preferences', async () => {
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
  const preference = {
    events: {
      newTicket: true,
      newComment: true,
      assignment: true,
      statusChange: true,
      errorReport: true,
    },
    channels: { email: true, inApp: true },
  };
  const settings = {
    roles: {
      admin: preference,
      agent: preference,
      user: preference,
    },
    additionalRecipients: {
      events: preference.events,
      channels: preference.channels,
      userIds: ['admin-1234'],
      emails: ['alerts@example.com'],
    },
  };
  const legacySettings = {
    events: preference.events,
    channels: preference.channels,
    userIds: ['admin-1234'],
    emails: ['alerts@example.com'],
  };

  await assertSucceeds(setDoc(doc(admin, 'companyNotificationSettings/1234'), {
    companyId: '1234',
    settings,
    updatedAt: serverTimestamp(),
  }));
  await assertFails(setDoc(doc(agent, 'companyNotificationSettings/1234'), {
    companyId: '1234',
    settings,
    updatedAt: serverTimestamp(),
  }));
  await assertFails(setDoc(doc(admin, 'companyNotificationSettings/5678'), {
    companyId: '5678',
    settings,
    updatedAt: serverTimestamp(),
  }));
  await assertFails(setDoc(doc(admin, 'companyNotificationSettings/1234'), {
    companyId: '1234',
    settings: {
      ...settings,
      roles: { ...settings.roles, agent: { ...preference, channels: { email: 'yes', inApp: true } } },
    },
    updatedAt: serverTimestamp(),
  }));
  await assertSucceeds(setDoc(doc(admin, 'companyNotificationSettings/1234'), {
    companyId: '1234',
    settings: legacySettings,
    updatedAt: serverTimestamp(),
  }));
});

test('users can read their own notifications and only mark them read', async () => {
  await testEnvironment.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    await Promise.all([
      setDoc(doc(db, 'users/agent-1234/notifications/own'), {
        companyId: '1234',
        eventType: 'newTicket',
        title: 'Nueva solicitud',
        message: 'Se creó una solicitud.',
        relatedRecordId: 'ticket-123',
        read: false,
        createdAt: serverTimestamp(),
      }),
      setDoc(doc(db, 'users/admin-1234/notifications/other'), {
        companyId: '1234',
        eventType: 'newTicket',
        title: 'Nueva solicitud',
        message: 'Se creó una solicitud.',
        relatedRecordId: 'ticket-123',
        read: false,
        createdAt: serverTimestamp(),
      }),
    ]);
  });
  const agent = testEnvironment.authenticatedContext('agent-1234', {
    active: true,
    role: 'agent',
    companyId: '1234',
  }).firestore();

  await assertSucceeds(getDocs(query(
    collection(agent, 'users/agent-1234/notifications'),
    orderBy('createdAt', 'desc'),
  )));
  await assertSucceeds(getDoc(doc(agent, 'users/agent-1234/notifications/own')));
  await assertFails(getDoc(doc(agent, 'users/admin-1234/notifications/other')));
  await assertFails(setDoc(doc(agent, 'users/agent-1234/notifications/fake'), {
    companyId: '1234',
    eventType: 'newTicket',
    title: 'Aviso falso',
    message: 'No autorizado.',
    relatedRecordId: 'ticket-123',
    read: false,
    createdAt: serverTimestamp(),
  }));
  await assertSucceeds(updateDoc(doc(agent, 'users/agent-1234/notifications/own'), {
    read: true,
    readAt: serverTimestamp(),
  }));
  await assertFails(updateDoc(doc(agent, 'users/agent-1234/notifications/own'), {
    title: 'Contenido alterado',
  }));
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

test('requires valid notification markers and admin authorization for ticket assignment changes', async () => {
  await testEnvironment.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    await Promise.all([
      setDoc(doc(db, 'companySettings/1234'), {
        supportUserIds: ['agent-1234'],
        ticketTeams: {},
      }),
      ...['status', 'assignment', 'missing-marker', 'priority'].map((id) => (
        setDoc(doc(db, `tickets/${id}`), {
          companyId: '1234',
          status: 'abierto',
          priority: 'media',
          assignedTo: null,
          assignedToIds: [],
          assignedTeamIds: [],
        })
      )),
    ]);
  });
  const agent = testEnvironment.authenticatedContext('agent-1234', {
    active: true,
    role: 'agent',
    companyId: '1234',
  }).firestore();
  const admin = testEnvironment.authenticatedContext('admin-1234', {
    active: true,
    role: 'admin',
    companyId: '1234',
    mfaVerified: true,
    mfaVerifiedAt: Date.now(),
  }).firestore();
  const eventId = 'c0a80123-4567-489a-8abc-0123456789ab';

  await assertSucceeds(updateDoc(doc(agent, 'tickets/status'), {
    status: 'progreso',
    closedAt: null,
    updatedAt: serverTimestamp(),
    lastNotificationEventId: eventId,
    lastNotificationEventType: 'statusChange',
    lastNotificationActorUid: 'agent-1234',
  }));
  await assertFails(updateDoc(doc(agent, 'tickets/assignment'), {
    assignedTo: 'agent-1234',
    assignedToIds: ['agent-1234'],
    assignedTeamIds: [],
    updatedAt: serverTimestamp(),
    lastNotificationEventId: eventId,
    lastNotificationEventType: 'assignment',
    lastNotificationActorUid: 'agent-1234',
  }));
  await assertSucceeds(updateDoc(doc(admin, 'tickets/assignment'), {
    assignedTo: 'agent-1234',
    assignedToIds: ['agent-1234'],
    assignedTeamIds: [],
    updatedAt: serverTimestamp(),
    lastNotificationEventId: eventId,
    lastNotificationEventType: 'assignment',
    lastNotificationActorUid: 'admin-1234',
  }));
  await assertFails(updateDoc(doc(agent, 'tickets/missing-marker'), {
    status: 'progreso',
    closedAt: null,
    updatedAt: serverTimestamp(),
  }));
  await assertFails(updateDoc(doc(agent, 'tickets/priority'), {
    priority: 'alta',
    updatedAt: serverTimestamp(),
    lastNotificationEventId: eventId,
    lastNotificationEventType: 'statusChange',
    lastNotificationActorUid: 'other-user',
  }));
});

test('allows an audited ticket cancellation once and blocks later changes and comments', async () => {
  await testEnvironment.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    await Promise.all([
      setDoc(doc(db, 'tickets/cancellable'), {
        companyId: '1234',
        status: 'abierto',
        priority: 'media',
        createdBy: 'agent-1234',
      }),
      setDoc(doc(db, 'tickets/already-resolved'), {
        companyId: '1234',
        status: 'resuelto',
        priority: 'media',
      }),
      setDoc(doc(db, 'tickets/missing-reason'), {
        companyId: '1234',
        status: 'abierto',
        priority: 'media',
      }),
    ]);
  });
  const agent = testEnvironment.authenticatedContext('agent-1234', {
    active: true,
    role: 'agent',
    companyId: '1234',
  }).firestore();
  const cancellation = {
    status: 'anulado',
    cancelledAt: serverTimestamp(),
    cancelledByUid: 'agent-1234',
    cancelledByName: 'Agent Example',
    cancellationReason: 'Solicitud duplicada',
    closedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    lastNotificationEventId: 'c0a80123-4567-489a-8abc-0123456789ab',
    lastNotificationEventType: 'statusChange',
    lastNotificationActorUid: 'agent-1234',
  };

  await assertSucceeds(updateDoc(doc(agent, 'tickets/cancellable'), cancellation));
  await assertFails(updateDoc(doc(agent, 'tickets/cancellable'), {
    status: 'abierto',
    closedAt: null,
    updatedAt: serverTimestamp(),
    lastNotificationEventId: 'c0a80123-4567-489a-8abc-0123456789ac',
    lastNotificationEventType: 'statusChange',
    lastNotificationActorUid: 'agent-1234',
  }));
  await assertFails(setDoc(doc(agent, 'tickets/cancellable/comments/new-comment'), {
    authorId: 'agent-1234',
    authorName: 'Agent Example',
    text: 'Comentario posterior',
    createdAt: serverTimestamp(),
  }));
  await assertFails(updateDoc(doc(agent, 'tickets/already-resolved'), cancellation));
  await assertFails(updateDoc(doc(agent, 'tickets/already-resolved'), {
    status: 'anulado',
    cancelledAt: serverTimestamp(),
    cancelledByUid: 'agent-1234',
    cancelledByName: 'Agent Example',
    cancellationReason: '   ',
    closedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    lastNotificationEventId: 'c0a80123-4567-489a-8abc-0123456789ab',
    lastNotificationEventType: 'statusChange',
    lastNotificationActorUid: 'agent-1234',
  }));
  await assertFails(updateDoc(doc(agent, 'tickets/missing-reason'), {
    ...cancellation,
    lastNotificationEventId: 'c0a80123-4567-489a-8abc-0123456789ad',
    cancellationReason: '   ',
  }));
});

test('allows staff to link tickets only to equipment in their company', async () => {
  await testEnvironment.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    await Promise.all([
      setDoc(doc(db, 'companies/1234/inventoryAssets/asset-123'), { name: 'Laptop', assetTag: 'IT-12345678' }),
      setDoc(doc(db, 'companies/5678/inventoryAssets/asset-5678'), { name: 'Other company laptop' }),
      setDoc(doc(db, 'tickets/ticket-123'), {
        companyId: '1234',
        status: 'abierto',
        priority: 'media',
      }),
      setDoc(doc(db, 'users/requester-1234'), {
        uid: 'requester-1234',
        name: 'Requester Example',
        active: true,
        role: 'user',
        companyId: '1234',
      }),
    ]);
  });

  const agent = testEnvironment.authenticatedContext('agent-1234', {
    active: true,
    role: 'agent',
    companyId: '1234',
  }).firestore();
  const requester = testEnvironment.authenticatedContext('requester-1234', {
    active: true,
    role: 'user',
    companyId: '1234',
  }).firestore();

  await assertSucceeds(getDocs(query(
    collection(agent, 'tickets'),
    where('companyId', '==', '1234'),
    where('linkedAssetId', '==', 'asset-123'),
  )));
  await assertSucceeds(getDocs(query(
    collection(requester, 'tickets'),
    where('companyId', '==', '1234'),
    where('linkedAssetId', '==', 'asset-123'),
    where('createdBy', '==', 'requester-1234'),
  )));
  await assertFails(getDocs(query(
    collection(requester, 'tickets'),
    where('companyId', '==', '1234'),
    where('linkedAssetId', '==', 'asset-123'),
  )));
  await assertSucceeds(updateDoc(doc(agent, 'tickets/ticket-123'), {
    linkedAssetId: 'asset-123',
    updatedAt: serverTimestamp(),
  }));
  await assertFails(updateDoc(doc(agent, 'tickets/ticket-123'), {
    linkedAssetId: 'asset-5678',
    updatedAt: serverTimestamp(),
  }));
  await assertFails(updateDoc(doc(agent, 'tickets/ticket-123'), {
    linkedAssetId: 'missing-asset',
    updatedAt: serverTimestamp(),
  }));
  await assertFails(updateDoc(doc(requester, 'tickets/ticket-123'), {
    linkedAssetId: null,
    updatedAt: serverTimestamp(),
  }));
  await assertSucceeds(updateDoc(doc(agent, 'tickets/ticket-123'), {
    linkedAssetId: null,
    updatedAt: serverTimestamp(),
  }));
});

test('keeps ticket counters isolated per company and strictly sequential', async () => {
  await testEnvironment.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    await Promise.all([
      setDoc(doc(db, 'users/agent-5678'), {
        uid: 'agent-5678',
        name: 'Other Agent',
        active: true,
        role: 'agent',
        companyId: '5678',
      }),
      setDoc(doc(db, 'companySettings/1234'), {
        ticketCategories: { 'Soporte TI': { General: ['Otro'] } },
        ticketTeams: {},
        ticketRouting: {},
        supportUserIds: [],
      }),
    ]);
  });
  const agent = testEnvironment.authenticatedContext('agent-1234', {
    active: true,
    role: 'agent',
    companyId: '1234',
  }).firestore();
  const otherCompanyAgent = testEnvironment.authenticatedContext('agent-5678', {
    active: true,
    role: 'agent',
    companyId: '5678',
  }).firestore();

  const createTicket = (ticketId, ticketNumber) => runTransaction(agent, async (transaction) => {
    const counterRef = doc(agent, 'companies/1234/ticketCounters/tickets');
    const counter = await transaction.get(counterRef);
    transaction.set(counterRef, {
      companyId: '1234',
      lastNumber: ticketNumber,
      lastTicketId: ticketId,
      updatedAt: serverTimestamp(),
    });
    transaction.set(doc(agent, `tickets/${ticketId}`), {
      companyId: '1234',
      companyCode: 'VSA',
      ticketNumber,
      title: 'Test request',
      description: '',
      category: 'Soporte TI',
      categoryType: 'General',
      issue: 'Otro',
      priority: 'media',
      status: 'abierto',
      createdBy: 'agent-1234',
      createdByName: 'Agent Example',
      assignedTo: null,
      assignedToIds: [],
      assignedTeamIds: [],
      createdAt: serverTimestamp(),
      dueDate: '2026-12-03',
      updatedAt: serverTimestamp(),
      closedAt: null,
    });
    assert.ok(counter.exists() || ticketNumber === 1);
  });

  await assertSucceeds(createTicket('ticket-one', 1));
  await assertSucceeds(createTicket('ticket-two', 2));
  await assertFails(createTicket('ticket-four', 4));
  await assertFails(getDoc(doc(otherCompanyAgent, 'companies/1234/ticketCounters/tickets')));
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
      setDoc(doc(db, 'tickets/ticket-archive'), {
        companyId: '1234',
        status: 'abierto',
        priority: 'media',
      }),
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

  const assetRef = doc(agent, 'companies/1234/inventoryAssets/asset-123');
  await assertFails(updateDoc(assetRef, {
    archivedAt: serverTimestamp(),
    archivedByUid: 'agent-1234',
    archivedByName: 'Agent Example',
    archiveReason: 'Retirado por reemplazo',
    archiveEventId: 'missing-event',
    updatedAt: serverTimestamp(),
  }));
  const archiveId = 'entry-archive';
  const archiveBatch = writeBatch(agent);
  archiveBatch.update(assetRef, {
    archivedAt: serverTimestamp(),
    archivedByUid: 'agent-1234',
    archivedByName: 'Agent Example',
    archiveReason: 'Retirado por reemplazo',
    archiveEventId: archiveId,
    updatedAt: serverTimestamp(),
  });
  archiveBatch.set(doc(agent, `companies/1234/inventoryAssets/asset-123/history/${archiveId}`), {
    type: 'archived',
    description: 'Retirado por reemplazo',
    actorUid: 'agent-1234',
    actorName: 'Agent Example',
    createdAt: serverTimestamp(),
  });
  await assertSucceeds(archiveBatch.commit());
  await assertFails(updateDoc(assetRef, {
    archiveReason: 'Motivo modificado',
    updatedAt: serverTimestamp(),
  }));
  await assertFails(updateDoc(doc(agent, 'tickets/ticket-archive'), {
    linkedAssetId: 'asset-123',
    updatedAt: serverTimestamp(),
  }));
  const restoreId = 'entry-restore';
  const restoreBatch = writeBatch(agent);
  restoreBatch.update(assetRef, {
    archivedAt: deleteField(),
    archivedByUid: deleteField(),
    archivedByName: deleteField(),
    archiveReason: deleteField(),
    archiveEventId: deleteField(),
    restoreEventId: restoreId,
    updatedAt: serverTimestamp(),
  });
  restoreBatch.set(doc(agent, `companies/1234/inventoryAssets/asset-123/history/${restoreId}`), {
    type: 'restored',
    description: 'Equipo reintegrado al inventario',
    actorUid: 'agent-1234',
    actorName: 'Agent Example',
    createdAt: serverTimestamp(),
  });
  await assertSucceeds(restoreBatch.commit());
  await assertSucceeds(updateDoc(doc(agent, 'tickets/ticket-archive'), {
    linkedAssetId: 'asset-123',
    updatedAt: serverTimestamp(),
  }));
});

const paymentDoc = {
  companyId: '1234',
  companyName: 'Empresa 1234',
  amount: 50,
  currency: 'USD',
  paidAt: '2026-12-13',
  method: 'Transferencia',
  reference: 'REF-1',
  note: '',
  receiptName: '',
  status: 'Pendiente',
  source: 'Cenit',
  reportedByUid: 'agent-1234',
  reportedByName: 'Agent Example',
};

test('allows a tenant member to report a payment and blocks approval or cross-tenant reads', async () => {
  await testEnvironment.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    await Promise.all([
      setDoc(doc(db, 'companies/1234'), { name: 'Empresa 1234' }, { merge: true }),
      setDoc(doc(db, 'paymentReports/report-1'), { ...paymentDoc, createdAt: new Date() }),
    ]);
  });
  const agent = testEnvironment.authenticatedContext('agent-1234', {
    active: true,
    role: 'agent',
    companyId: '1234',
  }).firestore();
  const otherTenantAgent = testEnvironment.authenticatedContext('agent-5678', {
    active: true,
    role: 'agent',
    companyId: '5678',
  }).firestore();

  await assertSucceeds(setDoc(doc(agent, 'paymentReports/new-report'), {
    ...paymentDoc,
    createdAt: serverTimestamp(),
  }));
  await assertSucceeds(getDocs(query(collection(agent, 'paymentReports'), where('companyId', '==', '1234'))));
  await assertFails(getDoc(doc(otherTenantAgent, 'paymentReports/report-1')));
  await assertFails(setDoc(doc(agent, 'paymentReports/invalid-report'), {
    ...paymentDoc,
    status: 'Aprobado',
    createdAt: serverTimestamp(),
  }));
  await assertFails(updateDoc(doc(agent, 'paymentReports/report-1'), {
    status: 'Aprobado',
    reviewedAt: serverTimestamp(),
    reviewedByUid: 'agent-1234',
    reviewedByName: 'Agent Example',
    reviewNote: '',
  }));
});

test('allows the platform admin to list and review payments and manage subscriptions', async () => {
  await testEnvironment.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    await Promise.all([
      setDoc(doc(db, 'companies/2391046346'), { active: true, name: 'Vendors, S.A.', platformOwner: true }),
      setDoc(doc(db, 'users/platform-admin'), {
        uid: 'platform-admin',
        name: 'Platform Admin',
        active: true,
        role: 'admin',
        companyId: '2391046346',
      }),
      setDoc(doc(db, 'paymentReports/report-2'), { ...paymentDoc, createdAt: new Date() }),
    ]);
  });
  const platform = testEnvironment.authenticatedContext('platform-admin', {
    active: true,
    role: 'admin',
    companyId: '2391046346',
    platformAdmin: true,
    mfaVerified: true,
    mfaVerifiedAt: Date.now(),
  }).firestore();
  const agent = testEnvironment.authenticatedContext('agent-1234', {
    active: true,
    role: 'agent',
    companyId: '1234',
  }).firestore();

  await assertSucceeds(getDocs(collection(platform, 'paymentReports')));
  await assertSucceeds(updateDoc(doc(platform, 'paymentReports/report-2'), {
    status: 'Aprobado',
    reviewedAt: serverTimestamp(),
    reviewedByUid: 'platform-admin',
    reviewedByName: 'Platform Admin',
    reviewNote: 'Verificado',
  }));
  await assertSucceeds(setDoc(doc(platform, 'paymentSubscriptions/1234'), {
    companyId: '1234',
    planId: 'profesional',
    dueDate: '2027-01-01',
    updatedAt: serverTimestamp(),
    updatedByUid: 'platform-admin',
    updatedByName: 'Platform Admin',
  }));
  await assertFails(updateDoc(doc(agent, 'paymentReports/report-2'), {
    status: 'Rechazado',
    reviewedAt: serverTimestamp(),
    reviewedByUid: 'agent-1234',
    reviewedByName: 'Agent Example',
    reviewNote: '',
  }));
  await assertFails(setDoc(doc(agent, 'paymentSubscriptions/1234'), {
    companyId: '1234',
    planId: 'empresarial',
    dueDate: '2027-02-01',
    updatedAt: serverTimestamp(),
  }));
});

const contractDoc = {
  companyId: '1234',
  companyName: 'Empresa 1234',
  app: 'Cenit',
  title: 'Soporte anual',
  amount: 50,
  currency: 'USD',
  billingCycle: 'Mensual',
  startDate: '2026-12-01',
  endDate: '',
  status: 'Borrador',
  description: '',
  clauses: '',
  clientEmail: '',
  createdByUid: 'platform-admin',
  createdByName: 'Platform Admin',
  sentAt: null,
  sentTo: '',
};

test('allows platform admins to create service contracts and tenants to read their own', async () => {
  await testEnvironment.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    await Promise.all([
      setDoc(doc(db, 'companies/1234'), { name: 'Empresa 1234' }, { merge: true }),
      setDoc(doc(db, 'companies/2391046346'), { active: true, name: 'Vendors, S.A.', platformOwner: true }),
      setDoc(doc(db, 'users/platform-admin'), {
        uid: 'platform-admin',
        name: 'Platform Admin',
        active: true,
        role: 'admin',
        companyId: '2391046346',
      }),
    ]);
  });
  const platform = testEnvironment.authenticatedContext('platform-admin', {
    active: true,
    role: 'admin',
    companyId: '2391046346',
    platformAdmin: true,
    mfaVerified: true,
    mfaVerifiedAt: Date.now(),
  }).firestore();
  const agent = testEnvironment.authenticatedContext('agent-1234', {
    active: true,
    role: 'agent',
    companyId: '1234',
  }).firestore();
  const otherTenantAgent = testEnvironment.authenticatedContext('agent-5678', {
    active: true,
    role: 'agent',
    companyId: '5678',
  }).firestore();

  await assertSucceeds(setDoc(doc(platform, 'serviceContracts/contract-1'), {
    ...contractDoc,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  }));
  await assertSucceeds(getDoc(doc(agent, 'serviceContracts/contract-1')));
  await assertFails(getDoc(doc(otherTenantAgent, 'serviceContracts/contract-1')));
  await assertFails(setDoc(doc(agent, 'serviceContracts/contract-2'), {
    ...contractDoc,
    createdByUid: 'agent-1234',
    createdByName: 'Agent Example',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  }));
  await assertSucceeds(updateDoc(doc(platform, 'serviceContracts/contract-1'), {
    status: 'Activo',
    updatedAt: serverTimestamp(),
  }));
  await assertFails(updateDoc(doc(agent, 'serviceContracts/contract-1'), {
    status: 'Cancelado',
    updatedAt: serverTimestamp(),
  }));
});

test('allows platform admins to issue and settle contract invoices and tenants to read them', async () => {
  await testEnvironment.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    await Promise.all([
      setDoc(doc(db, 'companies/1234'), { name: 'Empresa 1234' }, { merge: true }),
      setDoc(doc(db, 'companies/2391046346'), { active: true, name: 'Vendors, S.A.', platformOwner: true }),
      setDoc(doc(db, 'users/platform-admin'), {
        uid: 'platform-admin',
        name: 'Platform Admin',
        active: true,
        role: 'admin',
        companyId: '2391046346',
      }),
    ]);
  });
  const platform = testEnvironment.authenticatedContext('platform-admin', {
    active: true,
    role: 'admin',
    companyId: '2391046346',
    platformAdmin: true,
    mfaVerified: true,
    mfaVerifiedAt: Date.now(),
  }).firestore();
  const agent = testEnvironment.authenticatedContext('agent-1234', {
    active: true,
    role: 'agent',
    companyId: '1234',
  }).firestore();

  const invoiceData = {
    contractId: 'contract-1',
    companyId: '1234',
    companyName: 'Empresa 1234',
    invoiceNumber: 'FAC-202612-00001',
    period: '2026-12',
    amount: 50,
    currency: 'USD',
    issueDate: '2026-12-01',
    dueDate: '2026-12-15',
    status: 'Pendiente',
    paidAt: null,
    notes: '',
    createdByUid: 'platform-admin',
    createdByName: 'Platform Admin',
  };
  await assertSucceeds(setDoc(doc(platform, 'contractInvoices/invoice-1'), {
    ...invoiceData,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  }));
  await assertSucceeds(getDoc(doc(agent, 'contractInvoices/invoice-1')));
  await assertFails(updateDoc(doc(agent, 'contractInvoices/invoice-1'), {
    status: 'Pagada',
    paidAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  }));
  await assertSucceeds(updateDoc(doc(platform, 'contractInvoices/invoice-1'), {
    status: 'Pagada',
    paidAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  }));
});


