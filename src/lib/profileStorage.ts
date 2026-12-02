import { auth } from './firebase';
import {
  deleteProfilePhotoFromRtdb,
  saveCompressedProfilePhotoToRtdb,
} from './realtimeDb';

const IMAGE_DATA_URL_RE = /^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/i;

export async function deleteProfilePhotosFromStorage(
  uid: string,
  kind: 'avatar' | 'cover'
): Promise<void> {
  if (!uid || auth.currentUser?.uid !== uid) return;
  await deleteProfilePhotoFromRtdb(uid, kind);
}

/**
 * Saves compressed profile avatar/cover images directly to Firebase Realtime Database
 * (`rtdb_profile_media/{uid}/{kind}`) and returns the compressed data URL cleanly
 * without requiring Firebase Storage.
 */
export async function uploadProfilePhotoToStorage(params: {
  uid: string;
  kind: 'avatar' | 'cover';
  dataUrl: string;
  onProgress?: (pct: number) => void;
}): Promise<{ url: string; storagePath: string; storedInStorage: boolean }> {
  const { uid, kind, dataUrl, onProgress } = params;
  if (!uid || auth.currentUser?.uid !== uid) {
    throw new Error('Authentication mismatch: users can only upload their own profile photo.');
  }

  if (dataUrl.startsWith('https://')) {
    onProgress?.(100);
    return { url: dataUrl, storagePath: '', storedInStorage: false };
  }

  if (!IMAGE_DATA_URL_RE.test(dataUrl)) {
    throw new Error('Invalid image encoding. Allowed formats: JPEG, PNG, WebP.');
  }

  onProgress?.(35);
  const rtdbRes = await saveCompressedProfilePhotoToRtdb({
    uid,
    kind,
    dataUrl,
  });
  onProgress?.(100);

  return {
    url: dataUrl,
    storagePath: rtdbRes.rtdbPath,
    storedInStorage: false,
  };
}
