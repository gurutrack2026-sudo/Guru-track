import { env } from '../config/env.js';
import { User } from '../models/User.js';
import { ClassRoom } from '../models/ClassRoom.js';
import { CardTemplate } from '../models/CardTemplate.js';
import { buildBuiltInTemplates } from './defaultTemplates.js';
import { recordAudit } from './audit.js';
import { hashPassword, maskEmail } from './password.js';

/**
 * Creates the initial SUPER_ADMIN from environment variables if none exists.
 * Never exposes any public route for creating Super Admins and never uses
 * a hard-coded default password.
 */
export async function bootstrapSuperAdmin() {
  const existing = await User.findOne({ role: 'SUPER_ADMIN' }).select('_id');
  if (existing) return existing;

  if (!env.superAdminEmail || !env.superAdminPassword) {
    console.warn(
      '[Bootstrap] No SUPER_ADMIN exists and SUPER_ADMIN_EMAIL / SUPER_ADMIN_PASSWORD are not set.'
    );
    return null;
  }

  if (env.superAdminPassword.length < 8) {
    console.warn(
      '[Bootstrap] SUPER_ADMIN_PASSWORD must be at least 8 characters. Skipping bootstrap.'
    );
    return null;
  }

  const passwordHash = await hashPassword(env.superAdminPassword);
  const admin = await User.create({
    schoolId: null,
    email: env.superAdminEmail,
    passwordHash,
    fullName: env.superAdminName,
    role: 'SUPER_ADMIN',
    status: 'ACTIVE',
  });

  await recordAudit({
    actor: admin,
    action: 'SUPER_ADMIN_BOOTSTRAP',
    entityType: 'User',
    entityId: admin._id,
    summary: `Bootstrapped initial Super Admin (${maskEmail(admin.email)})`,
  });

  console.log(`[Bootstrap] Created initial Super Admin (${maskEmail(admin.email)}).`);
  return admin;
}

/**
 * Ensures a school has at least the 3 built-in templates and an activeTemplateId.
 */
export async function ensureSchoolTemplates(school) {
  const existingCount = await CardTemplate.countDocuments({ schoolId: school._id });
  if (existingCount === 0) {
    const created = await CardTemplate.insertMany(buildBuiltInTemplates(school._id));
    if (!school.activeTemplateId && created[0]) {
      school.activeTemplateId = created[0]._id;
      await school.save();
    }
    return created;
  }
  if (!school.activeTemplateId) {
    const first = await CardTemplate.findOne({ schoolId: school._id }).sort({ createdAt: 1 });
    if (first) {
      school.activeTemplateId = first._id;
      await school.save();
    }
  }
  return CardTemplate.find({ schoolId: school._id }).sort({ createdAt: 1 });
}

/**
 * Ensures a newly created (or empty) school starts with Standard 1–10 (Divisions A, B)
 * so Principals can immediately assign Class Teachers and add/import students.
 * Safe & idempotent: never modifies schools that already have classes configured.
 */
export async function ensureSchoolDefaultClasses(school) {
  const existingCount = await ClassRoom.countDocuments({ schoolId: school._id });
  if (existingCount > 0) {
    return {
      classes: await ClassRoom.find({ schoolId: school._id })
        .sort({ numericOrder: 1, name: 1 })
        .lean(),
      createdCount: 0,
    };
  }

  const academicYear = school.currentAcademicYear || '2026-27';
  const docs = Array.from({ length: 10 }, (_, idx) => ({
    schoolId: school._id,
    name: `Standard ${idx + 1}`,
    numericOrder: idx + 1,
    divisions: ['A', 'B'],
    academicYear,
    isActive: true,
  }));

  const created = await ClassRoom.insertMany(docs);
  return {
    classes: created.map((c) => (typeof c.toObject === 'function' ? c.toObject() : c)),
    createdCount: created.length,
  };
}
