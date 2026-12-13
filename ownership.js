// Every lookup goes through the logged-in user's id, so users can never touch
// projects, pages, Java files, resources or APKs that belong to someone else.
const prisma = require('./prisma');
const { AppError } = require('./errors');

async function requireOwnedProject(projectId, userId, include) {
  const project = await prisma.project.findFirst({ where: { id: projectId, userId }, include });
  if (!project) throw new AppError(404, 'Project not found.');
  return project;
}

async function requireOwnedPage(projectId, pageId, userId) {
  const page = await prisma.xmlPage.findFirst({
    where: { id: pageId, projectId, project: { userId } },
  });
  if (!page) throw new AppError(404, 'Page not found.');
  return page;
}

async function requireOwnedJavaFile(projectId, javaId, userId) {
  const file = await prisma.javaFile.findFirst({
    where: { id: javaId, projectId, project: { userId } },
  });
  if (!file) throw new AppError(404, 'Java file not found.');
  return file;
}

async function requireOwnedResource(projectId, resourceId, userId) {
  const resource = await prisma.resource.findFirst({
    where: { id: resourceId, projectId, project: { userId } },
  });
  if (!resource) throw new AppError(404, 'Resource not found.');
  return resource;
}

async function requireOwnedBuild(buildId, userId) {
  const build = await prisma.buildLog.findFirst({
    where: { id: buildId, project: { userId } },
    include: { project: { select: { id: true, name: true, versionName: true } } },
  });
  if (!build) throw new AppError(404, 'Build not found.');
  return build;
}

module.exports = {
  requireOwnedProject,
  requireOwnedPage,
  requireOwnedJavaFile,
  requireOwnedResource,
  requireOwnedBuild,
};
