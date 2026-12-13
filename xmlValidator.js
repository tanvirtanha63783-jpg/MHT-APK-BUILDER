// Checks XML, Java, names and package names BEFORE we spend time on Gradle.
// Gives simple, readable error messages for beginners.
const { DOMParser } = require('@xmldom/xmldom');

const RESOURCE_NAME_RE = /^[a-z][a-z0-9_]{0,40}$/;
const CLASS_NAME_RE = /^[A-Z][A-Za-z0-9_]{0,60}$/;
const PACKAGE_RE = /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/;
const VERSION_NAME_RE = /^[A-Za-z0-9._-]{1,20}$/;

function validatePackageName(name) {
  return typeof name === 'string' && name.length <= 100 && PACKAGE_RE.test(name);
}

function validateResourceName(name) {
  return typeof name === 'string' && RESOURCE_NAME_RE.test(name);
}

function validateClassName(name) {
  return typeof name === 'string' && CLASS_NAME_RE.test(name);
}

function validateVersionName(name) {
  return typeof name === 'string' && VERSION_NAME_RE.test(name);
}

function parseXml(text) {
  const errors = [];
  const parser = new DOMParser({
    errorHandler: {
      warning() {},
      error: (msg) => errors.push(String(msg).trim()),
      fatalError: (msg) => errors.push(String(msg).trim()),
    },
  });
  let doc = null;
  try {
    doc = parser.parseFromString(text, 'text/xml');
  } catch (err) {
    errors.push(err.message);
  }
  return { doc, errors };
}

function validateLayoutXml(content) {
  const text = String(content ?? '');
  if (!text.trim()) return { valid: false, errors: ['The XML file is empty.'] };

  const { doc, errors } = parseXml(text);
  if (errors.length) return { valid: false, errors };

  const root = doc && doc.documentElement;
  if (!root) return { valid: false, errors: ['The XML has no root element (for example <LinearLayout>).'] };
  return { valid: true, errors: [] };
}

function stripCommentsAndStrings(text) {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/.*$/gm, '')
    .replace(/"(?:\\.|[^"\\\n])*"/g, '""')
    .replace(/'(?:\\.|[^'\\\n])'/g, "''");
}

function validateJavaSource(content, className) {
  const text = String(content ?? '');
  const errors = [];
  if (!text.trim()) errors.push('The Java file is empty.');

  if (validateClassName(className)) {
    if (!new RegExp(`\\bclass\\s+${className}\\b`).test(text)) {
      errors.push(`Java class "${className}" was not found. The class name must match the file name.`);
    }
  } else {
    errors.push(`"${className}" is not a valid Java class name.`);
  }

  const clean = stripCommentsAndStrings(text);
  const opens = (clean.match(/\{/g) || []).length;
  const closes = (clean.match(/\}/g) || []).length;
  if (opens !== closes) {
    errors.push(`Curly braces { } do not match (${opens} opening, ${closes} closing).`);
  }
  return { valid: errors.length === 0, errors };
}

module.exports = {
  validatePackageName,
  validateResourceName,
  validateClassName,
  validateVersionName,
  validateLayoutXml,
  validateJavaSource,
};
