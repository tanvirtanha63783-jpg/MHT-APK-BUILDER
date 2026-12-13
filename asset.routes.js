// XML pages, Java files, and image/sound resources.
const express = require('express');
const fs = require('fs');
const path = require('path');
const prisma = require('./prisma');
const { AppError } = require('./errors');
const { requireAuth } = require('./auth.middleware');
const { uploadResource, assertSafeUpload, removeFile } = require('./upload.middleware');
const {
  requireOwnedProject,
  requireOwnedPage,
  requireOwnedJavaFile,
  requireOwnedResource,
} = require('./ownership');
const { publicResource } = require('./serializers');
const { classNameForPage, starterLayoutXml, starterActivityJava } = require('./templates');
const {
  validateLayoutXml,
  validateJavaSource,
  validateResourceName,
} = require('./xmlValidator');

const router = express.Router();
const MAX_TEXT_CHARS = 200_000;
const MAX_RESOURCES_PER_PROJECT = 200;
const PAGE_NAME_RE = /^[a-z][a-z0-9_]{0,40}$/;

async function loadProject(req, res, next) {
  try {
    req.project = await requireOwnedProject(req.params.id, req.user.id);
    next();
  } catch (err) {
    next(err);
  }
}

function checkText(content, label) {
  if (typeof content !== 'string') throw new AppError(400, `${label} content is missing.`);
  if (content.length > MAX_TEXT_CHARS) throw new AppError(413, `${label} is too large (max 200,000 characters).`);
}

// ---------- XML PAGES ----------

// POST /api/projects/:id/pages  { fileName }  -> creates page + matching Java Activity
router.post('/projects/:id/pages', requireAuth, loadProject, async (req, res) => {
  const base = String((req.body || {}).fileName ?? '').trim().toLowerCase().replace(/\.xml$/, '');
  if (!PAGE_NAME_RE.test(base)) {
    throw new AppError(400, 'Page name must start with a letter and use only a-z, 0-9 and _ (example: home).');
  }
  const fileName = `${base}.xml`;
  const className = classNameForPage(base);
  const projectId = req.project.id;

  try {
    const [page, javaFile] = await prisma.$transaction([
      prisma.xmlPage.create({
        data: { projectId, fileName, content: starterLayoutXml(base) },
      }),
      prisma.javaFile.create({
        data: {
          projectId,
          className,
          linkedXml: fileName,
          content: starterActivityJava(req.project.packageName, className, base),
        },
      }),
    ]);
    res.status(201).json({ page, javaFile });
  } catch (err) {
    if (err.code === 'P2002') throw new AppError(409, `A page named ${fileName} already exists.`);
    throw err;
  }
});

// PUT /api/projects/:id/pages/:pageId  { content }
router.put('/projects/:id/pages/:pageId', requireAuth, loadProject, async (req, res) => {
  const page = await requireOwnedPage(req.project.id, req.params.pageId, req.user.id);
  const content = (req.body || {}).content;
  checkText(content, 'XML');

  const check = validateLayoutXml(content);
  if (!check.valid) {
    throw new AppError(400, `XML error in ${page.fileName}: ${check.errors[0]}`, { errors: check.errors });
  }

  const updated = await prisma.xmlPage.update({ where: { id: page.id }, data: { content } });
  await prisma.project.update({ where: { id: req.project.id }, data: { updatedAt: new Date() } });
  res.json({ page: updated });
});

// DELETE /api/projects/:id/pages/:pageId  (main.xml cannot be deleted)
router.delete('/projects/:id/pages/:pageId', requireAuth, loadProject, async (req, res) => {
  const page = await requireOwnedPage(req.project.id, req.params.pageId, req.user.id);
  if (page.isEntry || page.fileName === 'main.xml') {
    throw new AppError(400, 'main.xml is the start page and cannot be deleted.');
  }
  // Remove the page AND the Java Activity linked to it, so the build never breaks
  await prisma.$transaction([
    prisma.javaFile.deleteMany({ where: { projectId: req.project.id, linkedXml: page.fileName } }),
    prisma.xmlPage.delete({ where: { id: page.id } }),
  ]);
  res.json({ success: true });
});

