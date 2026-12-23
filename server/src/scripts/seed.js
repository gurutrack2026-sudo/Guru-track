import sharp from 'sharp';
import { env, validateRequiredEnv } from '../config/env.js';
import { connectDB, disconnectDB } from '../config/db.js';
import { School } from '../models/School.js';
import { User } from '../models/User.js';
import { ClassRoom } from '../models/ClassRoom.js';
import { Student } from '../models/Student.js';
import { ensureSchoolTemplates, bootstrapSuperAdmin } from '../utils/bootstrap.js';
import { getStorageProvider } from '../storage/index.js';
import { hashPassword } from '../utils/password.js';

const DEMO_STUDENTS = [
  { std: 1, div: 'A', roll: '01', name: 'Aarav Nitin Kulkarni', adm: 'HF-1001', dob: '2019-04-12', blood: 'O+', mobile: '9822011001', addr: '14 Ganesh Nagar, Bharadi', photo: true },
  { std: 1, div: 'A', roll: '02', name: 'Ira Sandeep Joshi', adm: 'HF-1002', dob: '2019-08-19', blood: 'A+', mobile: '9822011002', addr: '27 Tilak Road, Bharadi', photo: true },
  { std: 2, div: 'A', roll: '01', name: 'Vihaan Mahesh Deshpande', adm: 'HF-1003', dob: '2018-02-07', blood: 'B+', mobile: '9822011003', addr: '08 Shivaji Colony, Bharadi', photo: true },
  { std: 2, div: 'B', roll: '01', name: 'Myra Prashant Gokhale', adm: 'HF-1004', dob: '2018-11-23', blood: 'AB+', mobile: '9822011004', addr: '52 Market Yard, Bharadi', photo: true },
  { std: 3, div: 'A', roll: '01', name: 'Reyansh Vivek Patil', adm: 'HF-1005', dob: '2017-06-15', blood: 'O+', mobile: '9822011005', addr: '19 Station Road, Bharadi', photo: true },
  { std: 3, div: 'A', roll: '02', name: 'Saanvi Ajay Shinde', adm: 'HF-1006', dob: '2017-09-03', blood: 'A-', mobile: '9822011006', addr: '33 Shastri Nagar, Bharadi', photo: true },
  { std: 4, div: 'A', roll: '01', name: 'Kabir Rajesh Sawant', adm: 'HF-1007', dob: '2016-01-25', blood: 'B+', mobile: '9822011007', addr: '41 Laxmi Peth, Bharadi', photo: true },
  { std: 4, div: 'A', roll: '02', name: 'Anvi Rahul Chavan', adm: 'HF-1008', dob: '2016-07-11', blood: 'O-', mobile: '9822011008', addr: '05 Teacher Colony, Bharadi', photo: true },
  { std: 5, div: 'A', roll: '01', name: 'Advait Sanjay More', adm: 'HF-1009', dob: '2015-03-18', blood: 'A+', mobile: '9822011009', addr: '64 Vidya Vihar, Bharadi', photo: true },
  { std: 5, div: 'A', roll: '02', name: 'Diya Manoj Jadhav', adm: 'HF-1010', dob: '2015-10-29', blood: 'B-', mobile: '9822011010', addr: '11 Ram Nagar, Bharadi', photo: true },
  { std: 6, div: 'A', roll: '01', name: 'Arjun Ganesh Pawar', adm: 'HF-1011', dob: '2014-05-06', blood: 'O+', mobile: '9822011011', addr: '22 Subhash Chowk, Bharadi', photo: true },
  { std: 6, div: 'A', roll: '02', name: 'Kavya Yogesh Bhosale', adm: 'HF-1012', dob: '2014-12-14', blood: 'AB+', mobile: '9822011012', addr: '09 Saraswati Lane, Bharadi', photo: true },
  { std: 7, div: 'A', roll: '01', name: 'Rishi Ashok Mane', adm: 'HF-1013', dob: '2013-02-21', blood: 'B+', mobile: '9822011013', addr: '77 Azad Nagar, Bharadi', photo: true },
  { std: 7, div: 'A', roll: '02', name: 'Niharika Sunil Kale', adm: 'HF-1014', dob: '2013-08-08', blood: 'A+', mobile: '9822011014', addr: '16 Datta Mandir Road, Bharadi', photo: true },
  { std: 8, div: 'A', roll: '01', name: 'Siddharth Kiran Raut', adm: 'HF-1015', dob: '2012-04-30', blood: 'O+', mobile: '9822011015', addr: '38 Mahatma Phule Peth, Bharadi', photo: true },
  { std: 8, div: 'A', roll: '02', name: 'Pranjal Hemant Salunkhe', adm: 'HF-1016', dob: '2012-11-17', blood: 'A+', mobile: '9822011016', addr: '90 Pragati Nagar, Bharadi', photo: true },
  { std: 9, div: 'A', roll: '01', name: 'Omkar PrakashGaikwad', adm: 'HF-1017', dob: '2011-06-09', blood: 'B+', mobile: '9822011017', addr: '25 Ambedkar Chowk, Bharadi', photo: true },
  { std: 9, div: 'A', roll: '02', name: 'Tanvi Nilesh Wagh', adm: 'HF-1018', dob: '2011-09-27', blood: 'O+', mobile: '9822011018', addr: '44 Kranti Nagar, Bharadi', photo: true },
  // Intentionally leave 2 Standard 10 demo records incomplete (missing photo) so incomplete-card checks can be demonstrated
  { std: 10, div: 'A', roll: '01', name: 'Devansh Milind Patwardhan', adm: 'HF-1019', dob: '2010-03-12', blood: 'A+', mobile: '9822011019', addr: '61 Anand Nagar, Bharadi', photo: true },
  { std: 10, div: 'A', roll: '02', name: 'Riya Swapnil Phadke', adm: 'HF-1020', dob: '2010-10-05', blood: 'O+', mobile: '9822011020', addr: '18 New Colony, Bharadi', photo: false },
];

