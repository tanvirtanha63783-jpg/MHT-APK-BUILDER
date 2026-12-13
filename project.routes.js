// Project CRUD: list, create (with launcher icon), details, settings, delete, icon.
const express = require('express');
const fs = require('fs');
const path = require('path');
const prisma = require('./prisma');
const config = require('./config');
const { AppError } = require('./errors');
const { requireAuth } = require('./auth.middleware');
const { uploadIcon, assertSafeUpload, removeFile } = require('./upload.middleware');
const { requireOwnedProject } = require('./ownership');
const { publicProject, publicProjectDetail } = require('./serializers');
const { defaultMainXml, defaultMainActivity } = require('./templates');
const { validatePackageName, validateVersionName } = require('./xmlValidator');

const router = express.Router();
router.use(requireAuth);

// Validates only the fields that were sent. Used by create and settings screens.
function parseSettings(input, current = {}) {
  const out = {};

  if (input.name !== undefined) {
    const name = String(input.name).trim();
    if (name.length < 1 || name.length > 40) throw new AppError(400, 'App name must be 1 to 40 characters.');
    out.name = name;
  }
  if (input.packageName !== undefined) {
    const pkg = String(input.packageName).trim();
    if (!validatePackageName(pkg)) {
      throw new AppError(400, 'Package name must look like com.mht.myapp (lowercase letters, numbers and dots).');
    }
    out.packageName = pkg;
  }
  if (input.versionName !== undefined) {
    const version = String(input.versionName).trim();
    if (!validateVersionName(version)) {
      throw new AppError(400, 'Version name: 1 to 20 letters, numbers, dots or dashes (example: 1.0).');
    }
    out.versionName = version;
  }
  const numericFields = [
    ['versionCode', 1, 2147483647, 'Version code'],
    ['minSdk', 21, 34, 'Min SDK'],
    ['targetSdk', 21, 34, 'Target SDK'],
  ];
  for (const [key, min, max, label] of numericFields) {
    if (input[key] !== undefined) {
      const n = Number(input[key]);
      if (!Number.isInteger(n) || n < min || n > max) {
        throw new AppError(400, `${label} must be a whole number from ${min} to ${max}.`);
      }
      out[key] = n;
    }
  }

  const minSdk = out.minSdk ?? current.minSdk ?? 24;
  const targetSdk = out.targetSdk ?? current.targetSdk ?? 34;
  if (targetSdk < minSdk) throw new AppError(400, 'Target SDK cannot be lower than Min SDK.');
  return out;
}

async function removeProjectFiles(project) {
  const jobs = [];
  if (project.iconPath) jobs.push(removeFile(project.iconPath));
  for (const r of project.resources || []) jobs.push(removeFile(r.storagePath));
  for (const b of project.builds || []) if (b.apkPath) jobs.push(removeFile(b.apkPath));
  await Promise.all(jobs);
}

// GET /api/projects
router.get('/', async (req, res) => {
  const projects = await prisma.project.findMany({
    where: { userId: req.user.id },
    orderBy: { updatedAt: 'desc' },
    include: { _count: { select: { pages: true, builds: true } } },
  });
  res.json({ projects: projects.map(publicProject) });
});

// POST /api/projects  (multipart: name, packageName, optional icon file)
router.post('/', uploadIcon, async (req, res) => {
  const file = req.file;
  try {
    const count = await prisma.project.count({ where: { userId: req.user.id } });
    if (count >= config.MAX_PROJECTS_PER_USER) {
      throw new AppError(403, `You can have up to ${config.MAX_PROJECTS_PER_USER} projects.`);
    }

    const body = req.body || {};
    const settings = parseSettings({ name: body.name, packageName: body.packageName });
    if (!settings.name || !settings.packageName) {
      throw new AppError(400, 'Project name and package name are required.');
    }

    let iconPath = null;
    if (file) {
      await assertSafeUpload(file, 'image');
      iconPath = file.path;
    }

    const project = await prisma.project.create({
      data: {
        userId: req.user.id,
        name: settings.name,
        packageName: settings.packageName,
        iconPath,
        pages: {
          create: [{ fileName: 'main.xml', content: defaultMainXml(settings.name), isEntry: true }],
        },
        javaFiles: {
          create: [{
            className: 'MainActivity',
            linkedXml: 'main.xml',
            content: defaultMainActivity(settings.packageName),
          }],
        },
      },
      include: { pages: true, javaFiles: true, resources: true },
    });
    res.status(201).json({ project: publicProjectDetail(project) });
  } catch (err) {
    await removeFile(file && file.path);
    throw err;
  }
});

// GET /api/projects/:id
router.get('/:id', async (req, res) => {
  const project = await requireOwnedProject(req.params.id, req.user.id, {
    pages: { orderBy: { fileName: 'asc' } },
    javaFiles: true,
    resources: true,
    builds: { orderBy: { createdAt: 'desc' }, take: 10 },
  });
  res.json({ project: publicProjectDetail(project) });
});

// PATCH /api/projects/:id  (project settings)
router.patch('/:id', async (req, res) => {
  const project = await requireOwnedProject(req.params.id, req.user.id);
  const data = parseSettings(req.body || {}, project);
  if (Object.keys(data).length === 0) throw new AppError(400, 'Nothing to update.');

  const updated = await prisma.project.update({ where: { id: project.id }, data });
  res.json({ project: publicProject(updated) });
});

// DELETE /api/projects/:id
router.delete('/:id', async (req, res) => {
  const project = await requireOwnedProject(req.params.id, req.user.id, {
    resources: true,
    builds: true,
  });
  await prisma.project.delete({ where: { id: project.id } });
  await removeProjectFiles(project);
  res.json({ success: true });
});

// GET /api/projects/:id/icon  (used by <img> on the dashboard)
router.get('/:id/icon', async (req, res) => {
  const project = await requireOwnedProject(req.params.id, req.user.id);
  if (!project.iconPath || !fs.existsSync(project.iconPath)) {
    throw new AppError(404, 'This project has no icon.');
  }
  res.setHeader('Cache-Control', 'private, max-age=300');
  res.sendFile(path.resolve(project.iconPath));
});

module.exports = router;
