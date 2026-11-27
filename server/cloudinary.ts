import crypto from 'node:crypto';
import dotenv from 'dotenv';

dotenv.config();

interface CloudinaryConfig {
  cloudName: string;
  uploadPreset: string;
  apiKey?: string;
  apiSecret?: string;
}

export interface CloudinaryUploadResult {
  publicId: string;
  secureUrl: string;
  format: string;
  width: number;
  height: number;
  bytes: number;
  deleteToken?: string;
}

function getCloudinaryConfig(): CloudinaryConfig | null {
  const directCloud = process.env.CLOUDINARY_CLOUD_NAME?.trim() || '';
  const directKey = process.env.CLOUDINARY_API_KEY?.trim() || '';
  const directSecret = process.env.CLOUDINARY_API_SECRET?.trim() || '';
  const uploadPreset = process.env.CLOUDINARY_UPLOAD_PRESET?.trim() || '';

  const cloudinaryUrl = process.env.CLOUDINARY_URL?.trim() || '';
  let urlConfig: { cloudName: string; apiKey: string; apiSecret: string } | null = null;
  if (cloudinaryUrl.startsWith('cloudinary://')) {
    try {
      const parsed = new URL(cloudinaryUrl);
      const cloudName = parsed.hostname.trim();
      const apiKey = decodeURIComponent(parsed.username).trim();
      const apiSecret = decodeURIComponent(parsed.password).trim();
      if (cloudName && apiKey && apiSecret && /^[a-zA-Z0-9_-]+$/.test(cloudName)) {
        urlConfig = { cloudName, apiKey, apiSecret };
      }
    } catch {
      urlConfig = null;
    }
  }

  if (directCloud && !/^[a-zA-Z0-9_-]+$/.test(directCloud)) {
    throw new Error('CLOUDINARY_CLOUD_NAME inválido.');
  }

  const cloudName = directCloud || urlConfig?.cloudName || '';
  if (!cloudName) return null;

  const explicitCredentials = directKey && directSecret
    ? { apiKey: directKey, apiSecret: directSecret }
    : null;
  const urlCredentials =
    urlConfig && (!directCloud || directCloud === urlConfig.cloudName)
      ? { apiKey: urlConfig.apiKey, apiSecret: urlConfig.apiSecret }
      : null;
  const credentials = explicitCredentials || urlCredentials;

  if (!credentials && !uploadPreset) return null;
  return {
    cloudName,
    uploadPreset,
    ...(credentials || {}),
  };
}

export function isCloudinaryConfigured(): boolean {
  try {
    return getCloudinaryConfig() !== null;
  } catch {
    return false;
  }
}

function signCloudinaryParams(params: Record<string, string | number>, apiSecret: string): string {
  const serialized = Object.keys(params)
    .sort()
    .map((key) => `${key}=${params[key]}`)
    .join('&');
  return crypto.createHash('sha1').update(`${serialized}${apiSecret}`).digest('hex');
}

export async function uploadImageToCloudinary(
  buffer: Buffer,
  options: {
    publicId: string;
    folder?: string;
    mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
  },
): Promise<CloudinaryUploadResult> {
  const config = getCloudinaryConfig();
  if (!config) {
    throw new Error('Cloudinary não está configurado no servidor.');
  }

  const folder = options.folder || 'alyne-games/click-awards';

  const form = new FormData();
  const ext = options.mimeType === 'image/png' ? 'png' : options.mimeType === 'image/webp' ? 'webp' : 'jpg';
  const blob = new Blob([new Uint8Array(buffer)], { type: options.mimeType });
  form.append('file', blob, `${options.publicId}.${ext}`);
  form.append('folder', folder);
  form.append('public_id', options.publicId);

  if (config.apiKey && config.apiSecret) {
    const timestamp = Math.floor(Date.now() / 1000);
    const signature = signCloudinaryParams(
      {
        folder,
        public_id: options.publicId,
        timestamp,
      },
      config.apiSecret,
    );
    form.append('api_key', config.apiKey);
    form.append('timestamp', String(timestamp));
    form.append('signature', signature);
  } else {
    form.append('upload_preset', config.uploadPreset);
  }

  const endpoint = `https://api.cloudinary.com/v1_1/${config.cloudName}/image/upload`;
  const res = await fetch(endpoint, {
    method: 'POST',
    body: form,
    signal: AbortSignal.timeout(25000),
  });

  const data = (await res.json().catch(() => ({}))) as {
    public_id?: string;
    secure_url?: string;
    format?: string;
    width?: number;
    height?: number;
    bytes?: number;
    delete_token?: string;
    error?: { message?: string };
  };

  if (!res.ok || !data.public_id || !data.secure_url) {
    throw new Error(data.error?.message || 'Falha ao enviar a imagem para o Cloudinary.');
  }

  return {
    publicId: data.public_id,
    secureUrl: data.secure_url,
    format: data.format || ext,
    width: Number(data.width || 0),
    height: Number(data.height || 0),
    bytes: Number(data.bytes || buffer.length),
    deleteToken: typeof data.delete_token === 'string' ? data.delete_token : undefined,
  };
}

export async function deleteImageFromCloudinary(
  publicId: string,
  deleteToken?: string,
): Promise<boolean> {
  const config = getCloudinaryConfig();
  if (!config || !publicId || publicId.startsWith('local:')) {
    return false;
  }

  if (config.apiKey && config.apiSecret) {
    const timestamp = Math.floor(Date.now() / 1000);
    const signature = signCloudinaryParams(
      {
        invalidate: 'true',
        public_id: publicId,
        timestamp,
      },
      config.apiSecret,
    );

    const body = new URLSearchParams({
      public_id: publicId,
      invalidate: 'true',
      api_key: config.apiKey,
      timestamp: String(timestamp),
      signature,
    });

    const endpoint = `https://api.cloudinary.com/v1_1/${config.cloudName}/image/destroy`;
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: body.toString(),
        signal: AbortSignal.timeout(15000),
      });
      const data = (await res.json().catch(() => ({}))) as {
        result?: string;
        error?: { message?: string };
      };
      if (res.ok && (data.result === 'ok' || data.result === 'not found')) {
        return true;
      }
      console.warn('Cloudinary signed destroy did not remove asset:', {
        publicId,
        status: res.status,
        result: data.result,
        error: data.error?.message,
      });
    } catch (err) {
      console.warn('Could not delete Cloudinary image via signed API:', err);
    }
  }

  if (deleteToken) {
    const tokenEndpoint = `https://api.cloudinary.com/v1_1/${config.cloudName}/delete_by_token`;
    try {
      const res = await fetch(tokenEndpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ token: deleteToken }).toString(),
        signal: AbortSignal.timeout(15000),
      });
      const data = (await res.json().catch(() => ({}))) as {
        result?: string;
        error?: { message?: string };
      };
      if (res.ok && data.result === 'ok') {
        return true;
      }
      console.warn('Cloudinary delete_by_token did not remove asset:', {
        publicId,
        status: res.status,
        result: data.result,
        error: data.error?.message,
      });
    } catch (err) {
      console.warn('Could not delete Cloudinary image via delete_token:', err);
    }
  } else if (!config.apiKey || !config.apiSecret) {
    console.warn(
      'Cloudinary asset not deleted remotely because CLOUDINARY_API_KEY/CLOUDINARY_API_SECRET are not configured and no delete_token was returned by the upload preset.',
      { publicId },
    );
  }

  return false;
}
