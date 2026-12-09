import {
  deleteProfilePhotoFromRtdb,
  saveCompressedProfilePhotoToRtdb,
} from './realtimeDb';
import { uploadVerifiedEyePhotoToSupabaseStorage } from './supabaseRealtime';

const IMAGE_DATA_URL_RE = /^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/i;

export async function deleteProfilePhotosFromStorage(
  uid: string,
  kind: 'avatar' | 'cover'
): Promise<void> {
  if (!uid) return;
  await deleteProfilePhotoFromRtdb(uid, kind);
}

/**
 * Uploads compressed avatar/cover profile images directly to private Supabase Storage
 * (`profile-photos` under `<uid>/...`, resolved via signed URLs; eye verification photos are
 * NEVER written here and use private bucket `eye-verification` exclusively).
 */
export async function uploadProfilePhotoToStorage(params: {
  uid: string;
  kind: 'avatar' | 'cover';
  dataUrl: string;
  onProgress?: (pct: number) => void;
}): Promise<{ url: string; storagePath: string; storedInStorage: boolean }> {
  const { uid, kind, dataUrl, onProgress } = params;
  if (!uid) {
    throw new Error('Profile ID required to save profile photo.');
  }

  if (dataUrl.startsWith('https://')) {
    onProgress?.(100);
    return { url: dataUrl, storagePath: '', storedInStorage: true };
  }

  if (!IMAGE_DATA_URL_RE.test(dataUrl)) {
    throw new Error('Invalid image encoding. Allowed formats: JPEG, PNG, WebP.');
  }

  onProgress?.(25);
  const uploaded = await uploadVerifiedEyePhotoToSupabaseStorage({
    uid,
    dataUrl,
    kind,
  });

  if (uploaded?.publicUrl) {
    onProgress?.(100);
    await saveCompressedProfilePhotoToRtdb({
      uid,
      kind,
      dataUrl: uploaded.publicUrl,
    }).catch(() => {});
    return {
      url: uploaded.publicUrl,
      storagePath: uploaded.storagePath,
      storedInStorage: true,
    };
  }

  onProgress?.(60);
  const res = await saveCompressedProfilePhotoToRtdb({
    uid,
    kind,
    dataUrl,
  });
  onProgress?.(100);

  return {
    url: dataUrl,
    storagePath: res.rtdbPath,
    storedInStorage: false,
  };
}