const TEACHER_NAMES = [
  'Meera Deshmukh',
  'Suresh Kulkarni',
  'Priya Patil',
  'Anil Joshi',
  'Snehal Pawar',
  'Rakesh Shinde',
  'Sunita Chavan',
  'Manoj Jadhav',
  'Pooja Sawant',
  'Deepak Bhosale',
];

async function generateDemoPortraitBuffer(initials, bgAccentHex = '#059669') {
  const svg = `
    <svg xmlns="http://www.w3.org/2000/svg" width="350" height="450" viewBox="0 0 350 450">
      <rect width="350" height="450" fill="#FFFFFF"/>
      <circle cx="175" cy="145" r="58" fill="#FDE68A" stroke="#D97706" stroke-width="3"/>
      <path d="M80 390 C80 270, 270 270, 270 390 Z" fill="${bgAccentHex}"/>
      <text x="175" y="160" text-anchor="middle" font-family="Arial, sans-serif" font-size="36" font-weight="bold" fill="#78350F">${initials}</text>
      <text x="175" y="428" text-anchor="middle" font-family="Arial, sans-serif" font-size="14" fill="#71717A">DEMO SAMPLE PORTRAIT</text>
    </svg>
  `;
  return sharp(Buffer.from(svg)).jpeg({ quality: 90 }).toBuffer();
}

