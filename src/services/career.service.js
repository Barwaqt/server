import { db, transaction } from "../config/database.js";
import { assert } from "../utils/error.js";
import { pagination } from "../validators/common.validator.js";
import { detect } from "./upload.service.js";

const audit = (tx, user, action, entityId) =>
  tx.auditLog.create({ data: { actorId: user.id, action, entityId } });

const summary = {
  id: true,
  title: true,
  department: true,
  city: true,
  employmentType: true,
  active: true,
  createdAt: true,
};

// The storefront only shows open roles; the full description is returned so the
// page can expand a role without a second request.
export async function openJobs() {
  return db.jobPost.findMany({
    where: { active: true },
    orderBy: { createdAt: "desc" },
    select: { ...summary, description: true, requirements: true },
  });
}

export async function jobPosts(q) {
  const where = q.search
    ? { title: { contains: q.search, mode: "insensitive" } }
    : {};
  const [items, total] = await Promise.all([
    db.jobPost.findMany({
      where,
      ...pagination(q),
      orderBy: { createdAt: "desc" },
      select: { ...summary, description: true, requirements: true },
    }),
    db.jobPost.count({ where }),
  ]);
  return { items, total, page: q.page, limit: q.limit };
}

export async function saveJobPost(user, id, input) {
  return transaction(async (tx) => {
    if (id) assert(await tx.jobPost.findUnique({ where: { id } }), 404, "Job not found");
    const row = id
      ? await tx.jobPost.update({ where: { id }, data: input })
      : await tx.jobPost.create({ data: input });
    await audit(tx, user, id ? "JOB_UPDATED" : "JOB_CREATED", row.id);
    return row;
  });
}

export async function deleteJobPost(user, id) {
  return transaction(async (tx) => {
    assert(await tx.jobPost.findUnique({ where: { id } }), 404, "Job not found");
    await tx.jobPost.delete({ where: { id } });
    await audit(tx, user, "JOB_DELETED", id);
  });
}

/**
 * Reads the uploaded CV and checks that it is a real PDF. Base64 is used so the
 * storefront sends the file as JSON, the same way uploads work on the API.
 */
export function readCv(cv) {
  assert(
    /^[A-Za-z0-9+/]+={0,2}$/.test(cv.data) && cv.data.length % 4 === 0,
    422,
    "Invalid CV file data",
  );
  const buffer = Buffer.from(cv.data, "base64");
  assert(
    buffer.length > 0 && buffer.length <= 5 * 1024 * 1024,
    413,
    "Your CV must be 5 MB or smaller",
  );
  assert(detect(buffer) === "application/pdf", 422, "Attach your CV as a PDF file");
  return {
    filename: cv.filename.replace(/[^\w.\- ]+/g, "_").slice(0, 120) || "cv.pdf",
    content: buffer,
    contentType: "application/pdf",
  };
}

export async function applicationJob(jobId) {
  if (!jobId) return null;
  const job = await db.jobPost.findUnique({
    where: { id: jobId },
    select: { title: true, department: true, city: true, active: true },
  });
  assert(job, 404, "This role is no longer open");
  assert(job.active, 410, "This role is no longer open");
  return job;
}
