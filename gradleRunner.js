// Runs a real Gradle build in an isolated temporary folder.
// - Only one or a few builds run at the same time (MAX_CONCURRENT_BUILDS)
// - Gradle is started with a fixed command (no user input reaches the shell)
// - A timeout stops runaway builds
// - Errors are turned into readable messages and saved in the database
const { spawn } = require('child_process');
const path = require('path');
const fsp = require('fs/promises');
const prisma = require('./prisma');
const config = require('./config');
const { BuildError } = require('./errors');
const { generateAndroidProject } = require('./androidGenerator');
const { validateLayoutXml, validateJavaSource, validateResourceName } = require('./xmlValidator');

const waiting = [];
const activeProjects = new Set();
let running = 0;

// Gradle progress: which Gradle task line means which percent
const TASK_PROGRESS = [
  { re: /> Task :app:preBuild/, percent: 25, stage: 'Preparing Dependencies', log: 'Preparing Android libraries (the first build can take several minutes)...' },
  { re: /> Task :app:compileDebugJavaWithJavac/, percent: 45, stage: 'Compiling Java', log: 'Compiling Java Activity sources...' },
  { re: /> Task :app:(merge|process)DebugResources/, percent: 60, stage: 'Processing Resources', log: 'Processing images, sounds and XML layouts...' },
  { re: /> Task :app:packageDebug/, percent: 80, stage: 'Packaging APK', log: 'Packaging DEX bytecode...' },
  { re: /> Task :app:assembleDebug/, percent: 88, stage: 'Signing APK', log: 'Signing the debug APK...' },
];

const HINTS = [
  [/cannot find symbol/i, 'Check spelling of Java variables, class names and R.id / R.layout names. They must match your XML exactly.'],
  [/AAPT: error: resource|resource [\w.@\/]+ not found/i, 'A @drawable/ or R.raw name is used but not uploaded. Upload that image or sound with the exact same name.'],
  [/Could not (resolve|GET|download)/i, 'Gradle could not download a library. The server may be busy or offline. Please try again in a few minutes.'],
  [/SDK location not found|ANDROID_HOME/i, 'The Android SDK is not configured on the server (ANDROID_HOME).'],
  [/Unsupported class file major version|invalid source release/i, 'Java version mismatch on the server. Java 17 is required.'],
  [/package .* does not exist/i, 'An import in your Java file points to a library that is not included. Check your import lines.'],
];

function isProjectBusy(projectId) {
  return activeProjects.has(projectId);
}

function drainQueue() {
  while (running < config.MAX_CONCURRENT_BUILDS && waiting.length) {
    running++;
    waiting.shift().resolve();
  }
  waiting.forEach((job, index) => {
    job.emit({ stage: 'Queued', percent: 2, log: `Waiting for a free build slot (position ${index + 1})...` });
  });
}

function acquireSlot(emit) {
  return new Promise((resolve) => {
    waiting.push({ resolve, emit });
    drainQueue();
  });
}

function releaseSlot() {
  running--;
  drainQueue();
}

// Checks everything we can check before Gradle starts.
function collectProblems(project) {
  const problems = [];
  if (!project.pages.length) problems.push('Your project has no XML pages. Add at least main.xml.');

  for (const page of project.pages) {
    const check = validateLayoutXml(page.content);
    if (!check.valid) problems.push(`${page.fileName}: ${check.errors[0]}`);
  }
  for (const jf of project.javaFiles) {
    const check = validateJavaSource(jf.content, jf.className);
    if (!check.valid) problems.push(`${jf.className}.java: ${check.errors[0]}`);
  }
  if (!project.javaFiles.some((j) => j.linkedXml === 'main.xml')) {
    problems.push('No Java Activity is linked to main.xml. The app needs a start Activity.');
  }
  for (const res of project.resources) {
    if (!validateResourceName(res.resourceName)) problems.push(`Resource name "${res.resourceName}" is not valid.`);
  }
  return problems;
}

function lastLines(text, count) {
  return text.trim().split('\n').slice(-count).join('\n');
}

function extractErrors(output) {
  const interesting = /\.java:\d+: error:|\.xml:\d+|AAPT: error|error: |FAILURE:|What went wrong|Could not (resolve|find|download)|Execution failed for task/;
  const picked = [...new Set(output.split('\n').filter((l) => interesting.test(l)).map((l) => l.trim()))].slice(0, 15);

  const hints = HINTS.filter(([re]) => re.test(output)).map(([, text]) => text);
  const body = picked.length ? picked.join('\n') : lastLines(output, 25);
  return (hints.length ? hints.join('\n') + '\n\n' : '') + body;
}

