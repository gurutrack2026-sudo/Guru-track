import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import net from 'node:net';
import ExcelJS from 'exceljs';
import AdmZip from 'adm-zip';
import sharp from 'sharp';

// Configure test env BEFORE importing app/env modules
const TEST_PORT_MONGO = await getFreePort();
process.env.NODE_ENV = 'test';
process.env.MONGODB_URI = `mongodb://127.0.0.1:${TEST_PORT_MONGO}/identicard_e2e_test`;
process.env.FILE_SIGNING_SECRET = 'test-file-signing-secret-minimum-32-chars';
process.env.SUPER_ADMIN_EMAIL = 'superadmin@identicard.demo';
process.env.SUPER_ADMIN_PASSWORD = 'DemoPass@2026';
process.env.DEMO_SEED_PASSWORD = 'DemoPass@2026';
process.env.ALLOW_DEMO_RESET_LINK = 'true';
process.env.FRONTEND_URL = 'http://localhost:5173';
process.env.COOKIE_SECURE = 'false';
process.env.RATE_LIMIT_LOGIN_IP_MAX = '100';
process.env.RATE_LIMIT_LOGIN_ACCOUNT_MAX = '50';

const { connectDB, disconnectDB } = await import('../src/config/db.js');
const { createApp } = await import('../src/app.js');
const { seedDemoDatabase } = await import('../src/scripts/seed.js');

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

function extractCookie(headers) {
  const list = typeof headers.getSetCookie === 'function' ? headers.getSetCookie() : [];
  for (const entry of list) {
    const pair = entry.split(';')[0];
    if (pair.startsWith('identicard_sid=')) return pair;
  }
  return '';
}

async function api(pathUrl, { method = 'GET', session, body, formData, raw = false, headers: extraHeaders = {} } = {}) {
  const headers = { ...extraHeaders };
  if (session?.cookie) headers.Cookie = session.cookie;
  if (session?.csrfToken && ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method.toUpperCase())) {
    headers['X-CSRF-Token'] = session.csrfToken;
  }
  let payload = body;
  if (formData) {
    payload = formData;
  } else if (body && typeof body === 'object') {
    headers['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  const res = await fetch(`${baseUrl}${pathUrl}`, {
    method,
    headers,
    body: payload,
  });
  const setCookie = extractCookie(res.headers);
  if (raw) {
    const buf = Buffer.from(await res.arrayBuffer());
    return { status: res.status, headers: res.headers, buffer: buf, cookie: setCookie };
  }
  const data = await res.json().catch(() => ({}));
  return { status: res.status, headers: res.headers, data, cookie: setCookie };
}

async function loginAs(email, password = process.env.DEMO_SEED_PASSWORD) {
  const res = await api('/api/auth/login', {
    method: 'POST',
    body: { email, password },
  });
  assert.equal(res.status, 200, `Login failed for ${email}: ${JSON.stringify(res.data)}`);
  assert.ok(res.cookie.startsWith('identicard_sid='), 'Expected HttpOnly session cookie');
  assert.ok(res.data.csrfToken, 'Expected in-memory CSRF token');
  assert.equal(res.data.token, undefined, 'Must not return long-lived token in JSON body');
  return {
    cookie: res.cookie,
    csrfToken: res.data.csrfToken,
    user: res.data.user,
    school: res.data.school,
  };
}

test.before(async () => {
  mongoDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'identicard-e2e-'));
  const mongodExe = findMongodExe();
  mongodProc = spawn(
    mongodExe,
    ['--dbpath', mongoDataDir, '--port', String(TEST_PORT_MONGO), '--bind_ip', '127.0.0.1'],
    { stdio: 'ignore' }
  );

  await waitForPort(TEST_PORT_MONGO, 20000);
  await connectDB(process.env.MONGODB_URI);
  await seedDemoDatabase();

  const app = createApp();
  const apiPort = await getFreePort();
  httpServer = app.listen(apiPort, '127.0.0.1');
  baseUrl = `http://127.0.0.1:${apiPort}`;
});

