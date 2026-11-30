/**
 * Local photo storage.
 *
 * Voter photos are saved on the host server's own disk under
 * `uploads/voter-photos/` and served by Express at `/uploads/voter-photos/...`.
 * No third-party cloud is used. The file keeps its old name and exports so
 * existing callers keep working.
 */
const fs = require('fs');
const path = require('path');

const UPLOADS_ROOT = path.join(__dirname, '..', 'uploads');
const PHOTO_DIR = path.join(UPLOADS_ROOT, 'voter-photos');
const PUBLIC_PREFIX = '/uploads/voter-photos/';

fs.mkdirSync(PHOTO_DIR, { recursive: true });

function safeId(publicId) {
  return String(publicId || '').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 180);
}

function publicUrlFor(fileName) {
  const base = (process.env.PUBLIC_URL || '').trim().replace(/\/+$/, '');
  return `${base}${PUBLIC_PREFIX}${fileName}`;
}

/**
 * Copy one extracted photo into permanent local storage.
 * @returns {Promise<string|null>} public URL or null
 */
async function uploadSinglePhoto(filePath, publicId) {
  if (!filePath || !fs.existsSync(filePath)) return null;
  const id = safeId(publicId);
  if (!id) return null;
  try {
    const ext = (path.extname(filePath) || '.jpg').toLowerCase();
    const fileName = `${id}${ext}`;
    await fs.promises.copyFile(filePath, path.join(PHOTO_DIR, fileName));
    return publicUrlFor(fileName);
  } catch (err) {
    console.warn(`[photoStorage] Save failed for ${publicId}:`, err.message);
    return null;
  }
}

async function uploadVoterPhotosBatch(items, concurrency = 15, onProgress = null) {
  const results = new Map();
  if (!items || items.length === 0) return results;
  let completed = 0;
  const total = items.length;
  for (let i = 0; i < items.length; i += concurrency) {
    const chunk = items.slice(i, i + concurrency);
    await Promise.all(chunk.map(async (item) => {
      const url = await uploadSinglePhoto(item.filePath, item.publicId);
      if (url) results.set(item.publicId, url);
      completed++;
      if (onProgress && (completed % 10 === 0 || completed === total)) onProgress(completed, total);
    }));
  }
  return results;
}

/** Resolve a stored URL or bare id to a file path inside PHOTO_DIR (or null). */
function resolvePhotoPath(urlOrId) {
  if (!urlOrId || typeof urlOrId !== 'string') return null;
  const idx = urlOrId.indexOf(PUBLIC_PREFIX);
  if (idx >= 0) {
    const name = path.basename(urlOrId.slice(idx + PUBLIC_PREFIX.length).split(/[?#]/)[0]);
    return name ? path.join(PHOTO_DIR, name) : null;
  }
  const id = safeId(urlOrId);
  if (!id) return null;
  const match = fs.readdirSync(PHOTO_DIR).find((f) => path.parse(f).name === id);
  return match ? path.join(PHOTO_DIR, match) : null;
}

function getPublicIdFromUrl(url) {
  const p = resolvePhotoPath(url);
  return p ? path.parse(p).name : null;
}

async function deleteSinglePhoto(photoUrlOrPublicId) {
  const p = resolvePhotoPath(photoUrlOrPublicId);
  if (!p) return false;
  try {
    await fs.promises.unlink(p);
    return true;
  } catch {
    return false;
  }
}

async function deleteVoterPhotos(photoUrlsOrPublicIds) {
  if (!Array.isArray(photoUrlsOrPublicIds)) return 0;
  let deleted = 0;
  for (const u of photoUrlsOrPublicIds) {
    if (await deleteSinglePhoto(u)) deleted++;
  }
  return deleted;
}

async function deleteOrganizationPhotos(organizationId) {
  if (!organizationId) return false;
  const prefix = `${safeId(organizationId)}_`;
  try {
    const files = await fs.promises.readdir(PHOTO_DIR);
    await Promise.all(files.filter((f) => f.startsWith(prefix)).map((f) => fs.promises.unlink(path.join(PHOTO_DIR, f)).catch(() => {})));
    return true;
  } catch (err) {
    console.warn(`[photoStorage] deleteOrganizationPhotos error for ${organizationId}:`, err.message);
    return false;
  }
}

module.exports = {
  cloudinary: null,
  PHOTO_DIR,
  uploadSinglePhoto,
  uploadVoterPhotosBatch,
  deleteSinglePhoto,
  deleteVoterPhotos,
  deleteOrganizationPhotos,
  getPublicIdFromUrl,
};
