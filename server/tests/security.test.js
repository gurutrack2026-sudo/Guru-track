import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import net from 'node:net';
import bcrypt from 'bcryptjs';

const TEST_PORT_MONGO = await getFreePort();
process.env.NODE_ENV = 'test';
process.env.MONGODB_URI = `mongodb://127.0.0.1:${TEST_PORT_MONGO}/identicard_sec_test`;
process.env.FILE_SIGNING_SECRET = 'sec-test-file-signing-secret-minimum-32-chars';
process.env.SUPER_ADMIN_EMAIL = 'superadmin@identicard.demo';
process.env.SUPER_ADMIN_PASSWORD = 'DemoPass@2026';
process.env.DEMO_SEED_PASSWORD = 'DemoPass@2026';
// Explicitly keep demo reset disabled to verify generic non-enumerating forgot-password response
process.env.ALLOW_DEMO_RESET_LINK = 'false';
process.env.FRONTEND_URL = 'http://localhost:5173';
process.env.COOKIE_SECURE = 'false';
process.env.RATE_LIMIT_LOGIN_ACCOUNT_MAX = '4';
process.env.RATE_LIMIT_LOGIN_IP_MAX = '50';

const { connectDB, disconnectDB } = await import('../src/config/db.js');
const { createApp } = await import('../src/app.js');
const { seedDemoDatabase } = await import('../src/scripts/seed.js');
const { User } = await import('../src/models/User.js');
const { Session } = await import('../src/models/Session.js');
const { Student } = await import('../src/models/Student.js');
const { AuditLog } = await import('../src/models/AuditLog.js');

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
    srv.on('error', reject);
  });
}

function findMongodExe() {
  const candidates = [
    'C:\\Program Files\\MongoDB\\Server\\8.3\\bin\\mongod.exe',
    'C:\\Program Files\\MongoDB\\Server\\8.0\\bin\\mongod.exe',
    'C:\\Program Files\\MongoDB\\Server\\7.0\\bin\\mongod.exe',
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  return 'mongod';
}

function waitForPort(port, timeoutMs = 15000) {
  const start = Date.now();
  return new Promise((resolve, reject) => {
    const tryConnect = () => {
      const sock = net.connect(port, '127.0.0.1');
      sock.once('connect', () => {
        sock.destroy();
        resolve();
      });
      sock.once('error', () => {
        sock.destroy();
        if (Date.now() - start > timeoutMs) {
          reject(new Error(`Timed out waiting for port ${port}`));
        } else {
          setTimeout(tryConnect, 250);
        }
      });
    };
    tryConnect();
  });
}

let mongodProc = null;
let mongoDataDir = null;
let httpServer = null;
let baseUrl = '';
let schoolAId = '';
let schoolBId = '';

function extractCookie(headers) {
  const list = typeof headers.getSetCookie === 'function' ? headers.getSetCookie() : [];
  for (const entry of list) {
    const pair = entry.split(';')[0];
    if (pair.startsWith('identicard_sid=')) return pair;
  }
  return '';
}

async function api(pathUrl, { method = 'GET', session, body, formData, headers: extra = {}, raw = false } = {}) {
  const headers = { ...extra };
  if (session?.cookie) headers.Cookie = session.cookie;
  if (
    session?.csrfToken &&
    ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method.toUpperCase()) &&
    !Object.prototype.hasOwnProperty.call(extra, 'X-CSRF-Token')
  ) {
    headers['X-CSRF-Token'] = session.csrfToken;
  }
  let payload = body;
  if (formData) {
    payload = formData;
  } else if (body && typeof body === 'object') {
    headers['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  const res = await fetch(`${baseUrl}${pathUrl}`, { method, headers, body: payload });
  const cookie = extractCookie(res.headers);
  if (raw) {
    return { status: res.status, headers: res.headers, buffer: Buffer.from(await res.arrayBuffer()), cookie };
  }
  const data = await res.json().catch(() => ({}));
  return { status: res.status, headers: res.headers, data, cookie };
}

async function login(email, password = process.env.DEMO_SEED_PASSWORD) {
  const res = await api('/api/auth/login', {
    method: 'POST',
    body: { email, password },
  });
  return {
    status: res.status,
    data: res.data,
    headers: res.headers,
    session: { cookie: res.cookie, csrfToken: res.data?.csrfToken },
  };
}

test.before(async () => {
  mongoDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'identicard-sec-'));
  mongodProc = spawn(
    findMongodExe(),
    ['--dbpath', mongoDataDir, '--port', String(TEST_PORT_MONGO), '--bind_ip', '127.0.0.1'],
    { stdio: 'ignore' }
  );
  await waitForPort(TEST_PORT_MONGO, 20000);
  await connectDB(process.env.MONGODB_URI);
  const seeded = await seedDemoDatabase();
  schoolAId = seeded.schoolId;

  const app = createApp();
  const apiPort = await getFreePort();
  httpServer = app.listen(apiPort, '127.0.0.1');
  baseUrl = `http://127.0.0.1:${apiPort}`;

  // Provision School B and its Principal via Super Admin
  const sa = await login('superadmin@identicard.demo');
  assert.equal(sa.status, 200);
  const sB = await api('/api/super-admin/schools', {
    method: 'POST',
    session: sa.session,
    body: { name: 'RIVAL TENANT SCHOOL', code: 'RIVAL01', currentAcademicYear: '2026-27' },
  });
  assert.equal(sB.status, 201);
  schoolBId = sB.data.school._id;

  const pB = await api('/api/super-admin/principals/invite', {
    method: 'POST',
    session: sa.session,
    body: {
      schoolId: schoolBId,
      fullName: 'School B Principal',
      email: 'principal@rival.demo',
      initialPassword: 'RivalPassword@2026',
    },
  });
  assert.equal(pB.status, 201);
});

