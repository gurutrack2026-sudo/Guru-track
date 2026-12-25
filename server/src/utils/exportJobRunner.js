import fs from 'fs';
import os from 'os';
import path from 'path';
import archiver from 'archiver';
import { ExportJob } from '../models/ExportJob.js';
import { School } from '../models/School.js';
import { Student, getStudentMissingRequirements } from '../models/Student.js';
import { CardTemplate } from '../models/CardTemplate.js';
import { getStorageProvider } from '../storage/index.js';
import { resolveSchoolFieldSchema } from './studentFields.js';
import { generateSafeStorageKey } from './fileValidation.js';
import {
  preloadSchoolAndTemplateAssets,
  generateSingleStudentPdfBuffer,
  generateClassGridPdfBuffer,
  checkStudentFitErrors,
} from './pdfGenerator.js';
import { recordAudit } from './audit.js';

const BATCH_SIZE = 15;
const activeJobs = new Set();

function yieldEventLoop() {
  return new Promise((resolve) => setImmediate(resolve));
}

async function runExportJob(jobId) {
  if (activeJobs.has(String(jobId))) return;
  activeJobs.add(String(jobId));

  let tmpZipPath = '';
  try {
    const job = await ExportJob.findById(jobId);
    if (!job) return;

    job.status = 'RUNNING';
    job.startedAt = new Date();
    await job.save();

    const [school, template] = await Promise.all([
      School.findById(job.schoolId).lean(),
      CardTemplate.findOne({ _id: job.templateId, schoolId: job.schoolId }).lean(),
    ]);

    if (!school || !template) {
      job.status = 'FAILED';
      job.errorMessage = 'School or active card template not found.';
      job.completedAt = new Date();
      await job.save();
      return;
    }

    const fieldSchema = resolveSchoolFieldSchema(school);
    const remainingIds = job.targetStudentIds.filter((id) => !job.succeededIds.includes(id));

    if (remainingIds.length === 0) {
      job.pending = 0;
      job.status = job.failedItems.length > 0 ? 'COMPLETED_WITH_ERRORS' : 'COMPLETED';
      job.completedAt = new Date();
      await job.save();
      return;
    }

    const storage = getStorageProvider();
    const sharedAssets = await preloadSchoolAndTemplateAssets(template, school);
    if (sharedAssets.missingAssets?.length > 0) {
      job.status = 'FAILED';
      job.errorMessage = `Missing or unreadable template/school assets: ${sharedAssets.missingAssets.map((m) => m.label).join(', ')}`;
      job.completedAt = new Date();
      job.pending = 0;
      await job.save();
      return;
    }
    const jobQuality = job.quality || 'vector';

    const newSucceededIds = [];
    const newFailedItems = [];
    const readyStudents = [];
    let missingCount = 0;

    // Step 1: validate in bounded batches without holding all photos in RAM
    for (let i = 0; i < remainingIds.length; i += BATCH_SIZE) {
      const batchIds = remainingIds.slice(i, i + BATCH_SIZE);
      const students = await Student.find({
        _id: { $in: batchIds },
        schoolId: job.schoolId,
        isArchived: false,
      })
        .sort({ className: 1, division: 1, rollNumber: 1, fullName: 1 })
        .lean();

      const byId = new Map(students.map((s) => [String(s._id), s]));
      for (const id of batchIds) {
        const s = byId.get(id);
        if (!s) {
          newFailedItems.push({
            studentId: id,
            reason: 'Student record no longer exists or is archived.',
            missing: [],
            retryable: false,
          });
          continue;
        }
        const missing = getStudentMissingRequirements(s, fieldSchema);
        if (missing.length > 0) {
          missingCount += 1;
          newFailedItems.push({
            studentId: String(s._id),
            admissionNumber: s.admissionNumber,
            fullName: s.fullName,
            classDivision: `${s.className} - ${s.division}`,
            reason: `Missing required info: ${missing.join(', ')}`,
            missing,
            retryable: true,
          });
          continue;
        }
        const fitErrors = checkStudentFitErrors({
          template,
          student: s,
          school,
          includeSide: job.includeSide,
        });
        if (fitErrors.length > 0) {
          newFailedItems.push({
            studentId: String(s._id),
            admissionNumber: s.admissionNumber,
            fullName: s.fullName,
            classDivision: `${s.className} - ${s.division}`,
            reason: fitErrors[0],
            missing: [],
            retryable: true,
          });
          continue;
        }
        readyStudents.push(s);
      }
      await yieldEventLoop();
    }

    let outputBuffer = null;
    let outputFilename = '';
    let outputMimeType = '';

    if (readyStudents.length > 0) {
      if (job.format === 'grid_pdf') {
        let processedInGrid = 0;
        outputBuffer = await generateClassGridPdfBuffer({
          template,
          school,
          students: readyStudents,
          includeSide: job.includeSide,
          quality: jobQuality,
          strictAssets: false,
          onStudentDone: async (s) => {
            newSucceededIds.push(String(s._id));
            processedInGrid += 1;
            if (processedInGrid % 10 === 0 || processedInGrid === readyStudents.length) {
              const totalSucc = job.succeededIds.length + newSucceededIds.length;
              const pending = Math.max(0, job.total - totalSucc - newFailedItems.length);
              await ExportJob.updateOne(
                { _id: job._id },
                { $set: { succeeded: totalSucc, pending, failed: newFailedItems.length, missingInfoCount: missingCount } }
              );
              await yieldEventLoop();
            }
          },
        });
        outputFilename = `gurutrack-cards-grid-${Date.now()}.pdf`;
        outputMimeType = 'application/pdf';
      } else {
        // Stream individual PDFs into a temp ZIP file on disk to bound memory usage for 1,400+ students
        tmpZipPath = path.join(os.tmpdir(), `gurutrack-export-${job._id}-${Date.now()}.zip`);
        const outStream = fs.createWriteStream(tmpZipPath);
        const archive = archiver('zip', { zlib: { level: 5 } });

        const zipDone = new Promise((resolve, reject) => {
          outStream.on('close', resolve);
          outStream.on('error', reject);
          archive.on('error', reject);
        });
        archive.pipe(outStream);

        for (let i = 0; i < readyStudents.length; i += 1) {
          const s = readyStudents[i];
          try {
            const pdfBuf = await generateSingleStudentPdfBuffer({
              template,
              school,
              student: s,
              includeSide: job.includeSide,
              sharedAssets,
              quality: jobQuality,
              strictAssets: true,
            });
            const safeClass = `${s.className}_${s.division}`.replace(/[^A-Za-z0-9_-]/g, '_');
            const safeAdm = s.admissionNumber.replace(/[^A-Za-z0-9_-]/g, '_');
            archive.append(pdfBuf, { name: `${safeClass}/${safeAdm}.pdf` });
            newSucceededIds.push(String(s._id));
          } catch (err) {
            newFailedItems.push({
              studentId: String(s._id),
              admissionNumber: s.admissionNumber,
              fullName: s.fullName,
              classDivision: `${s.className} - ${s.division}`,
              reason: err.message || 'PDF generation failed',
              missing: [],
              retryable: true,
            });
          }

          if ((i + 1) % 10 === 0 || i + 1 === readyStudents.length) {
            const totalSucc = job.succeededIds.length + newSucceededIds.length;
            const pending = Math.max(0, job.total - totalSucc - newFailedItems.length);
            await ExportJob.updateOne(
              { _id: job._id },
              {
                $set: {
                  succeeded: totalSucc,
                  pending,
                  failed: newFailedItems.length,
                  missingInfoCount: missingCount,
                },
              }
            );
            await yieldEventLoop();
          }
        }

        await archive.finalize();
        await zipDone;
        outputBuffer = fs.readFileSync(tmpZipPath);
        outputFilename = `gurutrack-individual-cards-${Date.now()}.zip`;
        outputMimeType = 'application/zip';
      }
    }

    let outputFileRef = job.outputFileRef;
    if (outputBuffer) {
      const ext = outputMimeType === 'application/zip' ? 'zip' : 'pdf';
      const key = generateSafeStorageKey(`schools/${job.schoolId}/exports/${job._id}`, ext);
      const savedRef = await storage.putObject({
        key,
        buffer: outputBuffer,
        contentType: outputMimeType,
        metadata: {
          schoolId: String(job.schoolId),
          jobId: String(job._id),
          format: job.format,
        },
      });
      if (job.outputFileRef) {
        await storage.deleteObject(job.outputFileRef).catch(() => {});
      }
      outputFileRef = savedRef;
    }

    const mergedSucceeded = [...new Set([...job.succeededIds, ...newSucceededIds])];
    job.succeededIds = mergedSucceeded;
    job.failedItems = newFailedItems;
    job.succeeded = mergedSucceeded.length;
    job.failed = newFailedItems.length;
    job.missingInfoCount = missingCount;
    job.pending = 0;
    job.outputFileRef = outputFileRef;
    if (outputFilename) job.outputFilename = outputFilename;
    if (outputMimeType) job.outputMimeType = outputMimeType;
    if (outputBuffer) job.outputSizeBytes = outputBuffer.length;
    job.completedAt = new Date();
    job.status =
      mergedSucceeded.length === 0 && newFailedItems.length > 0
        ? 'FAILED'
        : newFailedItems.length > 0
        ? 'COMPLETED_WITH_ERRORS'
        : 'COMPLETED';
    await job.save();

    await recordAudit({
      schoolId: job.schoolId,
      actor: { _id: job.createdBy, role: job.createdByRole },
      action: 'EXPORT_JOB_COMPLETED',
      entityType: 'ExportJob',
      entityId: job._id,
      summary: `Bulk export (${job.format}) finished: ${job.succeeded}/${job.total} succeeded, ${job.failed} failed`,
    });
  } catch (err) {
    await ExportJob.updateOne(
      { _id: jobId },
      {
        $set: {
          status: 'FAILED',
          errorMessage: err.message || 'Export job failed unexpectedly.',
          completedAt: new Date(),
          pending: 0,
        },
      }
    ).catch(() => {});
  } finally {
    activeJobs.delete(String(jobId));
    if (tmpZipPath && fs.existsSync(tmpZipPath)) {
      fs.rmSync(tmpZipPath, { force: true });
    }
  }
}

export function enqueueExportJob(jobId) {
  setImmediate(() => {
    runExportJob(jobId).catch(() => {});
  });
}

export function formatExportErrorCsv(failedItems) {
  const esc = (v) => `"${String(v || '').replace(/"/g, '""')}"`;
  const lines = [
    'Admission Number,Full Name,Class / Division,Reason,Missing Items',
    ...(failedItems || []).map((item) =>
      [
        esc(item.admissionNumber),
        esc(item.fullName),
        esc(item.classDivision),
        esc(item.reason),
        esc((item.missing || []).join('; ')),
      ].join(',')
    ),
  ];
  return lines.join('\n');
}
