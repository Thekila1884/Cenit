export function newAuditLogRef(db) {
  return db.collection('auditLogs').doc();
}

export function createAuditLogEntry(
  FieldValue,
  { actorUid, companyId, action, targetType, targetId, details = {} },
) {
  return {
    actorUid,
    companyId,
    action,
    targetType,
    targetId,
    details,
    createdAt: FieldValue.serverTimestamp(),
  };
}