test.after(async () => {
  await disconnectDB();
  if (httpServer) {
    await new Promise((resolve) => httpServer.close(resolve));
  }
  if (mongodProc && !mongodProc.killed) {
    mongodProc.kill();
    await new Promise((resolve) => setTimeout(resolve, 600));
  }
  if (mongoDataDir && fs.existsSync(mongoDataDir)) {
    fs.rmSync(mongoDataDir, { recursive: true, force: true });
  }
});

test('1. Health endpoint returns minimal status without exposing config internals', async () => {
  const { status, data } = await api('/api/health');
  assert.equal(status, 200);
  assert.equal(data.status, 'ok');
  assert.equal(data.database, 'connected');
  assert.equal(data.r2Configured, undefined);
  assert.equal(data.smtpConfigured, undefined);
  assert.equal(data.removeBgApiConfigured, undefined);
});

test('2. Auth via HttpOnly cookie + CSRF, role restrictions, and Super Admin isolation', async () => {
  const sa = await loginAs('superadmin@identicard.demo');
  assert.equal(sa.user.role, 'SUPER_ADMIN');

  const overview = await api('/api/super-admin/overview', { session: sa });
  assert.equal(overview.status, 200);
  assert.equal(overview.data.schools[0].name, 'HOLLY FAITH ENG PRI SCH BHARADI');
  assert.equal(overview.data.principals.length, 1);

  const principal = await loginAs('principal@hollyfaith.demo');
  assert.equal(principal.user.role, 'PRINCIPAL');

  const forbiddenSa = await api('/api/super-admin/overview', { session: principal });
  assert.equal(forbiddenSa.status, 403);

  const clerk = await loginAs('clerk@hollyfaith.demo');
  const clerkStaffDenied = await api('/api/staff', { session: clerk });
  assert.equal(clerkStaffDenied.status, 403);
  const clerkBackupDenied = await api('/api/backup/export', {
    method: 'POST',
    session: clerk,
  });
  assert.equal(clerkBackupDenied.status, 403);
  const clerkAuditDenied = await api('/api/audit-logs', { session: clerk });
  assert.equal(clerkAuditDenied.status, 403);
});

test('3. Teacher class isolation across Standards 1-10', async () => {
  const t1 = await loginAs('teacher.std1@hollyfaith.demo');

  const t1Students = await api('/api/students', { session: t1 });
  assert.equal(t1Students.status, 200);
  assert.ok(t1Students.data.students.length >= 2);
  for (const s of t1Students.data.students) {
    assert.equal(s.className, 'Standard 1');
    assert.equal(s.division, 'A');
  }

  const principal = await loginAs('principal@hollyfaith.demo');
  const std2List = await api('/api/students?className=Standard+2', { session: principal });
  const std2Student = std2List.data.students[0];
  assert.ok(std2Student);

  const forbiddenRead = await api(`/api/students/${std2Student._id}`, { session: t1 });
  assert.equal(forbiddenRead.status, 403);

  const forbiddenCreate = await api('/api/students', {
    method: 'POST',
    session: t1,
    body: {
      fullName: 'Unauthorized Student',
      admissionNumber: 'HF-9999',
      dateOfBirth: '2018-01-01',
      bloodGroup: 'O+',
      address: 'Bharadi',
      mobileNumber: '9876543210',
      classId: std2Student.classId,
      division: 'A',
      rollNumber: '99',
    },
  });
  assert.equal(forbiddenCreate.status, 403);
});