test.after(async () => {
  await disconnectDB();
  if (httpServer) await new Promise((r) => httpServer.close(r));
  if (mongodProc && !mongodProc.killed) {
    mongodProc.kill();
    await new Promise((r) => setTimeout(r, 600));
  }
  if (mongoDataDir && fs.existsSync(mongoDataDir)) {
    fs.rmSync(mongoDataDir, { recursive: true, force: true });
  }
});

test('S1. Security headers, CORS allowlist, and unauthenticated access denial', async () => {
  const health = await api('/api/health', {
    headers: { Origin: 'https://evil.example.com' },
  });
  assert.equal(health.status, 200);
  assert.equal(health.headers.get('access-control-allow-origin'), null);
  assert.equal(health.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(health.headers.get('x-powered-by'), null);
  assert.ok(health.headers.get('content-security-policy'));

  const allowedCors = await api('/api/health', {
    headers: { Origin: 'http://localhost:5173' },
  });
  assert.equal(allowedCors.headers.get('access-control-allow-origin'), 'http://localhost:5173');
  assert.equal(allowedCors.headers.get('access-control-allow-credentials'), 'true');

  // Every private endpoint must deny unauthenticated callers with 401
  const protectedEndpoints = [
    ['GET', '/api/auth/me'],
    ['GET', '/api/super-admin/overview'],
    ['GET', '/api/school/dashboard'],
    ['GET', '/api/staff'],
    ['GET', '/api/classes'],
    ['GET', '/api/students'],
    ['GET', '/api/templates'],
    ['GET', '/api/audit-logs'],
    ['GET', '/api/backup/history'],
    ['POST', '/api/backup/export'],
    ['POST', '/api/pdf/class-grid'],
    ['GET', '/api/files/gridfs%3A000000000000000000000000'],
  ];
  for (const [method, url] of protectedEndpoints) {
    const res = await api(url, { method });
    assert.equal(res.status, 401, `Expected 401 for unauthenticated ${method} ${url}, got ${res.status}`);
  }
});

test('S2. Password storage uses Argon2id and transparently upgrades legacy bcrypt hashes', async () => {
  const principalDoc = await User.findOne({ email: 'principal@hollyfaith.demo' }).select('+passwordHash');
  assert.ok(principalDoc.passwordHash.startsWith('$argon2id$'), 'Expected Argon2id password hash');

  // Simulate legacy bcrypt user hash and confirm seamless upgrade on login
  const legacyHash = await bcrypt.hash('LegacyPass@2026', 10);
  await User.create({
    schoolId: schoolBId,
    email: 'legacy@rival.demo',
    fullName: 'Legacy User',
    passwordHash: legacyHash,
    role: 'CLERK',
    status: 'ACTIVE',
  });

  const legacyLogin = await login('legacy@rival.demo', 'LegacyPass@2026');
  assert.equal(legacyLogin.status, 200);

  const upgradedDoc = await User.findOne({ email: 'legacy@rival.demo' }).select('+passwordHash');
  assert.ok(
    upgradedDoc.passwordHash.startsWith('$argon2id$'),
    'Legacy bcrypt hash must upgrade to Argon2id after successful login'
  );
});

test('S3. Wrong-role access, CSRF protection, and disallowed Origin denial', async () => {
  const clerk = await login('clerk@hollyfaith.demo');
  assert.equal(clerk.status, 200);

  // Wrong-role access
  assert.equal((await api('/api/super-admin/overview', { session: clerk.session })).status, 403);
  assert.equal((await api('/api/staff', { session: clerk.session })).status, 403);
  assert.equal((await api('/api/backup/export', { method: 'POST', session: clerk.session })).status, 403);
  assert.equal((await api('/api/audit-logs', { session: clerk.session })).status, 403);

  // Missing CSRF token on state-changing cookie-auth request must return 403
  const missingCsrf = await api('/api/classes', {
    method: 'POST',
    session: clerk.session,
    headers: { 'X-CSRF-Token': '' },
    body: { name: 'Standard 11', divisions: ['A'], academicYear: '2026-27' },
  });
  assert.equal(missingCsrf.status, 403);
  assert.equal(missingCsrf.data.error?.code, 'CSRF_INVALID');

  // Disallowed Origin header must be blocked with 403
  const badOrigin = await api('/api/classes', {
    method: 'POST',
    session: clerk.session,
    headers: { Origin: 'https://attacker.example.com' },
    body: { name: 'Standard 11', divisions: ['A'], academicYear: '2026-27' },
  });
  assert.equal(badOrigin.status, 403);
});

test('S4. Cross-school tenant isolation for records, photos, PDFs, audit logs, and spoofed schoolId', async () => {
  const pA = await login('principal@hollyfaith.demo');
  const pB = await login('principal@rival.demo', 'RivalPassword@2026');
  assert.equal(pA.status, 200);
  assert.equal(pB.status, 200);

  const studentA = await Student.findOne({ schoolId: schoolAId, processedPhotoRef: { $ne: null } }).lean();
  assert.ok(studentA);

  // School B cannot read, update, archive, or generate PDF for School A student
  assert.equal((await api(`/api/students/${studentA._id}`, { session: pB.session })).status, 404);
  assert.equal(
    (await api(`/api/students/${studentA._id}/archive`, {
      method: 'PATCH',
      session: pB.session,
      body: { archived: true },
    })).status,
    404
  );
  assert.equal((await api(`/api/pdf/student/${studentA._id}`, { session: pB.session })).status, 404);

  // Browser-supplied schoolId query/body param MUST be ignored for non-Super-Admin
  const spoofedList = await api(`/api/students?schoolId=${schoolAId}`, { session: pB.session });
  assert.equal(spoofedList.status, 200);
  assert.equal(spoofedList.data.students.length, 0);

  // School B cannot fetch School A photo via session cookie or tampered signed URL
  const encodedRef = encodeURIComponent(studentA.processedPhotoRef);
  assert.equal((await api(`/api/files/${encodedRef}`, { session: pB.session })).status, 403);
  assert.equal(
    (await api(`/api/files/${encodedRef}?exp=9999999999&sig=${'a'.repeat(64)}&schoolId=${schoolAId}`)).status,
    403
  );
  assert.equal(
    (await api(`/api/files/${encodedRef}?exp=1&sig=${'a'.repeat(64)}&schoolId=${schoolAId}`)).status,
    403
  );

  // School A principal audit logs must NOT include School B entries
  const auditB = await api('/api/audit-logs', { session: pB.session });
  assert.equal(auditB.status, 200);
  for (const log of auditB.data.logs) {
    assert.equal(String(log.schoolId), String(schoolBId));
  }
});

test('S5. Expired, idle-expired, logged-out, and disabled sessions are denied', async () => {
  // 1) Logout invalidates session server-side
  const clerk = await login('clerk@hollyfaith.demo');
  const out = await api('/api/auth/logout', { method: 'POST', session: clerk.session });
  assert.equal(out.status, 200);
  assert.equal((await api('/api/auth/me', { session: clerk.session })).status, 401);

  // 2) Idle-expired session rejected
  const clerkIdle = await login('clerk@hollyfaith.demo');
  const clerkUser = await User.findOne({ email: 'clerk@hollyfaith.demo' });
  await Session.updateMany(
    { userId: clerkUser._id, revokedAt: null },
    { $set: { idleExpiresAt: new Date(Date.now() - 5000) } }
  );
  assert.equal((await api('/api/auth/me', { session: clerkIdle.session })).status, 401);

  // 3) Absolute-expired session rejected
  const clerkAbs = await login('clerk@hollyfaith.demo');
  await Session.updateMany(
    { userId: clerkUser._id, revokedAt: null },
    { $set: { absoluteExpiresAt: new Date(Date.now() - 5000) } }
  );
  assert.equal((await api('/api/auth/me', { session: clerkAbs.session })).status, 401);

  // 4) Disabling account revokes active session immediately
  const t2 = await login('teacher.std2@hollyfaith.demo');
  const pA = await login('principal@hollyfaith.demo');
  const t2Doc = await User.findOne({ email: 'teacher.std2@hollyfaith.demo' });
  const disableRes = await api(`/api/staff/${t2Doc._id}`, {
    method: 'PATCH',
    session: pA.session,
    body: { status: 'INACTIVE' },
  });
  assert.equal(disableRes.status, 200);
  assert.equal((await api('/api/auth/me', { session: t2.session })).status, 401);

  // Re-enable for clean state
  await api(`/api/staff/${t2Doc._id}`, {
    method: 'PATCH',
    session: pA.session,
    body: { status: 'ACTIVE' },
  });
});

test('S6. Generic non-enumerating responses, SQL/NoSQL injection safety, and upload signature checks', async () => {
  // Generic login error for nonexistent vs wrong password vs inactive
  const unknownLogin = await login('doesnotexist@example.com', 'WrongPass@123');
  const wrongPwLogin = await login('principal@hollyfaith.demo', 'WrongPass@123');
  assert.equal(unknownLogin.status, 401);
  assert.equal(wrongPwLogin.status, 401);
  assert.equal(unknownLogin.data.error?.message, wrongPwLogin.data.error?.message);

  // Generic forgot-password response (demo reset disabled)
  const fpUnknown = await api('/api/auth/forgot-password', {
    method: 'POST',
    body: { email: 'noaccount@example.com' },
  });
  const fpKnown = await api('/api/auth/forgot-password', {
    method: 'POST',
    body: { email: 'principal@hollyfaith.demo' },
  });
  assert.equal(fpUnknown.status, 200);
  assert.equal(fpKnown.status, 200);
  assert.equal(fpUnknown.data.message, fpKnown.data.message);
  assert.equal(fpKnown.data.demoResetToken, undefined);

  const pA = await login('principal@hollyfaith.demo');

  // SQL injection-style search query treated purely as literal data
  const sqli = await api(
    `/api/students?q=${encodeURIComponent("' OR '1'='1'; DROP TABLE students; --")}`,
    { session: pA.session }
  );
  assert.equal(sqli.status, 200);
  assert.equal(sqli.data.students.length, 0);

  // NoSQL operator query injection ignored safely (must NOT dump records or error 500)
  const nosqli = await api('/api/students?classId[$ne]=invalid', { session: pA.session });
  assert.ok([200, 400].includes(nosqli.status));

  // Verify database table/collection intact
  const studentCount = await Student.countDocuments({ schoolId: schoolAId });
  assert.ok(studentCount >= 20);

  // Spoofed SVG/HTML disguised as image/jpeg rejected by magic-byte signature validation
  const student = await Student.findOne({ schoolId: schoolAId }).lean();
  const fakeImg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
  const fd = new FormData();
  fd.append('original', new Blob([fakeImg], { type: 'image/jpeg' }), 'evil.jpg');
  const uploadRes = await api(`/api/students/${student._id}/photo`, {
    method: 'POST',
    session: pA.session,
    formData: fd,
  });
  assert.equal(uploadRes.status, 400);
  assert.equal(uploadRes.data.error?.code, 'INVALID_IMAGE_SIGNATURE');

  // Audit logs must not contain password hashes or raw tokens
  const logs = await AuditLog.find().lean();
  const logsJson = JSON.stringify(logs);
  assert.equal(logsJson.includes('WrongPass@123'), false);
  assert.equal(logsJson.includes('DemoPass@2026'), false);
  assert.equal(logsJson.includes('$argon2id$'), false);
});

test('S7. MongoDB-backed rate limit enforces HTTP 429 with Retry-After', async () => {
  let got429 = false;
  let retryAfter = null;
  for (let i = 0; i < 7; i += 1) {
    const res = await login('ratelimit-victim@example.com', 'WrongPass@123');
    if (res.status === 429) {
      got429 = true;
      retryAfter = res.headers.get('retry-after');
      break;
    }
  }
  assert.equal(got429, true, 'Expected HTTP 429 after exceeding login rate limit');
  assert.ok(Number(retryAfter) >= 1, 'Expected Retry-After header >= 1 second');
});
