import { prisma } from './prisma.js';

/**
 * Writes an administrative audit entry. Never pass secrets, passwords, tokens,
 * private messages, or raw provider credentials in metadata.
 */
export async function writeAudit({
  adminId = null,
  action,
  entityType = null,
  entityId = null,
  description,
  metadata = null,
  req = null,
}) {
  try {
    return await prisma.auditLog.create({
      data: {
        adminId,
        action,
        entityType,
        entityId: entityId == null ? null : String(entityId),
        description,
        metadata: metadata ?? undefined,
        ipAddress: req?.ip || null,
        userAgent: req?.get?.('user-agent')?.slice(0, 500) || null,
      },
    });
  } catch (error) {
    // Audit failure must never leak or crash a completed business operation,
    // but it should be visible in server logs.
    console.error('[audit] failed to write entry', { action, error: error.message });
    return null;
  }
}