test('4. Invite acceptance and demo-only password reset flow (revokes old sessions)', async () => {
  const sa = await loginAs('superadmin@identicard.demo');

  const schoolRes = await api('/api/super-admin/schools', {
    method: 'POST',
    session: sa,
    body: {
      name: 'SUNRISE DEMO ACADEMY',
      code: 'SDA01',
      currentAcademicYear: '2026-27',
    },
  });
  assert.equal(schoolRes.status, 201);

  const inviteRes = await api('/api/super-admin/principals/invite', {
    method: 'POST',
    session: sa,
    body: {
      schoolId: schoolRes.data.school._id,
      fullName: 'Invited Principal',
      email: 'newprincipal@sunrise.demo',
    },
  });
  assert.equal(inviteRes.status, 201);
  const tokenParam = new URL(inviteRes.data.inviteUrl).searchParams.get('token');
  assert.ok(tokenParam);

  const verify = await api(`/api/auth/invites/verify?token=${tokenParam}`);
  assert.equal(verify.status, 200);
  assert.equal(verify.data.invitation.schoolName, 'SUNRISE DEMO ACADEMY');

  const accept = await api('/api/auth/invites/accept', {
    method: 'POST',
    body: {
      token: tokenParam,
      fullName: 'Invited Principal',
      password: 'NewPrincipalPassword@123',
    },
  });
  assert.equal(accept.status, 201);
  assert.equal(accept.data.user.role, 'PRINCIPAL');
  const invitedSession = { cookie: accept.cookie, csrfToken: accept.data.csrfToken };

  // Reusing accepted invite must fail
  const reuse = await api('/api/auth/invites/accept', {
    method: 'POST',
    body: {
      token: tokenParam,
      fullName: 'Invited Principal',
      password: 'AnotherPassword@123',
    },
  });
  assert.equal(reuse.status, 400);

  // Forgot/reset password flow
  const forgot = await api('/api/auth/forgot-password', {
    method: 'POST',
    body: { email: 'newprincipal@sunrise.demo' },
  });
  assert.equal(forgot.status, 200);
  assert.equal(forgot.data.demoMode, true);
  assert.ok(forgot.data.demoResetToken);

  const reset = await api('/api/auth/reset-password', {
    method: 'POST',
    body: {
      token: forgot.data.demoResetToken,
      password: 'UpdatedPrincipalPassword@456',
    },
  });
  assert.equal(reset.status, 200);

  // Previous session must now be revoked after password reset
  const staleMe = await api('/api/auth/me', { session: invitedSession });
  assert.equal(staleMe.status, 401);

  const loginNew = await loginAs('newprincipal@sunrise.demo', 'UpdatedPrincipalPassword@456');
  assert.equal(loginNew.user.role, 'PRINCIPAL');
});

