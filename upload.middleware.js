// Secure file uploads: allowed extensions, size limit, random file names,
// and a check of the real file contents (magic bytes) so renamed files are rejected.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const multer = require('multer');
const config = require('./config');
const { AppError } = require('./errors');

fs.mkdirSync(config.UPLOADS_DIR, { recursive: true });

const IMAGE_EXT = ['.png', '.jpg', '.jpeg', '.webp'];
const AUDIO_EXT = ['.mp3', '.wav', '.ogg'];
const ALLOWED_EXT = new Set([...IMAGE_EXT, ...AUDIO_EXT]);

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, config.UPLOADS_DIR),
  filename: (req, file, cb) => {
    // Never keep the user's file name on disk: use a random name plus a safe extension
    const ext = path.extname(file.originalname).toLowerCase();
    cb(null, `${crypto.randomUUID()}${ALLOWED_EXT.has(ext) ? ext : ''}`);
  },
});

function fileFilter(req, file, cb) {
  const ext = path.extname(file.originalname).toLowerCase();
  if (!ALLOWED_EXT.has(ext)) {
    return cb(new AppError(400, `File type "${ext || 'unknown'}" is not allowed. Use PNG, JPG, WEBP, MP3, WAV or OGG.`));
  }
  cb(null, true);
}

const upload = multer({
  storage,
  fileFilter,
  limits: { fileSize: config.MAX_UPLOAD_MB * 1024 * 1024, files: 1 },
});

const uploadIcon = upload.single('icon');
const uploadResource = upload.single('file');

// Reads the first bytes of the file and confirms they match the claimed type.
async function hasValidSignature(filePath, ext) {
  const handle = await fs.promises.open(filePath, 'r');
  try {
    const buf = Buffer.alloc(12);
    const { bytesRead } = await handle.read(buf, 0, 12, 0);
    const head = buf.subarray(0, bytesRead);
    const text = (start, len) => head.subarray(start, start + len).toString('latin1');
    switch (ext) {
      case '.png': return head[0] === 0x89 && text(1, 3) === 'PNG';
      case '.jpg':
      case '.jpeg': return head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff;
      case '.webp': return text(0, 4) === 'RIFF' && text(8, 4) === 'WEBP';
      case '.wav': return text(0, 4) === 'RIFF' && text(8, 4) === 'WAVE';
      case '.ogg': return text(0, 4) === 'OggS';
      case '.mp3': return text(0, 3) === 'ID3' || (head[0] === 0xff && (head[1] & 0xe0) === 0xe0);
      default: return false;
    }
  } finally {
    await handle.close();
  }
}

// kind: 'image' or 'audio'. Returns the safe extension, or throws and deletes the file.
async function assertSafeUpload(file, kind) {
  const ext = path.extname(file.originalname).toLowerCase();
  const allowed = kind === 'audio' ? AUDIO_EXT : IMAGE_EXT;
  if (!allowed.includes(ext)) {
    await removeFile(file.path);
    throw new AppError(400, kind === 'audio' ? 'Sounds must be MP3, WAV or OGG.' : 'Images must be PNG, JPG or WEBP.');
  }
  if (!(await hasValidSignature(file.path, ext))) {
    await removeFile(file.path);
    throw new AppError(400, 'The file content does not match its extension. Please upload a real image or sound file.');
  }
  return ext;
}

async function removeFile(filePath) {
  if (!filePath) return;
  await fs.promises.rm(filePath, { force: true }).catch(() => {});
}

module.exports = { uploadIcon, uploadResource, assertSafeUpload, removeFile, IMAGE_EXT, AUDIO_EXT, multer };
