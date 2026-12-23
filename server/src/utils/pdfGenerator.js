import PDFDocument from 'pdfkit';
import sharp from 'sharp';
import { getStorageProvider } from '../storage/index.js';

const MM_TO_PT = 72 / 25.4;

export function mmToPt(mm) {
  return Number(mm) * MM_TO_PT;
}

function getFieldValue(student, fieldKey) {
  switch (fieldKey) {
    case 'fullName':
      return student.fullName || '';
    case 'admissionNumber':
      return student.admissionNumber || '';
    case 'classDivision':
      return `${student.className || ''}${student.division ? ` - ${student.division}` : ''}`;
    case 'rollNumber':
      return student.rollNumber || '';
    case 'dateOfBirth':
      return student.dateOfBirth || '';
    case 'bloodGroup':
      return student.bloodGroup || '';
    case 'mobileNumber':
      return student.mobileNumber || '';
    case 'address':
      return student.address || '';
    case 'academicYear':
      return student.academicYear || '';
    default:
      return '';
  }
}

function resolvePdfFont(fontFamily, weight) {
  const family = fontFamily || 'Helvetica';
  if (family === 'Times-Roman') {
    return weight === 'bold' ? 'Times-Bold' : 'Times-Roman';
  }
  if (family === 'Courier') {
    return weight === 'bold' ? 'Courier-Bold' : 'Courier';
  }
  return weight === 'bold' ? 'Helvetica-Bold' : 'Helvetica';
}

async function fetchImageForPdf(fileRef) {
  if (!fileRef) return null;
  try {
    const storage = getStorageProvider();
    const obj = await storage.getObjectBuffer(fileRef);
    if (!obj?.buffer) return null;
    // Ensure PNG/JPEG compatible with PDFKit
    return await sharp(obj.buffer).png().toBuffer();
  } catch {
    return null;
  }
}

async function drawCardSide(doc, {
  originX,
  originY,
  template,
  side,
  student,
  school,
  assets,
}) {
  const widthPt = mmToPt(template.cardSize.widthMm);
  const heightPt = mmToPt(template.cardSize.heightMm);
  const elements = (side === 'front' ? template.frontElements : template.backElements) || [];
  const sorted = [...elements]
    .filter((el) => el.visible !== false)
    .sort((a, b) => (a.zIndex || 1) - (b.zIndex || 1));

  doc.save();
  doc.rect(originX, originY, widthPt, heightPt).clip();

  // Base background color
  doc
    .rect(originX, originY, widthPt, heightPt)
    .fill(template.theme?.backgroundColor || '#FFFFFF');

  // Optional custom background image
  const bgBuffer = side === 'front' ? assets.frontBg : assets.backBg;
  if (bgBuffer) {
    doc.image(bgBuffer, originX, originY, { width: widthPt, height: heightPt });
  }

  for (const el of sorted) {
    const x = originX + mmToPt(el.xMm);
    const y = originY + mmToPt(el.yMm);
    const w = mmToPt(el.widthMm);
    const h = mmToPt(el.heightMm);
    const radius = mmToPt(el.borderRadiusMm || 0);

    if (el.backgroundColor) {
      doc.save();
      if (radius > 0) {
        doc.roundedRect(x, y, w, h, radius).fill(el.backgroundColor);
      } else {
        doc.rect(x, y, w, h).fill(el.backgroundColor);
      }
      doc.restore();
    }

    if (el.type === 'SCHOOL_LOGO') {
      if (assets.logo) {
        doc.save();
        if (radius > 0) {
          doc.roundedRect(x, y, w, h, radius).clip();
        }
        doc.image(assets.logo, x, y, { fit: [w, h], align: 'center', valign: 'center' });
        doc.restore();
      } else {
        // Clean replaceable crest placeholder
        doc.save();
        doc.roundedRect(x, y, w, h, Math.max(2, radius)).lineWidth(0.75).stroke('#D1FAE5');
        doc
          .font('Helvetica-Bold')
          .fontSize(Math.max(5, Math.min(w, h) * 0.35))
          .fillColor('#065F46')
          .text(
            (school.code || 'ID').slice(0, 3),
            x,
            y + h * 0.32,
            { width: w, align: 'center' }
          );
        doc.restore();
      }
      continue;
    }

    if (el.type === 'STUDENT_PHOTO') {
      const photoBuf = assets.studentPhotos.get(String(student._id));
      if (photoBuf) {
        doc.save();
        if (radius > 0) {
          doc.roundedRect(x, y, w, h, radius).clip();
        } else {
          doc.rect(x, y, w, h).clip();
        }
        doc.image(photoBuf, x, y, { cover: [w, h], align: 'center', valign: 'center' });
        doc.restore();
        doc
          .roundedRect(x, y, w, h, radius)
          .lineWidth(0.6)
          .stroke('#D4D4D8');
      }
      continue;
    }

    let textContent = '';
    if (el.type === 'SCHOOL_NAME') {
      textContent = school.name || '';
    } else if (el.type === 'FIELD') {
      const val = getFieldValue(student, el.fieldKey);
      textContent = el.showLabel && el.label ? `${el.label}: ${val}` : val;
    } else {
      textContent = el.text || '';
    }

    if (!textContent) continue;

    const fontName = resolvePdfFont(template.theme?.fontFamily, el.fontWeight);
    const fontSize = Number(el.fontSizePt || 8);
    doc.font(fontName).fontSize(fontSize).fillColor(el.color || template.theme?.textColor || '#18181B');

    // Center vertically inside header/footer bars
    const isBar = el.type === 'HEADER_TEXT' || el.type === 'FOOTER_TEXT';
    const textY = isBar ? y + Math.max(0, (h - fontSize) / 2 - 0.5) : y;

    doc.text(textContent, x + 1, textY, {
      width: Math.max(4, w - 2),
      height: h,
      align: el.align || 'left',
      ellipsis: true,
    });
  }

  // Subtle card border
  doc
    .rect(originX, originY, widthPt, heightPt)
    .lineWidth(0.5)
    .stroke('#E4E4E7');

  doc.restore();
}