test('5. Student CRUD, Photo upload & signed GridFS retrieval, Template save, and PDFs', async () => {
  const principal = await loginAs('principal@hollyfaith.demo');

  const classesRes = await api('/api/classes', { session: principal });
  assert.equal(classesRes.status, 200);
  assert.equal(classesRes.data.classes.length, 10);
  const std10 = classesRes.data.classes.find((c) => c.name === 'Standard 10');

  const createRes = await api('/api/students', {
    method: 'POST',
    session: principal,
    body: {
      fullName: 'Test Demo Student',
      admissionNumber: 'HF-1099',
      dateOfBirth: '2010-05-20',
      bloodGroup: 'B+',
      address: '100 Test Lane, Bharadi',
      mobileNumber: '9876500001',
      classId: std10._id,
      division: 'A',
      rollNumber: '15',
    },
  });
  assert.equal(createRes.status, 201);
  assert.equal(createRes.data.student.cardStatus, 'INCOMPLETE');
  const studentId = createRes.data.student._id;

  const dupRes = await api('/api/students', {
    method: 'POST',
    session: principal,
    body: {
      fullName: 'Duplicate',
      admissionNumber: 'HF-1099',
      dateOfBirth: '2010-05-20',
      bloodGroup: 'B+',
      address: '100 Test Lane',
      mobileNumber: '9876500001',
      classId: std10._id,
      division: 'A',
      rollNumber: '16',
    },
  });
  assert.equal(dupRes.status, 409);

  const blockedPdf = await api(`/api/pdf/student/${studentId}`, { session: principal });
  assert.equal(blockedPdf.status, 422);

  const imgBuf = await sharp({
    create: { width: 350, height: 450, channels: 3, background: { r: 255, g: 255, b: 255 } },
  })
    .jpeg()
    .toBuffer();

  const fd = new FormData();
  fd.append('original', new Blob([imgBuf], { type: 'image/jpeg' }), 'orig.jpg');
  fd.append('processed', new Blob([imgBuf], { type: 'image/jpeg' }), 'proc.jpg');

  const photoRes = await api(`/api/students/${studentId}/photo`, {
    method: 'POST',
    session: principal,
    formData: fd,
  });
  assert.equal(photoRes.status, 200);
  assert.equal(photoRes.data.student.photoStatus, 'PROCESSED');
  assert.equal(photoRes.data.student.cardStatus, 'READY');

  const imgFetch = await api(photoRes.data.student.processedPhotoUrl, { raw: true });
  assert.equal(imgFetch.status, 200);
  assert.ok(imgFetch.buffer.length > 100);

  const revertRes = await api(`/api/students/${studentId}/photo/revert`, {
    method: 'POST',
    session: principal,
  });
  assert.equal(revertRes.status, 200);
  assert.equal(revertRes.data.student.photoStatus, 'UPLOADED');

  const singlePdf = await api(`/api/pdf/student/${studentId}`, { session: principal, raw: true });
  assert.equal(singlePdf.status, 200);
  assert.equal(singlePdf.buffer.subarray(0, 4).toString(), '%PDF');

  const std1 = classesRes.data.classes.find((c) => c.name === 'Standard 1');
  const classPdf = await api('/api/pdf/class-grid', {
    method: 'POST',
    session: principal,
    body: { classId: std1._id, division: 'A', includeSide: 'both' },
    raw: true,
  });
  assert.equal(classPdf.status, 200);
  assert.equal(classPdf.buffer.subarray(0, 4).toString(), '%PDF');

  const std10PdfBlocked = await api('/api/pdf/class-grid', {
    method: 'POST',
    session: principal,
    body: { classId: std10._id, division: 'A', includeSide: 'both' },
  });
  assert.equal(std10PdfBlocked.status, 422);

  const tplList = await api('/api/templates', { session: principal });
  assert.equal(tplList.status, 200);
  assert.ok(tplList.data.templates.length >= 3);
  const secondTpl = tplList.data.templates[1];
  const actRes = await api(`/api/templates/${secondTpl._id}/activate`, {
    method: 'POST',
    session: principal,
  });
  assert.equal(actRes.status, 200);
  assert.equal(actRes.data.activeTemplateId, secondTpl._id);
});