// ---------- JAVA FILES ----------

// PUT /api/projects/:id/java/:javaId  { content }
router.put('/projects/:id/java/:javaId', requireAuth, loadProject, async (req, res) => {
  const file = await requireOwnedJavaFile(req.project.id, req.params.javaId, req.user.id);
  const content = (req.body || {}).content;
  checkText(content, 'Java');

  const check = validateJavaSource(content, file.className);
  if (!check.valid) {
    throw new AppError(400, `Java error in ${file.className}.java: ${check.errors[0]}`, { errors: check.errors });
  }

  const updated = await prisma.javaFile.update({ where: { id: file.id }, data: { content } });
  await prisma.project.update({ where: { id: req.project.id }, data: { updatedAt: new Date() } });
  res.json({ javaFile: updated });
});

// ---------- IMAGES (drawable) & SOUNDS (raw) ----------

// GET /api/projects/:id/resources
router.get('/projects/:id/resources', requireAuth, loadProject, async (req, res) => {
  const resources = await prisma.resource.findMany({
    where: { projectId: req.project.id },
    orderBy: { resourceName: 'asc' },
  });
  res.json({ resources: resources.map(publicResource) });
});

// POST /api/projects/:id/resources  (multipart: type=DRAWABLE|RAW, resourceName, file)
// Same name + type replaces the old file.
router.post('/projects/:id/resources', requireAuth, loadProject, uploadResource, async (req, res) => {
  const file = req.file;
  try {
    if (!file) throw new AppError(400, 'Please choose a file to upload.');

    const type = req.body.type === 'RAW' ? 'RAW' : 'DRAWABLE';
    const ext = await assertSafeUpload(file, type === 'RAW' ? 'audio' : 'image');

    const resourceName = String(req.body.resourceName ?? '').trim().toLowerCase();
    if (!validateResourceName(resourceName)) {
      throw new AppError(400, 'Resource name must start with a letter and use only a-z, 0-9 and _ (example: logo).');
    }

    const projectId = req.project.id;
    const existing = await prisma.resource.findUnique({
      where: { projectId_type_resourceName: { projectId, type, resourceName } },
    });
    if (!existing) {
      const count = await prisma.resource.count({ where: { projectId } });
      if (count >= MAX_RESOURCES_PER_PROJECT) {
        throw new AppError(403, `A project can have up to ${MAX_RESOURCES_PER_PROJECT} resources.`);
      }
    }

    const data = {
      originalExt: ext,
      originalName: path.basename(file.originalname).slice(0, 120),
      storagePath: file.path,
      fileSize: file.size,
    };
    const resource = await prisma.resource.upsert({
      where: { projectId_type_resourceName: { projectId, type, resourceName } },
      create: { projectId, type, resourceName, ...data },
      update: data,
    });

    if (existing) await removeFile(existing.storagePath);
    res.status(201).json({ resource: publicResource(resource) });
  } catch (err) {
    await removeFile(file && file.path);
    throw err;
  }
});

// DELETE /api/projects/:id/resources/:resId
router.delete('/projects/:id/resources/:resId', requireAuth, loadProject, async (req, res) => {
  const resource = await requireOwnedResource(req.project.id, req.params.resId, req.user.id);
  await prisma.resource.delete({ where: { id: resource.id } });
  await removeFile(resource.storagePath);
  res.json({ success: true });
});

// GET /api/resources/:resId/stream  (used by <img> and <audio> previews)
router.get('/resources/:resId/stream', requireAuth, async (req, res) => {
  const resource = await prisma.resource.findFirst({
    where: { id: req.params.resId, project: { userId: req.user.id } },
  });
  if (!resource || !fs.existsSync(resource.storagePath)) {
    throw new AppError(404, 'Resource file not found.');
  }
  res.setHeader('Cache-Control', 'private, max-age=300');
  res.sendFile(path.resolve(resource.storagePath));
});

module.exports = router;