export async function seedDemoDatabase({
  demoPassword = env.demoSeedPassword,
  superAdminEmail = env.superAdminEmail || 'superadmin@identicard.demo',
  superAdminPassword = env.superAdminPassword || env.demoSeedPassword,
} = {}) {
  if (env.nodeEnv === 'production' && !env.allowDemoSeed) {
    throw new Error(
      'Demo seeding is disabled in production unless ALLOW_DEMO_SEED=true and DEMO_SEED_PASSWORD are explicitly provided.'
    );
  }
  if (!demoPassword || demoPassword.length < 8) {
    throw new Error(
      'DEMO_SEED_PASSWORD environment variable (min 8 chars) is required to seed demo accounts.'
    );
  }

  // Ensure Super Admin exists
  if (!env.superAdminEmail && superAdminEmail) {
    env.superAdminEmail = superAdminEmail;
  }
  if (!env.superAdminPassword && superAdminPassword) {
    env.superAdminPassword = superAdminPassword;
  }
  await bootstrapSuperAdmin();

  const passwordHash = await hashPassword(demoPassword);

  let school = await School.findOne({ code: 'HFEPSB' });
  if (!school) {
    school = await School.create({
      name: 'HOLLY FAITH ENG PRI SCH BHARADI',
      code: 'HFEPSB',
      address: 'Bharadi, Tal. Sillod, Dist. Chhatrapati Sambhajinagar',
      phone: '02430-240100',
      email: 'office@hollyfaithbharadi.demo',
      principalName: 'Dr. Madhuri Deshmukh',
      currentAcademicYear: '2026-27',
      status: 'ACTIVE',
    });
  }

  await ensureSchoolTemplates(school);

  // Principal
  await User.findOneAndUpdate(
    { email: 'principal@hollyfaith.demo' },
    {
      schoolId: school._id,
      email: 'principal@hollyfaith.demo',
      passwordHash,
      fullName: 'Dr. Madhuri Deshmukh',
      role: 'PRINCIPAL',
      status: 'ACTIVE',
      assignedClasses: [],
    },
    { upsert: true, new: true }
  );

  // Clerk
  await User.findOneAndUpdate(
    { email: 'clerk@hollyfaith.demo' },
    {
      schoolId: school._id,
      email: 'clerk@hollyfaith.demo',
      passwordHash,
      fullName: 'Rameshwar More',
      role: 'CLERK',
      status: 'ACTIVE',
      assignedClasses: [],
    },
    { upsert: true, new: true }
  );

  // Classes Standard 1 to Standard 10 + 10 Teachers (1 per Standard)
  const classDocs = new Map();
  for (let std = 1; std <= 10; std += 1) {
    const divisions = std <= 2 ? ['A', 'B'] : ['A'];
    const cls = await ClassRoom.findOneAndUpdate(
      { schoolId: school._id, name: `Standard ${std}`, academicYear: '2026-27' },
      {
        schoolId: school._id,
        name: `Standard ${std}`,
        numericOrder: std,
        divisions,
        academicYear: '2026-27',
        isActive: true,
      },
      { upsert: true, new: true }
    );
    classDocs.set(std, cls);

    await User.findOneAndUpdate(
      { email: `teacher.std${std}@hollyfaith.demo` },
      {
        schoolId: school._id,
        email: `teacher.std${std}@hollyfaith.demo`,
        passwordHash,
        fullName: TEACHER_NAMES[std - 1],
        role: 'TEACHER',
        status: 'ACTIVE',
        assignedClasses: [
          {
            classId: cls._id,
            className: cls.name,
            division: 'A',
          },
        ],
      },
      { upsert: true, new: true }
    );
  }

  // Demo Students
  const storage = getStorageProvider();
  const accentPalette = ['#059669', '#047857', '#065F46', '#B45309'];
  for (let i = 0; i < DEMO_STUDENTS.length; i += 1) {
    const s = DEMO_STUDENTS[i];
    const existing = await Student.findOne({
      schoolId: school._id,
      admissionNumber: s.adm,
    });
    if (existing) continue;

    const cls = classDocs.get(s.std);
    let originalPhotoRef = null;
    let processedPhotoRef = null;
    let photoStatus = 'MISSING';

    if (s.photo) {
      const initials = s.name
        .split(' ')
        .slice(0, 2)
        .map((p) => p[0])
        .join('')
        .toUpperCase();
      const buf = await generateDemoPortraitBuffer(
        initials,
        accentPalette[i % accentPalette.length]
      );
      originalPhotoRef = await storage.putObject({
        key: `schools/${school._id}/seed/${s.adm}-orig.jpg`,
        buffer: buf,
        contentType: 'image/jpeg',
        metadata: { schoolId: String(school._id), admissionNumber: s.adm, kind: 'original' },
      });
      processedPhotoRef = await storage.putObject({
        key: `schools/${school._id}/seed/${s.adm}-proc.jpg`,
        buffer: buf,
        contentType: 'image/jpeg',
        metadata: { schoolId: String(school._id), admissionNumber: s.adm, kind: 'processed' },
      });
      photoStatus = 'PROCESSED';
    }

    await Student.create({
      schoolId: school._id,
      fullName: s.name.replace('PrakashGaikwad', 'Prakash Gaikwad'),
      admissionNumber: s.adm,
      dateOfBirth: s.dob,
      bloodGroup: s.blood,
      address: s.addr,
      mobileNumber: s.mobile,
      classId: cls._id,
      className: cls.name,
      division: s.div,
      rollNumber: s.roll,
      academicYear: '2026-27',
      originalPhotoRef,
      processedPhotoRef,
      photoStatus,
      photoMeta: s.photo
        ? { mimeType: 'image/jpeg', width: 350, height: 450, updatedAt: new Date() }
        : undefined,
    });
  }

  return { schoolId: String(school._id) };
}

// Run directly via CLI `npm run seed`
const isDirectRun =
  process.argv[1] &&
  import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/').split('/').pop());

if (isDirectRun) {
  (async () => {
    try {
      validateRequiredEnv();
      await connectDB();
      const result = await seedDemoDatabase();
      console.log('Identicard demo data seeded successfully:', result);
      await disconnectDB();
      process.exit(0);
    } catch (err) {
      console.error('Seed failed:', err.message);
      await disconnectDB();
      process.exit(1);
    }
  })();
}
