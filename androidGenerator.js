// Turns database data (pages, Java files, images, sounds, settings) into a real Gradle Android project.
const fsp = require('fs/promises');
const fs = require('fs');
const path = require('path');
const config = require('./config');
const { BuildError } = require('./errors');
const { escapeXml } = require('./templates');

async function writeText(filePath, content) {
  await fsp.mkdir(path.dirname(filePath), { recursive: true });
  await fsp.writeFile(filePath, content, 'utf8');
}

// Makes sure the Java file has the right package line for this project.
function normalizeJava(content, packageName) {
  let src = String(content).replace(/^\uFEFF/, '').trim();
  const pkgRe = /^\s*package\s+[\w.]+\s*;/m;
  if (pkgRe.test(src)) src = src.replace(pkgRe, `package ${packageName};`);
  else src = `package ${packageName};\n\n${src}`;
  return src + '\n';
}

async function generateAndroidProject(project, buildDir) {
  const appDir = path.join(buildDir, 'app');
  const main = path.join(appDir, 'src', 'main');
  const javaDir = path.join(main, 'java', ...project.packageName.split('.'));
  const layoutDir = path.join(main, 'res', 'layout');
  const drawableDir = path.join(main, 'res', 'drawable');
  const rawDir = path.join(main, 'res', 'raw');
  const valuesDir = path.join(main, 'res', 'values');

  await Promise.all([javaDir, layoutDir, drawableDir, rawDir, valuesDir].map((d) => fsp.mkdir(d, { recursive: true })));

  // ----- Gradle files -----
  await writeText(path.join(buildDir, 'settings.gradle'), `pluginManagement {
    repositories { google(); mavenCentral(); gradlePluginPortal() }
}
dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories { google(); mavenCentral() }
}
rootProject.name = "MHTProject"
include ':app'
`);

  await writeText(path.join(buildDir, 'build.gradle'), `plugins {
    id 'com.android.application' version '8.2.2' apply false
}
`);

  await writeText(path.join(buildDir, 'gradle.properties'), `org.gradle.jvmargs=-Xmx1536m -Dfile.encoding=UTF-8
android.useAndroidX=true
android.nonTransitiveRClass=true
`);

  if (process.env.ANDROID_HOME) {
    await writeText(path.join(buildDir, 'local.properties'), `sdk.dir=${process.env.ANDROID_HOME}\n`);
  }

  await writeText(path.join(appDir, 'build.gradle'), `plugins {
    id 'com.android.application'
}

android {
    namespace '${project.packageName}'
    compileSdk 34

    defaultConfig {
        applicationId "${project.packageName}"
        minSdk ${project.minSdk}
        targetSdk ${project.targetSdk}
        versionCode ${project.versionCode}
        versionName "${project.versionName}"
    }

    buildTypes {
        debug {
            minifyEnabled false
        }
    }

    compileOptions {
        sourceCompatibility JavaVersion.VERSION_17
        targetCompatibility JavaVersion.VERSION_17
    }
}

dependencies {
    implementation 'androidx.appcompat:appcompat:1.6.1'
    implementation 'com.google.android.material:material:1.11.0'
    implementation 'androidx.constraintlayout:constraintlayout:2.1.4'
    implementation 'androidx.cardview:cardview:1.0.0'
    implementation 'androidx.recyclerview:recyclerview:1.3.2'
}
`);

  // ----- Launcher icon (copied with its real extension) -----
  let iconAttr = '';
  if (project.iconPath && fs.existsSync(project.iconPath)) {
    const ext = path.extname(project.iconPath).toLowerCase();
    await fsp.copyFile(project.iconPath, path.join(drawableDir, `ic_launcher${ext}`));
    iconAttr = '\n        android:icon="@drawable/ic_launcher"';
  }

  // ----- XML layouts -----
  for (const page of project.pages) {
    await writeText(path.join(layoutDir, page.fileName), page.content);
  }

  // ----- Images (drawable) and sounds (raw) -----
  for (const res of project.resources) {
    const source = res.storagePath;
    if (!fs.existsSync(source)) {
      throw new BuildError(`The file for resource "${res.resourceName}" is missing on the server. Please upload it again.`);
    }
    const targetDir = res.type === 'RAW' ? rawDir : drawableDir;
    await fsp.copyFile(source, path.join(targetDir, `${res.resourceName}${res.originalExt}`));
  }

  // ----- Java Activities + manifest entries -----
  const launcher = project.javaFiles.find((j) => j.linkedXml === 'main.xml') || project.javaFiles[0];
  const activityEntries = [];
  for (const jf of project.javaFiles) {
    await writeText(path.join(javaDir, `${jf.className}.java`), normalizeJava(jf.content, project.packageName));

    const isLauncher = launcher && jf.id === launcher.id;
    if (isLauncher) {
      activityEntries.push(`        <activity
            android:name=".${jf.className}"
            android:exported="true">
            <intent-filter>
                <action android:name="android.intent.action.MAIN" />
                <category android:name="android.intent.category.LAUNCHER" />
            </intent-filter>
        </activity>`);
    } else {
      activityEntries.push(`        <activity
            android:name=".${jf.className}"
            android:exported="false" />`);
    }
  }

  // ----- Values -----
  await writeText(path.join(valuesDir, 'strings.xml'), `<resources>
    <string name="app_name">${escapeXml(project.name)}</string>
</resources>
`);
  await writeText(path.join(valuesDir, 'themes.xml'), `<resources>
    <style name="Theme.MHTApp" parent="Theme.MaterialComponents.DayNight.NoActionBar" />
</resources>
`);

  // ----- AndroidManifest.xml -----
  await writeText(path.join(main, 'AndroidManifest.xml'), `<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android">
    <uses-permission android:name="android.permission.INTERNET" />
    <application
        android:allowBackup="true"${iconAttr}
        android:label="@string/app_name"
        android:supportsRtl="true"
        android:theme="@style/Theme.MHTApp">
${activityEntries.join('\n')}
    </application>
</manifest>
`);
}

module.exports = { generateAndroidProject };