test('6. Bulk import validation, blocking bad rows, committing valid batch, and Principal ZIP backup', async () => {
  const principal = await loginAs('principal@hollyfaith.demo');

  const sampleRes = await api('/api/import/sample-template', { session: principal, raw: true });
  assert.equal(sampleRes.status, 200);
  assert.ok(sampleRes.buffer.length > 500);

  const imgBuf = await sharp({
    create: { width: 350, height: 450, channels: 3, background: { r: 240, g: 245, b: 240 } },
  })
    .jpeg()
    .toBuffer();

  const badWb = new ExcelJS.Workbook();
  const badWs = badWb.addWorksheet('Students');
  badWs.addRow(['Full Name', 'Admission Number', 'Date of Birth', 'Blood Group', 'Address', 'Mobile Number', 'Class', 'Division', 'Roll Number']);
  badWs.addRow(['Bulk Student One', 'HF-3001', '2016-04-10', 'O+', 'Bharadi Road', '9811111111', 'Standard 4', 'A', '10']);
  badWs.addRow(['Bulk Student Two', 'HF-3002', '2016-05-12', 'A+', 'Bharadi Road', '9811111112', 'Standard 4', 'A', '11']);
  const badXlsx = Buffer.from(await badWb.xlsx.writeBuffer());

  const zipPartial = new AdmZip();
  zipPartial.addFile('HF-3001.jpg', imgBuf);
  zipPartial.addFile('EXTRA-999.jpg', imgBuf);
  const zipPartialBuf = zipPartial.toBuffer();

  const mapping = {
    fullName: 'Full Name',
    admissionNumber: 'Admission Number',
    dateOfBirth: 'Date of Birth',
    bloodGroup: 'Blood Group',
    address: 'Address',
    mobileNumber: 'Mobile Number',
    className: 'Class',
    division: 'Division',
    rollNumber: 'Roll Number',
  };

  const valBlocked = new FormData();
  valBlocked.append('spreadsheet', new Blob([badXlsx]), 'students.xlsx');
  valBlocked.append('photosZip', new Blob([zipPartialBuf]), 'photos.zip');
  valBlocked.append('mapping', JSON.stringify(mapping));

  const valRes = await api('/api/import/validate', {
    method: 'POST',
    session: principal,
    formData: valBlocked,
  });
  assert.equal(valRes.status, 200);
  assert.equal(valRes.data.summary.canCommit, false);
  assert.equal(valRes.data.summary.missingPhotoCount, 1);
  assert.equal(valRes.data.summary.extraUnmatchedPhotosCount, 1);

  const zipComplete = new AdmZip();
  zipComplete.addFile('HF-3001.jpg', imgBuf);
  zipComplete.addFile('HF-3002.jpg', imgBuf);
  const zipCompleteBuf = zipComplete.toBuffer();

  const commitFd = new FormData();
  commitFd.append('spreadsheet', new Blob([badXlsx]), 'students.xlsx');
  commitFd.append('photosZip', new Blob([zipCompleteBuf]), 'photos.zip');
  commitFd.append('mapping', JSON.stringify(mapping));

  const commitRes = await api('/api/import/commit', {
    method: 'POST',
    session: principal,
    formData: commitFd,
  });
  assert.equal(commitRes.status, 201);
  assert.equal(commitRes.data.importedCount, 2);

  const dupCommitFd = new FormData();
  dupCommitFd.append('spreadsheet', new Blob([badXlsx]), 'students.xlsx');
  dupCommitFd.append('photosZip', new Blob([zipCompleteBuf]), 'photos.zip');
  dupCommitFd.append('mapping', JSON.stringify(mapping));

  const dupCommitRes = await api('/api/import/commit', {
    method: 'POST',
    session: principal,
    formData: dupCommitFd,
  });
  assert.equal(dupCommitRes.status, 409);

  const backupRes = await api('/api/backup/export', {
    method: 'POST',
    session: principal,
    raw: true,
  });
  assert.equal(backupRes.status, 200);
  const backupZip = new AdmZip(backupRes.buffer);
  const entryNames = backupZip.getEntries().map((e) => e.entryName);
  assert.ok(entryNames.includes('manifest.json'));
  assert.ok(entryNames.includes('school.json'));
  assert.ok(entryNames.includes('classes.json'));
  assert.ok(entryNames.includes('students.json'));
  assert.ok(entryNames.includes('templates.json'));
  assert.ok(entryNames.some((n) => n.startsWith('photos/')));

  const manifest = JSON.parse(backupZip.readAsText('manifest.json'));
  assert.equal(manifest.schoolName, 'HOLLY FAITH ENG PRI SCH BHARADI');
  assert.ok(manifest.recordCounts.students >= 22);

  const studentsText = backupZip.readAsText('students.json');
  assert.equal(studentsText.includes('passwordHash'), false);
  assert.equal(studentsText.includes(process.env.FILE_SIGNING_SECRET), false);
});
