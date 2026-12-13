// Removes server-only paths (icon, APK, resource files) before sending data to the browser.
function publicProject(project) {
  const { iconPath, ...rest } = project;
  return { ...rest, hasIcon: Boolean(iconPath) };
}

function publicResource(resource) {
  const { storagePath, ...rest } = resource;
  return rest;
}

function publicBuild(build) {
  const { apkPath, project, ...rest } = build;
  return rest;
}

function publicProjectDetail(project) {
  return {
    ...publicProject(project),
    pages: project.pages ?? [],
    javaFiles: project.javaFiles ?? [],
    resources: (project.resources ?? []).map(publicResource),
    builds: (project.builds ?? []).map(publicBuild),
  };
}

module.exports = { publicProject, publicResource, publicBuild, publicProjectDetail };
