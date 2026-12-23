import { AuditLog } from '../models/AuditLog.js';

const FORBIDDEN_KEY_PATTERN =
  /password|secret|token|authorization|cookie|hash|photo|buffer|base64|apikey|api_key/i;

function sanitizeMetadata(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return {};
  }
  const out = {};
  for (const [k, v] of Object.entries(input)) {
    if (FORBIDDEN_KEY_PATTERN.test(k)) continue;
    if (v === null || v === undefined) continue;
    if (typeof v === 'string') {
      out[k] = v.slice(0, 200);
    } else if (typeof v === 'number' || typeof v === 'boolean') {
      out[k] = v;
    } else if (Array.isArray(v)) {
      out[k] = v.slice(0, 20).map((item) =>
        typeof item === 'string' || typeof item === 'number' || typeof item === 'boolean'
          ? item
          : '[redacted]'
      );
    }
  }
  return out;
}

export async function recordAudit({
  schoolId = null,
  actor = null,
  actorEmailOverride = '',
  actorRoleOverride = '',
  action,
  entityType = '',
  entityId = '',
  summary,
  metadata = {},
}) {
  try {
    await AuditLog.create({
      schoolId: schoolId || actor?.schoolId || null,
      actorUserId: actor?._id || actor?.id || null,
      actorEmail: actorEmailOverride || actor?.email || 'system',
      actorRole: actorRoleOverride || actor?.role || 'SYSTEM',
      action,
      entityType,
      entityId: entityId ? String(entityId) : '',
      summary: String(summary || '').slice(0, 400),
      metadata: sanitizeMetadata(metadata),
    });
  } catch (err) {
    console.error('[AuditLog] Failed to record audit entry:', err.message);
  }
}