// Starts Gradle, streams progress, and resolves with the full log when it succeeds.
function runGradle({ buildDir, emit }) {
  return new Promise((resolve, reject) => {
    let output = '';
    let pending = '';
    let finished = false;

    const env = { ...process.env, GRADLE_USER_HOME: config.GRADLE_CACHE_DIR };
    const child = spawn(
      config.GRADLE_BIN,
      ['assembleDebug', '--no-daemon', '--console=plain', '--warning-mode=none', '--stacktrace'],
      { cwd: buildDir, env }
    );

    const finish = (err) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      if (err) reject(err);
      else resolve(output);
    };

    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      finish(new BuildError(`Build stopped: it took longer than ${Math.round(config.BUILD_TIMEOUT_MS / 60000)} minutes.`));
    }, config.BUILD_TIMEOUT_MS);

    const handleLine = (line) => {
      const step = TASK_PROGRESS.find((t) => t.re.test(line));
      if (step) emit({ stage: step.stage, percent: step.percent, log: step.log });
    };

    const onChunk = (chunk) => {
      const text = chunk.toString();
      output += text;
      if (output.length > 400_000) output = output.slice(-300_000);
      pending += text;
      let idx;
      while ((idx = pending.indexOf('\n')) !== -1) {
        handleLine(pending.slice(0, idx).replace(/\r$/, ''));
        pending = pending.slice(idx + 1);
      }
    };

    child.stdout.on('data', onChunk);
    child.stderr.on('data', onChunk);

    // Without this handler a missing Gradle binary would crash the whole server
    child.on('error', (err) => {
      const msg = err.code === 'ENOENT'
        ? 'Gradle is not installed on this server (GRADLE_BIN not found).'
        : `Could not start Gradle: ${err.message}`;
      finish(new BuildError(msg));
    });

    child.on('close', (code) => {
      if (code === 0) finish(null);
      else finish(new BuildError(extractErrors(output)));
    });
  });
}

async function executeBuild({ project, buildId, emit }) {
  const buildDir = path.join(config.BUILD_TMP_DIR, buildId);
  try {
    emit({ stage: 'Checking Project', percent: 5, log: 'Checking XML layouts, Java classes and resources...' });
    const problems = collectProblems(project);
    if (problems.length) throw new BuildError(problems.join('\n'));

    emit({ stage: 'Generating Project', percent: 12, log: 'Creating AndroidManifest.xml and Gradle files...' });
    await generateAndroidProject(project, buildDir);

    await runGradle({ buildDir, emit });

    emit({ stage: 'Verifying APK', percent: 94, log: 'Checking the generated APK file...' });
    const generated = path.join(buildDir, 'app', 'build', 'outputs', 'apk', 'debug', 'app-debug.apk');
    const stats = await fsp.stat(generated).catch(() => null);
    if (!stats || !stats.isFile() || stats.size < 10_000) {
      throw new BuildError('Gradle finished, but no valid APK was produced.');
    }

    const outDir = path.join(config.APKS_DIR, project.userId);
    await fsp.mkdir(outDir, { recursive: true });
    const finalPath = path.join(outDir, `${buildId}.apk`);
    await fsp.copyFile(generated, finalPath);

    await prisma.buildLog.update({
      where: { id: buildId },
      data: { status: 'SUCCESS', apkPath: finalPath, apkSize: stats.size, errorOutput: null },
    });

    emit({
      stage: 'Complete',
      percent: 100,
      status: 'SUCCESS',
      apkSize: stats.size,
      downloadUrl: `/api/builds/${buildId}/download`,
      log: 'APK is ready to download.',
    });
  } finally {
    await fsp.rm(buildDir, { recursive: true, force: true }).catch(() => {});
  }
}

// Never throws: every outcome is saved to the database and sent to the client.
async function runBuild({ project, buildId, emit }) {
  activeProjects.add(project.id);
  let hasSlot = false;
  try {
    await acquireSlot(emit);
    hasSlot = true;
    await prisma.buildLog.update({ where: { id: buildId }, data: { status: 'BUILDING' } });
    await executeBuild({ project, buildId, emit });
  } catch (err) {
    const isKnown = err instanceof BuildError;
    if (!isKnown) console.error('[build] unexpected error:', err);
    const message = isKnown ? err.message : 'Unexpected server error during the build. Please try again.';
    await prisma.buildLog
      .update({ where: { id: buildId }, data: { status: 'FAILED', errorOutput: message } })
      .catch(() => {});
    emit({ stage: 'Build Failed', percent: 100, status: 'FAILED', error: message });
  } finally {
    if (hasSlot) releaseSlot();
    activeProjects.delete(project.id);
  }
}

module.exports = { runBuild, isProjectBusy };