async function preloadAssets(template, school, students) {
  const [logo, frontBg, backBg] = await Promise.all([
    fetchImageForPdf(school.logoFileRef),
    fetchImageForPdf(template.frontBackgroundRef),
    fetchImageForPdf(template.backBackgroundRef),
  ]);

  const studentPhotos = new Map();
  await Promise.all(
    students.map(async (s) => {
      const ref = s.processedPhotoRef || s.originalPhotoRef;
      const buf = await fetchImageForPdf(ref);
      if (buf) studentPhotos.set(String(s._id), buf);
    })
  );

  return { logo, frontBg, backBg, studentPhotos };
}

export async function generateSingleStudentPdfBuffer({ template, school, student }) {
  const widthPt = mmToPt(template.cardSize.widthMm);
  const heightPt = mmToPt(template.cardSize.heightMm);
  const assets = await preloadAssets(template, school, [student]);

  const doc = new PDFDocument({
    size: [widthPt, heightPt],
    margin: 0,
    info: {
      Title: `${student.fullName} (${student.admissionNumber}) - ID Card`,
      Author: school.name,
      Creator: 'Identicard',
    },
  });

  const chunks = [];
  doc.on('data', (c) => chunks.push(c));
  const donePromise = new Promise((resolve) => doc.on('end', () => resolve(Buffer.concat(chunks))));

  await drawCardSide(doc, {
    originX: 0,
    originY: 0,
    template,
    side: 'front',
    student,
    school,
    assets,
  });

  doc.addPage({ size: [widthPt, heightPt], margin: 0 });
  await drawCardSide(doc, {
    originX: 0,
    originY: 0,
    template,
    side: 'back',
    student,
    school,
    assets,
  });

  doc.end();
  return donePromise;
}

export async function generateClassGridPdfBuffer({
  template,
  school,
  students,
  includeSide = 'both', // 'front' | 'back' | 'both'
}) {
  const cardWPt = mmToPt(template.cardSize.widthMm);
  const cardHPt = mmToPt(template.cardSize.heightMm);
  const pageWPt = mmToPt(210); // A4 width
  const pageHPt = mmToPt(297); // A4 height
  const marginPt = mmToPt(10);
  const gapPt = mmToPt(5);

  const cols = Math.max(1, Math.floor((pageWPt - marginPt * 2 + gapPt) / (cardWPt + gapPt)));
  const rows = Math.max(1, Math.floor((pageHPt - marginPt * 2 - mmToPt(10) + gapPt) / (cardHPt + gapPt)));
  const perPage = cols * rows;

  const gridTotalW = cols * cardWPt + (cols - 1) * gapPt;
  const startX = (pageWPt - gridTotalW) / 2;
  const startY = marginPt + mmToPt(8);

  const assets = await preloadAssets(template, school, students);

  const doc = new PDFDocument({
    size: 'A4',
    margin: 0,
    info: {
      Title: `${school.name} - Class ID Cards`,
      Author: school.name,
      Creator: 'Identicard',
    },
  });

  const chunks = [];
  doc.on('data', (c) => chunks.push(c));
  const donePromise = new Promise((resolve) => doc.on('end', () => resolve(Buffer.concat(chunks))));

  const renderBatchPage = async (batch, side, isFirstPage) => {
    if (!isFirstPage) {
      doc.addPage({ size: 'A4', margin: 0 });
    }
    doc
      .font('Helvetica-Bold')
      .fontSize(9)
      .fillColor('#065F46')
      .text(
        `${school.name} — ${side.toUpperCase()} SIDE (${template.cardSize.widthMm} × ${template.cardSize.heightMm} mm)`,
        marginPt,
        mmToPt(5),
        { width: pageWPt - marginPt * 2, align: 'left' }
      );

    for (let i = 0; i < batch.length; i += 1) {
      const col = i % cols;
      const row = Math.floor(i / cols);
      // Mirror horizontally on back side if printing duplex, or keep aligned left-to-right for single-sheet cut
      const drawCol = side === 'back' && includeSide === 'both' ? cols - 1 - col : col;
      const x = startX + drawCol * (cardWPt + gapPt);
      const y = startY + row * (cardHPt + gapPt);

      await drawCardSide(doc, {
        originX: x,
        originY: y,
        template,
        side,
        student: batch[i],
        school,
        assets,
      });
    }
  };

  let firstPage = true;
  for (let i = 0; i < students.length; i += perPage) {
    const batch = students.slice(i, i + perPage);
    if (includeSide === 'front' || includeSide === 'both') {
      await renderBatchPage(batch, 'front', firstPage);
      firstPage = false;
    }
    if (includeSide === 'back' || includeSide === 'both') {
      await renderBatchPage(batch, 'back', firstPage);
      firstPage = false;
    }
  }

  doc.end();
  return donePromise;
}
