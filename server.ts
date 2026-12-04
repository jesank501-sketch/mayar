import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http, { type IncomingMessage } from 'node:http';
import { createRequire } from 'node:module';
import path from 'node:path';
import { GoogleGenAI } from '@google/genai';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import type { PushSubscription as WebPushSubscription } from 'web-push';
import {
  BOOTSTRAPPED_ADMIN_EMAIL,
  checkAdminDocWithToken as checkAdminDocWithTokenShared,
  type ChatTurnInput,
  collectGeminiApiKeys,
  type FirebaseAppletConfig,
  generateTumpaChatReply,
  isAllowedClientCaller,
  isBootstrappedAdminEmail,
  isModelNotFoundOrUnsupportedError,
  isThreadOwnedByCaller,
  normalizeChatTurns,
  parseTumpaReplyStage,
  resolveGeminiErrorPayload,
  SAFE_ID_REGEX as SHARED_SAFE_ID_REGEX,
  verifyFirebaseIdToken as verifyFirebaseIdTokenShared,
} from './shared/tumpaAi.ts';

const require = createRequire(import.meta.url);
const webpush = require('web-push') as typeof import('web-push');

const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
const firebaseConfig = JSON.parse(
  fs.readFileSync(configPath, 'utf-8'),
) as FirebaseAppletConfig;

const SAFE_ID_REGEX = SHARED_SAFE_ID_REGEX;
const UPLOAD_ROOT = path.resolve(process.cwd(), 'uploads');
fs.mkdirSync(UPLOAD_ROOT, { recursive: true });

const PUSH_STORE_DIR = path.resolve(UPLOAD_ROOT, '_push');
fs.mkdirSync(PUSH_STORE_DIR, { recursive: true });
const VAPID_KEYS_PATH = path.join(PUSH_STORE_DIR, 'vapid.json');
const SUBSCRIPTIONS_PATH = path.join(PUSH_STORE_DIR, 'subscriptions.json');

interface VapidKeyPair {
  publicKey: string;
  privateKey: string;
}

function loadOrCreateVapidKeys(): VapidKeyPair {
  const envPub = process.env.VAPID_PUBLIC_KEY?.trim();
  const envPriv = process.env.VAPID_PRIVATE_KEY?.trim();
  if (envPub && envPriv) {
    return { publicKey: envPub, privateKey: envPriv };
  }
  try {
    if (fs.existsSync(VAPID_KEYS_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(VAPID_KEYS_PATH, 'utf-8')) as Partial<VapidKeyPair>;
      if (parsed.publicKey && parsed.privateKey) {
        return { publicKey: parsed.publicKey, privateKey: parsed.privateKey };
      }
    }
  } catch {
    // Regenerate on corrupt file
  }
  const generated = webpush.generateVAPIDKeys();
  fs.writeFileSync(VAPID_KEYS_PATH, JSON.stringify(generated, null, 2));
  return generated;
}

const vapidKeys = loadOrCreateVapidKeys();
webpush.setVapidDetails(
  `mailto:${BOOTSTRAPPED_ADMIN_EMAIL}`,
  vapidKeys.publicKey,
  vapidKeys.privateKey,
);

type SubscriptionMap = Record<string, WebPushSubscription[]>;

function loadPushSubscriptions(): SubscriptionMap {
  try {
    if (fs.existsSync(SUBSCRIPTIONS_PATH)) {
      const raw = JSON.parse(fs.readFileSync(SUBSCRIPTIONS_PATH, 'utf-8')) as unknown;
      if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
        return raw as SubscriptionMap;
      }
    }
  } catch {
    // Return empty map on parse error
  }
  return {};
}

const pushSubscriptions: SubscriptionMap = loadPushSubscriptions();

function savePushSubscriptions(): void {
  try {
    fs.writeFileSync(SUBSCRIPTIONS_PATH, JSON.stringify(pushSubscriptions, null, 2));
  } catch (err) {
    console.error('Failed to persist push subscriptions:', err);
  }
}

function isValidWebPushSubscription(sub: unknown): sub is WebPushSubscription {
  if (!sub || typeof sub !== 'object') return false;
  const candidate = sub as Partial<WebPushSubscription>;
  if (
    typeof candidate.endpoint !== 'string' ||
    !candidate.endpoint.startsWith('https://') ||
    candidate.endpoint.length > 2000
  ) {
    return false;
  }
  if (!candidate.keys || typeof candidate.keys !== 'object') return false;
  return (
    typeof candidate.keys.p256dh === 'string' &&
    candidate.keys.p256dh.length > 10 &&
    typeof candidate.keys.auth === 'string' &&
    candidate.keys.auth.length > 6
  );
}

const SAFE_FILE_REGEX =
  /^[a-zA-Z0-9_\-]+\.(mp4|webm|mov|mp3|wav|ogg|m4a|jpg|jpeg|png|webp|gif|aac|amr|3gp)$/;

const MIME_MAP: Record<
  string,
  { ext: string; kind: 'image' | 'video' | 'audio'; contentType: string }
> = {
  'image/jpeg': { ext: 'jpg', kind: 'image', contentType: 'image/jpeg' },
  'image/jpg': { ext: 'jpg', kind: 'image', contentType: 'image/jpeg' },
  'image/png': { ext: 'png', kind: 'image', contentType: 'image/png' },
  'image/webp': { ext: 'webp', kind: 'image', contentType: 'image/webp' },
  'image/gif': { ext: 'gif', kind: 'image', contentType: 'image/gif' },
  'image/avif': { ext: 'webp', kind: 'image', contentType: 'image/avif' },
  'image/heic': { ext: 'jpg', kind: 'image', contentType: 'image/heic' },
  'image/heif': { ext: 'jpg', kind: 'image', contentType: 'image/heif' },
  'video/mp4': { ext: 'mp4', kind: 'video', contentType: 'video/mp4' },
  'video/x-m4v': { ext: 'mp4', kind: 'video', contentType: 'video/mp4' },
  'video/webm': { ext: 'webm', kind: 'video', contentType: 'video/webm' },
  'video/quicktime': { ext: 'mov', kind: 'video', contentType: 'video/quicktime' },
  'video/3gpp': { ext: '3gp', kind: 'video', contentType: 'video/3gpp' },
  'video/3gpp2': { ext: '3gp', kind: 'video', contentType: 'video/3gpp' },
  'video/x-matroska': { ext: 'mp4', kind: 'video', contentType: 'video/mp4' },
  'video/mpeg': { ext: 'mp4', kind: 'video', contentType: 'video/mp4' },
  'video/mp2t': { ext: 'mp4', kind: 'video', contentType: 'video/mp4' },
  'video/ogg': { ext: 'webm', kind: 'video', contentType: 'video/webm' },
  'video/avi': { ext: 'mp4', kind: 'video', contentType: 'video/mp4' },
  'video/x-msvideo': { ext: 'mp4', kind: 'video', contentType: 'video/mp4' },
  'video/x-flv': { ext: 'mp4', kind: 'video', contentType: 'video/mp4' },
  'video/x-ms-wmv': { ext: 'mp4', kind: 'video', contentType: 'video/mp4' },
  'video/divx': { ext: 'mp4', kind: 'video', contentType: 'video/mp4' },
  'audio/webm': { ext: 'webm', kind: 'audio', contentType: 'audio/webm' },
  'audio/mp4': { ext: 'm4a', kind: 'audio', contentType: 'audio/mp4' },
  'audio/x-m4a': { ext: 'm4a', kind: 'audio', contentType: 'audio/mp4' },
  'audio/aac': { ext: 'aac', kind: 'audio', contentType: 'audio/aac' },
  'audio/x-aac': { ext: 'aac', kind: 'audio', contentType: 'audio/aac' },
  'audio/mpeg': { ext: 'mp3', kind: 'audio', contentType: 'audio/mpeg' },
  'audio/mp3': { ext: 'mp3', kind: 'audio', contentType: 'audio/mpeg' },
  'audio/x-mpeg-3': { ext: 'mp3', kind: 'audio', contentType: 'audio/mpeg' },
  'audio/ogg': { ext: 'ogg', kind: 'audio', contentType: 'audio/ogg' },
  'audio/opus': { ext: 'ogg', kind: 'audio', contentType: 'audio/ogg' },
  'audio/wav': { ext: 'wav', kind: 'audio', contentType: 'audio/wav' },
  'audio/wave': { ext: 'wav', kind: 'audio', contentType: 'audio/wav' },
  'audio/x-wav': { ext: 'wav', kind: 'audio', contentType: 'audio/wav' },
  'audio/flac': { ext: 'm4a', kind: 'audio', contentType: 'audio/flac' },
  'audio/x-flac': { ext: 'm4a', kind: 'audio', contentType: 'audio/flac' },
  'audio/3gpp': { ext: '3gp', kind: 'audio', contentType: 'audio/3gpp' },
  'audio/3gpp2': { ext: '3gp', kind: 'audio', contentType: 'audio/3gpp2' },
  'audio/amr': { ext: 'amr', kind: 'audio', contentType: 'audio/amr' },
};

function resolveRequestedMime(req: Pick<IncomingMessage, 'headers'>): string {
  const headerMime = (req.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase();
  if (headerMime in MIME_MAP) return headerMime;
  const fallbackMime = String(req.headers['x-media-mime'] ?? '')
    .split(';')[0]
    .trim()
    .toLowerCase();
  if (fallbackMime in MIME_MAP) return fallbackMime;
  return fallbackMime || headerMime;
}

function resolveMediaMimeInfo(
  req: Pick<IncomingMessage, 'headers'>,
): { ext: string; kind: 'image' | 'video' | 'audio'; contentType: string } | null {
  const baseMime = resolveRequestedMime(req);
  if (baseMime in MIME_MAP) {
    return MIME_MAP[baseMime];
  }
  if (baseMime.startsWith('video/')) {
    return { ext: 'mp4', kind: 'video', contentType: 'video/mp4' };
  }
  const hintedKind = String(req.headers['x-media-kind'] ?? '').trim().toLowerCase();
  if (hintedKind === 'video' && (!baseMime || baseMime === 'application/octet-stream')) {
    return { ext: 'mp4', kind: 'video', contentType: 'video/mp4' };
  }
  return null;
}

const EXT_TO_CONTENT_TYPE: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
  '.mp3': 'audio/mpeg',
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav',
  '.amr': 'audio/amr',
  '.3gp': 'audio/3gpp',
};

async function verifyFirebaseIdToken(idToken: string) {
  return verifyFirebaseIdTokenShared(idToken, firebaseConfig);
}

async function checkAdminDocWithToken(uid: string, idToken: string): Promise<boolean> {
  return checkAdminDocWithTokenShared(uid, idToken, firebaseConfig);
}

interface FirestorePushDoc {
  fields?: {
    userId?: { stringValue?: string };
    endpoint?: { stringValue?: string };
    p256dh?: { stringValue?: string };
    auth?: { stringValue?: string };
  };
}

function parseFirestorePushDoc(docData: FirestorePushDoc): {
  userId: string;
  subscription: WebPushSubscription;
} | null {
  const f = docData.fields;
  const userId = f?.userId?.stringValue ?? '';
  const endpoint = f?.endpoint?.stringValue ?? '';
  const p256dh = f?.p256dh?.stringValue ?? '';
  const auth = f?.auth?.stringValue ?? '';
  if (!userId || !endpoint || !p256dh || !auth) return null;
  const sub: WebPushSubscription = {
    endpoint,
    keys: { p256dh, auth },
  };
  return isValidWebPushSubscription(sub) ? { userId, subscription: sub } : null;
}

async function fetchFirestorePushSubscription(
  uid: string,
  adminIdToken: string,
): Promise<WebPushSubscription | null> {
  try {
    const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(firebaseConfig.projectId)}/databases/${encodeURIComponent(firebaseConfig.firestoreDatabaseId)}/documents/pushSubscriptions/${encodeURIComponent(uid)}`;
    const resp = await fetch(url, {
      headers: { Authorization: `Bearer ${adminIdToken}` },
    });
    if (!resp.ok) return null;
    const data = (await resp.json()) as FirestorePushDoc;
    return parseFirestorePushDoc(data)?.subscription ?? null;
  } catch {
    return null;
  }
}

async function listFirestorePushSubscriptions(
  adminIdToken: string,
): Promise<Array<{ userId: string; subscription: WebPushSubscription }>> {
  try {
    const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(firebaseConfig.projectId)}/databases/${encodeURIComponent(firebaseConfig.firestoreDatabaseId)}/documents/pushSubscriptions?pageSize=200`;
    const resp = await fetch(url, {
      headers: { Authorization: `Bearer ${adminIdToken}` },
    });
    if (!resp.ok) return [];
    const data = (await resp.json()) as { documents?: FirestorePushDoc[] };
    const out: Array<{ userId: string; subscription: WebPushSubscription }> = [];
    for (const d of data.documents ?? []) {
      const parsed = parseFirestorePushDoc(d);
      if (parsed) out.push(parsed);
    }
    return out;
  } catch {
    return [];
  }
}

const CANONICAL_FEMALE_VOICE = 'Kore';
const UNIFIED_VOICE_STYLE =
  'Single consistent young woman speaker, steady natural pitch, calm warm tone, even conversational pace, identical vocal identity across every reply';

function getGeminiClient(apiVersion: 'v1beta' | 'v1' = 'v1beta'): GoogleGenAI | null {
  const apiKey = collectGeminiApiKeys(process.env)[0];
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    apiVersion,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

async function transcribeAdminAudio(params: {
  base64Audio: string;
  mimeType: string;
}): Promise<string> {
  const candidates: Array<{ apiVersion: 'v1beta' | 'v1'; model: string }> = [
    { apiVersion: 'v1beta', model: 'gemini-3.5-transcribe' },
    { apiVersion: 'v1beta', model: 'gemini-4-hydrogen' },
    { apiVersion: 'v1', model: 'gemini-4-hydrogen' },
  ];

  let lastNotFoundErr: unknown;
  for (const candidate of candidates) {
    const ai = getGeminiClient(candidate.apiVersion);
    if (!ai) {
      throw new Error('GEMINI_API_KEY_MISSING');
    }
    try {
      const transcribeResp = await ai.models.generateContent({
        model: candidate.model,
        contents: {
          parts: [
            {
              inlineData: {
                mimeType: params.mimeType,
                data: params.base64Audio,
              },
            },
            {
              text: 'Transcribe the exact spoken words in this audio accurately. Preserve Bengali in Bengali script and English in English, keeping natural punctuation and tone. Return ONLY the spoken transcript text without timestamps, speaker labels, or explanations.',
            },
          ],
        },
      });
      return (transcribeResp.text ?? '').trim();
    } catch (err) {
      if (isModelNotFoundOrUnsupportedError(err)) {
        console.warn(
          `Audio transcription model ${candidate.model} (${candidate.apiVersion}) unavailable, trying fallback:`,
          err instanceof Error ? err.message : err,
        );
        lastNotFoundErr = err;
        continue;
      }
      throw err;
    }
  }

  throw lastNotFoundErr instanceof Error
    ? lastNotFoundErr
    : new Error('No supported audio transcription model available');
}

function normalizeWavAudioBuffer(wavBuffer: Buffer): Buffer {
  if (
    wavBuffer.length < 44 ||
    wavBuffer.toString('ascii', 0, 4) !== 'RIFF' ||
    wavBuffer.toString('ascii', 8, 12) !== 'WAVE'
  ) {
    return wavBuffer;
  }

  let offset = 12;
  let audioFormat = 0;
  let bitsPerSample = 0;
  let dataOffset = -1;
  let dataSize = 0;

  while (offset + 8 <= wavBuffer.length) {
    const chunkId = wavBuffer.toString('ascii', offset, offset + 4);
    const chunkSize = wavBuffer.readUInt32LE(offset + 4);
    const payloadOffset = offset + 8;

    if (chunkId === 'fmt ' && payloadOffset + 16 <= wavBuffer.length) {
      audioFormat = wavBuffer.readUInt16LE(payloadOffset);
      bitsPerSample = wavBuffer.readUInt16LE(payloadOffset + 14);
    } else if (chunkId === 'data') {
      dataOffset = payloadOffset;
      dataSize = Math.min(chunkSize, wavBuffer.length - payloadOffset);
      break;
    }

    offset = payloadOffset + chunkSize + (chunkSize % 2);
  }

  if (audioFormat !== 1 || bitsPerSample !== 16 || dataOffset < 0 || dataSize < 64) {
    return wavBuffer;
  }

  const sampleCount = Math.floor(dataSize / 2);
  if (sampleCount < 32) return wavBuffer;

  const out = Buffer.from(wavBuffer);
  let sum = 0;
  for (let i = 0; i < sampleCount; i++) {
    sum += out.readInt16LE(dataOffset + i * 2);
  }
  const dcOffset = sum / sampleCount;

  let sumSq = 0;
  for (let i = 0; i < sampleCount; i++) {
    const centered = out.readInt16LE(dataOffset + i * 2) - dcOffset;
    sumSq += centered * centered;
  }
  const rms = Math.sqrt(sumSq / sampleCount);
  if (!Number.isFinite(rms) || rms < 40) {
    return wavBuffer;
  }

  // Target steady conversational level (~ -17.5 dBFS RMS) across all clips
  const targetRms = 4400;
  const gain = Math.min(3.2, Math.max(0.5, targetRms / rms));
  const softThreshold = 25000;
  const maxSample = 32000;
  const fadeSamples = Math.min(360, Math.floor(sampleCount / 8));

  for (let i = 0; i < sampleCount; i++) {
    let sample = (out.readInt16LE(dataOffset + i * 2) - dcOffset) * gain;

    if (fadeSamples > 0) {
      if (i < fadeSamples) {
        sample *= i / fadeSamples;
      } else if (i > sampleCount - fadeSamples) {
        sample *= (sampleCount - i) / fadeSamples;
      }
    }

    const absVal = Math.abs(sample);
    if (absVal > softThreshold) {
      const excess = (absVal - softThreshold) / (maxSample - softThreshold);
      const compressed = softThreshold + (maxSample - softThreshold) * Math.tanh(excess);
      sample = Math.sign(sample) * compressed;
    }

    const clamped = Math.max(-32767, Math.min(32767, Math.round(sample)));
    out.writeInt16LE(clamped, dataOffset + i * 2);
  }

  return out;
}

async function synthesizeGoogleFemaleVoiceWav(params: {
  text: string;
}): Promise<Buffer> {
  const candidates: Array<{ apiVersion: 'v1beta' | 'v1'; model: string }> = [
    { apiVersion: 'v1beta', model: 'gemini-3.8-flash-lite-tts' },
    { apiVersion: 'v1', model: 'gemini-3.8-flash-lite-tts' },
    { apiVersion: 'v1beta', model: 'gemini-3.8-flash-tts' },
  ];

  let lastNotFoundErr: unknown;
  for (const candidate of candidates) {
    const ai = getGeminiClient(candidate.apiVersion);
    if (!ai) {
      throw new Error('GEMINI_API_KEY_MISSING');
    }
    try {
      const ttsResponse = await ai.models.generateContent({
        model: candidate.model,
        contents: [
          {
            role: 'user',
            parts: [
              {
                text: params.text,
                speechMetadata: {
                  style: UNIFIED_VOICE_STYLE,
                },
              },
            ],
          },
        ],
        config: {
          responseModalities: ['AUDIO'],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName: CANONICAL_FEMALE_VOICE },
            },
          },
        },
      });

      const base64Wav =
        ttsResponse.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
      if (!base64Wav) {
        throw new Error('Google female voice synthesis returned empty audio');
      }
      return normalizeWavAudioBuffer(Buffer.from(base64Wav, 'base64'));
    } catch (err) {
      if (isModelNotFoundOrUnsupportedError(err)) {
        console.warn(
          `Female TTS model ${candidate.model} (${candidate.apiVersion}) unavailable, trying fallback:`,
          err instanceof Error ? err.message : err,
        );
        lastNotFoundErr = err;
        continue;
      }
      throw err;
    }
  }

  throw lastNotFoundErr instanceof Error
    ? lastNotFoundErr
    : new Error('No supported Google female TTS model available');
}

function sendGeminiError(
  res: Response,
  err: unknown,
  serviceName: string,
  defaultMsg: string,
): void {
  const { status, error } = resolveGeminiErrorPayload(err, serviceName, defaultMsg);
  res.status(status).json({ error });
}

function sendGeminiVoiceError(res: Response, err: unknown, defaultMsg: string): void {
  sendGeminiError(res, err, 'Google Voice', defaultMsg);
}

async function saveThreadMediaBuffer(params: {
  threadId: string;
  ext: string;
  buffer: Buffer;
}): Promise<string> {
  const threadDir = path.resolve(UPLOAD_ROOT, params.threadId);
  if (!threadDir.startsWith(UPLOAD_ROOT + path.sep)) {
    throw new Error('Invalid storage path');
  }
  fs.mkdirSync(threadDir, { recursive: true });

  const fileName = `${crypto.randomUUID()}.${params.ext}`;
  const destPath = path.resolve(threadDir, fileName);
  if (!destPath.startsWith(threadDir + path.sep)) {
    throw new Error('Invalid file destination');
  }

  await fs.promises.writeFile(destPath, params.buffer);
  return `/api/media/${params.threadId}/${fileName}`;
}

async function startServer(): Promise<void> {
  const app = express();
  app.disable('x-powered-by');

  app.get('/api/health', (_req: Request, res: Response) => {
    const keys = collectGeminiApiKeys(process.env);
    res.json({ ok: true, aiConfigured: keys.length > 0, keyCount: keys.length });
  });

  const CHUNK_ROOT = path.resolve(UPLOAD_ROOT, '_chunks');
  fs.mkdirSync(CHUNK_ROOT, { recursive: true });

  const cleanupStaleChunkDirs = async () => {
    try {
      const entries = await fs.promises.readdir(CHUNK_ROOT, { withFileTypes: true });
      const cutoff = Date.now() - 30 * 60 * 1000;
      for (const entry of entries) {
        if (!entry.isDirectory()) continue;
        const dirPath = path.resolve(CHUNK_ROOT, entry.name);
        if (!dirPath.startsWith(CHUNK_ROOT + path.sep)) continue;
        const stat = await fs.promises.stat(dirPath);
        if (stat.mtimeMs < cutoff) {
          await fs.promises.rm(dirPath, { recursive: true, force: true });
        }
      }
    } catch {
      // Non-blocking cleanup
    }
  };
  void cleanupStaleChunkDirs();

  app.post(
    '/api/media/upload',
    express.raw({
      limit: '30mb',
      type: (req) => Boolean(resolveMediaMimeInfo(req)),
    }),
    async (req: Request, res: Response) => {
      try {
        const authHeader = req.headers.authorization ?? '';
        const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
        const caller = await verifyFirebaseIdToken(token);
        if (!isAllowedClientCaller(caller)) {
          res.status(401).json({ error: 'Authentication required' });
          return;
        }

        const threadId = String(req.headers['x-thread-id'] ?? '').trim();
        if (!SAFE_ID_REGEX.test(threadId)) {
          res.status(400).json({ error: 'Invalid thread identifier' });
          return;
        }

        const isOwner = isThreadOwnedByCaller(threadId, caller.uid);
        const isBootstrappedAdmin =
          isBootstrappedAdminEmail(caller.email) && caller.emailVerified;
        const isAllowedAdmin =
          isBootstrappedAdmin || (await checkAdminDocWithToken(caller.uid, token));

        if (!isOwner && !isAllowedAdmin) {
          res.status(401).json({ error: 'Not authorized to upload to this thread' });
          return;
        }

        const mimeInfo = resolveMediaMimeInfo(req);
        if (!mimeInfo) {
          res.status(415).json({ error: 'Unsupported media format' });
          return;
        }

        if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
          res.status(400).json({ error: 'Empty media payload' });
          return;
        }

        const maxBytes =
          mimeInfo.kind === 'video'
            ? 29 * 1024 * 1024
            : mimeInfo.kind === 'audio'
              ? 15 * 1024 * 1024
              : 10 * 1024 * 1024;
        if (req.body.length > maxBytes) {
          res.status(413).json({ error: 'File exceeds maximum allowed size' });
          return;
        }

        const threadDir = path.resolve(UPLOAD_ROOT, threadId);
        if (!threadDir.startsWith(UPLOAD_ROOT + path.sep)) {
          res.status(400).json({ error: 'Invalid storage path' });
          return;
        }
        fs.mkdirSync(threadDir, { recursive: true });

        const fileName = `${crypto.randomUUID()}.${mimeInfo.ext}`;
        const destPath = path.resolve(threadDir, fileName);
        if (!destPath.startsWith(threadDir + path.sep)) {
          res.status(400).json({ error: 'Invalid file destination' });
          return;
        }

        await fs.promises.writeFile(destPath, req.body);

        res.status(201).json({
          url: `/api/media/${threadId}/${fileName}`,
          mediaType: mimeInfo.kind,
          mimeType: mimeInfo.contentType,
          sizeBytes: req.body.length,
        });
      } catch (err) {
        console.error('Media upload failed:', err);
        res.status(500).json({ error: 'Upload failed' });
      }
    },
  );

  // Chunked media upload (supports large videos up to 80 MB without hitting 32 MB HTTP proxy request caps)
  app.post(
    '/api/media/upload-chunk',
    express.raw({
      limit: '6mb',
      type: () => true,
    }),
    async (req: Request, res: Response) => {
      try {
        const authHeader = req.headers.authorization ?? '';
        const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
        const caller = await verifyFirebaseIdToken(token);
        if (!isAllowedClientCaller(caller)) {
          res.status(401).json({ error: 'Authentication required' });
          return;
        }

        const threadId = String(req.headers['x-thread-id'] ?? '').trim();
        const uploadId = String(req.headers['x-upload-id'] ?? '').trim();
        const chunkIndex = Number.parseInt(String(req.headers['x-chunk-index'] ?? ''), 10);
        const totalChunks = Number.parseInt(String(req.headers['x-total-chunks'] ?? ''), 10);

        if (!SAFE_ID_REGEX.test(threadId) || !SAFE_ID_REGEX.test(uploadId)) {
          res.status(400).json({ error: 'Invalid upload or thread identifier' });
          return;
        }
        if (
          !Number.isInteger(totalChunks) ||
          totalChunks < 1 ||
          totalChunks > 60 ||
          !Number.isInteger(chunkIndex) ||
          chunkIndex < 0 ||
          chunkIndex >= totalChunks
        ) {
          res.status(400).json({ error: 'Invalid chunk indices' });
          return;
        }

        const isOwner = isThreadOwnedByCaller(threadId, caller.uid);
        const isBootstrappedAdmin =
          isBootstrappedAdminEmail(caller.email) && caller.emailVerified;
        const isAllowedAdmin =
          isBootstrappedAdmin || (await checkAdminDocWithToken(caller.uid, token));
        if (!isOwner && !isAllowedAdmin) {
          res.status(401).json({ error: 'Not authorized to upload to this thread' });
          return;
        }

        const mimeInfo = resolveMediaMimeInfo(req);
        if (!mimeInfo) {
          res.status(415).json({ error: 'Unsupported media format' });
          return;
        }

        if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
          res.status(400).json({ error: 'Empty chunk payload' });
          return;
        }
        if (req.body.length > 5 * 1024 * 1024) {
          res.status(413).json({ error: 'Chunk exceeds 5 MB limit' });
          return;
        }

        const chunkDir = path.resolve(CHUNK_ROOT, `${caller.uid}_${uploadId}`);
        if (!chunkDir.startsWith(CHUNK_ROOT + path.sep)) {
          res.status(400).json({ error: 'Invalid upload path' });
          return;
        }
        await fs.promises.mkdir(chunkDir, { recursive: true });

        const chunkPath = path.resolve(chunkDir, `${chunkIndex}.part`);
        if (!chunkPath.startsWith(chunkDir + path.sep)) {
          res.status(400).json({ error: 'Invalid chunk path' });
          return;
        }
        await fs.promises.writeFile(chunkPath, req.body);

        if (chunkIndex < totalChunks - 1) {
          res.status(200).json({ ok: true, complete: false, chunkIndex });
          return;
        }

        // Verify all chunks exist and assemble sequentially
        let totalSize = 0;
        const chunkPaths: string[] = [];
        for (let i = 0; i < totalChunks; i += 1) {
          const p = path.resolve(chunkDir, `${i}.part`);
          const st = await fs.promises.stat(p).catch(() => null);
          if (!st || !st.isFile()) {
            res.status(400).json({ error: `Missing upload chunk ${i}` });
            return;
          }
          totalSize += st.size;
          chunkPaths.push(p);
        }

        const maxTotalBytes = 200 * 1024 * 1024;
        if (totalSize > maxTotalBytes) {
          await fs.promises.rm(chunkDir, { recursive: true, force: true });
          res.status(413).json({ error: 'File exceeds 200 MB maximum allowed size' });
          return;
        }

        const threadDir = path.resolve(UPLOAD_ROOT, threadId);
        if (!threadDir.startsWith(UPLOAD_ROOT + path.sep)) {
          res.status(400).json({ error: 'Invalid storage path' });
          return;
        }
        await fs.promises.mkdir(threadDir, { recursive: true });

        const fileName = `${crypto.randomUUID()}.${mimeInfo.ext}`;
        const destPath = path.resolve(threadDir, fileName);
        if (!destPath.startsWith(threadDir + path.sep)) {
          res.status(400).json({ error: 'Invalid file destination' });
          return;
        }

        const handle = await fs.promises.open(destPath, 'w');
        try {
          for (const cp of chunkPaths) {
            const buf = await fs.promises.readFile(cp);
            await handle.write(buf);
          }
        } finally {
          await handle.close();
          await fs.promises.rm(chunkDir, { recursive: true, force: true }).catch(() => {});
        }

        res.status(201).json({
          ok: true,
          complete: true,
          url: `/api/media/${threadId}/${fileName}`,
          mediaType: mimeInfo.kind,
          mimeType: mimeInfo.contentType,
          sizeBytes: totalSize,
        });
      } catch (err) {
        console.error('Chunked media upload failed:', err);
        res.status(500).json({ error: 'Video upload failed' });
      }
    },
  );

  // Convert Admin speech/audio into natural Google Female Voice (gemini-3.5-transcribe + gemini-3.8-flash-lite-tts)
  app.post(
    '/api/voice/female-convert',
    express.raw({
      limit: '16mb',
      type: (req) => {
        const raw = resolveRequestedMime(req);
        return raw in MIME_MAP && MIME_MAP[raw].kind === 'audio';
      },
    }),
    async (req: Request, res: Response) => {
      try {
        const authHeader = req.headers.authorization ?? '';
        const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
        const caller = await verifyFirebaseIdToken(token);
        if (!caller || !caller.emailVerified) {
          res.status(401).json({ error: 'Authentication required' });
          return;
        }

        const isBootstrappedAdmin =
          isBootstrappedAdminEmail(caller.email) && caller.emailVerified;
        const isAllowedAdmin =
          isBootstrappedAdmin || (await checkAdminDocWithToken(caller.uid, token));
        if (!isAllowedAdmin) {
          res.status(401).json({ error: 'Admin access required for female voice studio' });
          return;
        }

        const threadId = String(req.headers['x-thread-id'] ?? '').trim();
        if (!SAFE_ID_REGEX.test(threadId)) {
          res.status(400).json({ error: 'Invalid thread identifier' });
          return;
        }

        const voiceName = CANONICAL_FEMALE_VOICE;

        const baseMime = resolveRequestedMime(req);
        const mimeInfo = MIME_MAP[baseMime];
        if (!mimeInfo || mimeInfo.kind !== 'audio') {
          res.status(415).json({ error: 'Unsupported audio format' });
          return;
        }

        if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
          res.status(400).json({ error: 'Empty audio payload' });
          return;
        }
        if (req.body.length > 15 * 1024 * 1024) {
          res.status(413).json({ error: 'Audio file exceeds 15 MB limit' });
          return;
        }

        if (!process.env.GEMINI_API_KEY?.trim()) {
          res.status(500).json({
            error: 'Google voice service API key is not configured on the server.',
          });
          return;
        }

        // Step 1: Transcribe the Admin's spoken words accurately
        const transcript = await transcribeAdminAudio({
          base64Audio: req.body.toString('base64'),
          mimeType: mimeInfo.contentType,
        });

        if (!transcript) {
          res.status(422).json({
            error:
              'কোনো স্পষ্ট কথা শনাক্ত হয়নি। অনুগ্রহ করে মাইক্রোফোনের কাছে পরিষ্কারভাবে কথা বলে আবার চেষ্টা করুন।',
          });
          return;
        }

        // Step 2: Re-voice the transcript using the locked canonical single female voice
        const wavBuffer = await synthesizeGoogleFemaleVoiceWav({
          text: transcript,
        });

        const mediaUrl = await saveThreadMediaBuffer({
          threadId,
          ext: 'wav',
          buffer: wavBuffer,
        });

        res.status(201).json({
          url: mediaUrl,
          mediaType: 'audio',
          mimeType: 'audio/wav',
          transcript,
          voiceName,
        });
      } catch (err) {
        console.error('Google female voice conversion failed:', err);
        sendGeminiVoiceError(
          res,
          err,
          'Google female voice conversion failed. Please try speaking again.',
        );
      }
    },
  );

  // Server-side Gemini AI persona responder ("Tumpa Khatun") for real-time client chat
  app.post(
    '/api/ai/chat-reply',
    express.json({ limit: '64kb' }),
    async (req: Request, res: Response) => {
      try {
        const authHeader = req.headers.authorization ?? '';
        const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
        const caller = await verifyFirebaseIdToken(token);
        if (!isAllowedClientCaller(caller)) {
          res.status(401).json({ error: 'Authentication required' });
          return;
        }

        const body = req.body as {
          threadId?: unknown;
          clientName?: unknown;
          profileName?: unknown;
          profileTagline?: unknown;
          profileDescription?: unknown;
          profileCustomPrompt?: unknown;
          customPersonaNotes?: unknown;
          replyStage?: unknown;
          knownDays?: unknown;
          diagnostic?: unknown;
          messages?: ChatTurnInput[];
        };

        const threadId = typeof body?.threadId === 'string' ? body.threadId.trim() : '';
        if (!SAFE_ID_REGEX.test(threadId)) {
          res.status(400).json({ error: 'Invalid thread identifier' });
          return;
        }

        if (!isThreadOwnedByCaller(threadId, caller.uid)) {
          const isBootstrappedAdmin =
            isBootstrappedAdminEmail(caller.email) && caller.emailVerified;
          const isAllowedAdmin =
            isBootstrappedAdmin || (await checkAdminDocWithToken(caller.uid, token));
          if (!isAllowedAdmin) {
            res.status(401).json({ error: 'Not authorized for this conversation' });
            return;
          }
        }

        const rawMessages = Array.isArray(body?.messages) ? body.messages : [];
        if (rawMessages.length === 0) {
          res.status(400).json({ error: 'Conversation messages are required' });
          return;
        }

        const profileName = typeof body?.profileName === 'string' ? body.profileName : '';
        const normalizedTurns = normalizeChatTurns(rawMessages, profileName);
        if (
          normalizedTurns.length === 0 ||
          normalizedTurns[normalizedTurns.length - 1].role !== 'user'
        ) {
          res.status(400).json({ error: 'Latest message must come from client' });
          return;
        }

        const apiKeys = collectGeminiApiKeys(process.env);
        if (apiKeys.length === 0) {
          res.status(500).json({ error: 'AI service key is not configured on the server.' });
          return;
        }

        const knownDays =
          typeof body?.knownDays === 'number' && Number.isFinite(body.knownDays)
            ? Math.max(0, Math.min(3650, Math.floor(body.knownDays)))
            : 0;

        const isDiagnostic = body?.diagnostic === true;

        const replyText = await generateTumpaChatReply({
          apiKeys,
          threadId,
          clientName: typeof body?.clientName === 'string' ? body.clientName : '',
          profileName,
          profileTagline: typeof body?.profileTagline === 'string' ? body.profileTagline : '',
          profileDescription:
            typeof body?.profileDescription === 'string' ? body.profileDescription : '',
          profileCustomPrompt:
            typeof body?.profileCustomPrompt === 'string' ? body.profileCustomPrompt : '',
          customPersonaNotes:
            typeof body?.customPersonaNotes === 'string' ? body.customPersonaNotes : '',
          replyStage: parseTumpaReplyStage(body?.replyStage),
          knownDays,
          turns: normalizedTurns,
          allowFallbackOnTransientFailure: !isDiagnostic,
        });

        res.json({ replyText });
      } catch (err) {
        console.error('AI chat reply failed:', err);
        sendGeminiError(res, err, 'Gemini Chat', 'Could not generate reply right now.');
      }
    },
  );

  // Generate natural Google Female Voice directly from Admin typed text
  app.post(
    '/api/voice/female-tts',
    express.json({ limit: '16kb' }),
    async (req: Request, res: Response) => {
      try {
        const authHeader = req.headers.authorization ?? '';
        const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
        const caller = await verifyFirebaseIdToken(token);
        if (!caller || !caller.emailVerified) {
          res.status(401).json({ error: 'Authentication required' });
          return;
        }

        const isBootstrappedAdmin =
          isBootstrappedAdminEmail(caller.email) && caller.emailVerified;
        const isAllowedAdmin =
          isBootstrappedAdmin || (await checkAdminDocWithToken(caller.uid, token));
        if (!isAllowedAdmin) {
          res.status(401).json({ error: 'Admin access required' });
          return;
        }

        const body = req.body as { threadId?: unknown; text?: unknown };
        const threadId = typeof body?.threadId === 'string' ? body.threadId.trim() : '';
        const text = typeof body?.text === 'string' ? body.text.trim() : '';
        const voiceName = CANONICAL_FEMALE_VOICE;

        if (!SAFE_ID_REGEX.test(threadId)) {
          res.status(400).json({ error: 'Invalid thread identifier' });
          return;
        }
        if (!text || text.length > 1000) {
          res.status(400).json({ error: 'Text must be between 1 and 1000 characters' });
          return;
        }

        if (!process.env.GEMINI_API_KEY?.trim()) {
          res.status(500).json({
            error: 'Google voice service API key is not configured on the server.',
          });
          return;
        }

        const wavBuffer = await synthesizeGoogleFemaleVoiceWav({
          text,
        });

        const mediaUrl = await saveThreadMediaBuffer({
          threadId,
          ext: 'wav',
          buffer: wavBuffer,
        });

        res.status(201).json({
          url: mediaUrl,
          mediaType: 'audio',
          mimeType: 'audio/wav',
          voiceName,
        });
      } catch (err) {
        console.error('Google female TTS failed:', err);
        sendGeminiVoiceError(res, err, 'Could not generate Google female voice message.');
      }
    },
  );

  // Web Push: expose public VAPID key
  app.get('/api/push/vapid-public-key', (_req: Request, res: Response) => {
    res.json({ publicKey: vapidKeys.publicKey });
  });

  // Web Push: register mobile/browser push subscription for the signed-in user
  app.post(
    '/api/push/subscribe',
    express.json({ limit: '16kb' }),
    async (req: Request, res: Response) => {
      try {
        const authHeader = req.headers.authorization ?? '';
        const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
        const caller = await verifyFirebaseIdToken(token);
        if (!isAllowedClientCaller(caller)) {
          res.status(401).json({ error: 'Authentication required' });
          return;
        }

        const sub = (req.body as { subscription?: unknown })?.subscription;
        if (!isValidWebPushSubscription(sub)) {
          res.status(400).json({ error: 'Invalid push subscription payload' });
          return;
        }

        const existing = pushSubscriptions[caller.uid] ?? [];
        const deduped = existing.filter((item) => item.endpoint !== sub.endpoint);
        // Keep up to 5 recent devices per user
        pushSubscriptions[caller.uid] = [sub, ...deduped].slice(0, 5);
        savePushSubscriptions();

        res.status(201).json({ ok: true, devices: pushSubscriptions[caller.uid].length });
      } catch (err) {
        console.error('Push subscribe failed:', err);
        res.status(500).json({ error: 'Could not save notification subscription.' });
      }
    },
  );

  // Web Push: remove subscription on unsubscribe/signout
  app.post(
    '/api/push/unsubscribe',
    express.json({ limit: '16kb' }),
    async (req: Request, res: Response) => {
      try {
        const authHeader = req.headers.authorization ?? '';
        const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
        const caller = await verifyFirebaseIdToken(token);
        if (!isAllowedClientCaller(caller)) {
          res.status(401).json({ error: 'Authentication required' });
          return;
        }

        const endpoint = String((req.body as { endpoint?: unknown })?.endpoint ?? '').trim();
        if (endpoint && pushSubscriptions[caller.uid]) {
          pushSubscriptions[caller.uid] = pushSubscriptions[caller.uid].filter(
            (item) => item.endpoint !== endpoint,
          );
          if (pushSubscriptions[caller.uid].length === 0) {
            delete pushSubscriptions[caller.uid];
          }
          savePushSubscriptions();
        }
        res.json({ ok: true });
      } catch (err) {
        console.error('Push unsubscribe failed:', err);
        res.status(500).json({ error: 'Could not remove notification subscription.' });
      }
    },
  );

  // Web Push: Admin triggers instant mobile push when replying or broadcasting
  app.post(
    '/api/push/notify',
    express.json({ limit: '16kb' }),
    async (req: Request, res: Response) => {
      try {
        const authHeader = req.headers.authorization ?? '';
        const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
        const caller = await verifyFirebaseIdToken(token);
        if (!caller || !caller.emailVerified) {
          res.status(401).json({ error: 'Authentication required' });
          return;
        }

        const isBootstrappedAdmin =
          isBootstrappedAdminEmail(caller.email) && caller.emailVerified;
        const isAllowedAdmin =
          isBootstrappedAdmin || (await checkAdminDocWithToken(caller.uid, token));
        if (!isAllowedAdmin) {
          res.status(401).json({ error: 'Admin access required to send notifications' });
          return;
        }

        const bodyObj = req.body as {
          targetUserId?: unknown;
          broadcast?: unknown;
          title?: unknown;
          body?: unknown;
          tag?: unknown;
        };

        const isBroadcast = Boolean(bodyObj?.broadcast);
        const targetUserId =
          typeof bodyObj?.targetUserId === 'string' ? bodyObj.targetUserId.trim() : '';
        if (!isBroadcast && !SAFE_ID_REGEX.test(targetUserId)) {
          res.status(400).json({ error: 'Valid targetUserId or broadcast flag is required' });
          return;
        }

        const title =
          (typeof bodyObj?.title === 'string' ? bodyObj.title.trim() : '').slice(0, 100) ||
          'BartaConnect';
        const bodyText =
          (typeof bodyObj?.body === 'string' ? bodyObj.body.trim() : '').slice(0, 260) ||
          'আপনার জন্য নতুন একটি মেসেজ এসেছে।';
        const tag =
          (typeof bodyObj?.tag === 'string' ? bodyObj.tag.trim() : '').slice(0, 80) ||
          'bartaconnect-message';

        const subsByUid: Record<string, WebPushSubscription[]> = {};
        if (isBroadcast) {
          for (const uid of Object.keys(pushSubscriptions)) {
            if (uid !== caller.uid && pushSubscriptions[uid]?.length) {
              subsByUid[uid] = [...pushSubscriptions[uid]];
            }
          }
          const remoteEntries = await listFirestorePushSubscriptions(token);
          for (const entry of remoteEntries) {
            if (entry.userId === caller.uid) continue;
            const list = subsByUid[entry.userId] ?? [];
            if (!list.some((s) => s.endpoint === entry.subscription.endpoint)) {
              list.push(entry.subscription);
            }
            subsByUid[entry.userId] = list;
          }
        } else {
          const list = [...(pushSubscriptions[targetUserId] ?? [])];
          const remoteSub = await fetchFirestorePushSubscription(targetUserId, token);
          if (remoteSub && !list.some((s) => s.endpoint === remoteSub.endpoint)) {
            list.push(remoteSub);
          }
          if (list.length > 0) {
            subsByUid[targetUserId] = list;
          }
        }

        const recipientUids = Object.keys(subsByUid);

        const payload = JSON.stringify({
          title,
          body: bodyText,
          tag,
          url: '/',
        });

        let sentCount = 0;
        let attemptedCount = 0;
        let dirty = false;

        for (const uid of recipientUids) {
          const subs = subsByUid[uid];
          if (!subs || subs.length === 0) continue;

          const activeLocalSubs: WebPushSubscription[] = [];
          await Promise.all(
            subs.map(async (sub) => {
              attemptedCount += 1;
              try {
                await webpush.sendNotification(sub, payload, {
                  TTL: 86_400,
                  urgency: 'high',
                });
                activeLocalSubs.push(sub);
                sentCount += 1;
              } catch (pushErr) {
                const statusCode = (pushErr as { statusCode?: number })?.statusCode;
                if (
                  statusCode === 401 ||
                  statusCode === 403 ||
                  statusCode === 404 ||
                  statusCode === 410
                ) {
                  dirty = true;
                } else {
                  activeLocalSubs.push(sub);
                  console.warn('Web push delivery warning:', statusCode ?? pushErr);
                }
              }
            }),
          );

          if (pushSubscriptions[uid]) {
            if (activeLocalSubs.length === 0) {
              delete pushSubscriptions[uid];
            } else {
              pushSubscriptions[uid] = activeLocalSubs;
            }
          }
        }

        if (dirty) savePushSubscriptions();

        res.json({ ok: true, sent: sentCount, attempted: attemptedCount });
      } catch (err) {
        console.error('Push notify failed:', err);
        res.status(500).json({ error: 'Push notification dispatch failed.' });
      }
    },
  );

  app.get('/api/media/:threadId/:fileName', async (req: Request, res: Response) => {
    const threadId = String(req.params.threadId ?? '');
    const fileName = String(req.params.fileName ?? '');

    if (!SAFE_ID_REGEX.test(threadId) || !SAFE_FILE_REGEX.test(fileName)) {
      res.status(400).json({ error: 'Invalid media path' });
      return;
    }

    const filePath = path.resolve(UPLOAD_ROOT, threadId, fileName);
    if (!filePath.startsWith(UPLOAD_ROOT + path.sep)) {
      res.status(403).json({ error: 'Forbidden' });
      return;
    }

    try {
      const stat = await fs.promises.stat(filePath);
      if (!stat.isFile()) {
        res.status(404).end();
        return;
      }

      const ext = path.extname(fileName).toLowerCase();
      const contentType = EXT_TO_CONTENT_TYPE[ext] ?? 'application/octet-stream';
      const total = stat.size;
      const rangeHeader = req.headers.range;

      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Accept-Ranges', 'bytes');
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      if (req.query.download === '1') {
        res.setHeader('Content-Disposition', `attachment; filename="BartaConnect-${fileName}"`);
      }

      if (rangeHeader) {
        const match = /^bytes=(\d+)-(\d*)$/.exec(rangeHeader);
        if (!match) {
          res.status(416).setHeader('Content-Range', `bytes */${total}`).end();
          return;
        }
        const start = Number.parseInt(match[1], 10);
        const end = match[2] ? Math.min(Number.parseInt(match[2], 10), total - 1) : total - 1;
        if (start >= total || start > end) {
          res.status(416).setHeader('Content-Range', `bytes */${total}`).end();
          return;
        }

        res.status(206);
        res.setHeader('Content-Range', `bytes ${start}-${end}/${total}`);
        res.setHeader('Content-Length', String(end - start + 1));
        res.setHeader('Content-Type', contentType);
        fs.createReadStream(filePath, { start, end }).pipe(res);
      } else {
        res.status(200);
        res.setHeader('Content-Length', String(total));
        res.setHeader('Content-Type', contentType);
        fs.createReadStream(filePath).pipe(res);
      }
    } catch {
      res.status(404).end();
    }
  });

  // Strict JSON 404 + Error barrier so /api/* never returns HTML
  app.use('/api', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'API route not found' });
  });

  app.use(
    '/api',
    (
      err: unknown,
      _req: Request,
      res: Response,
      _next: NextFunction,
    ) => {
      const status =
        typeof (err as { status?: unknown })?.status === 'number'
          ? (err as { status: number }).status
          : 500;
      const errType = (err as { type?: unknown })?.type;
      if (status === 413 || errType === 'entity.too.large') {
        res.status(413).json({ error: 'Uploaded file exceeds the allowed size limit.' });
        return;
      }
      if (status === 400 && errType === 'entity.parse.failed') {
        res.status(400).json({ error: 'Invalid JSON request payload.' });
        return;
      }
      console.error('API middleware error:', err);
      res.status(status >= 400 && status < 600 ? status : 500).json({
        error: 'Server API request failed. Please try again.',
      });
    },
  );

  app.get('/robots.txt', (req: Request, res: Response) => {
    const proto = (req.headers['x-forwarded-proto'] as string | undefined)?.split(',')[0]?.trim() || req.protocol || 'https';
    const host = req.get('host') || 'localhost:3000';
    const origin = `${proto}://${host}`;
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.send(
      `User-agent: *\nAllow: /\nAllow: /about-us\nAllow: /contact-us\nAllow: /privacy-policy\nAllow: /disclaimer\nDisallow: /api/\n\nSitemap: ${origin}/sitemap.xml\n`,
    );
  });

  app.get('/sitemap.xml', (req: Request, res: Response) => {
    const proto = (req.headers['x-forwarded-proto'] as string | undefined)?.split(',')[0]?.trim() || req.protocol || 'https';
    const host = req.get('host') || 'localhost:3000';
    const origin = `${proto}://${host}`;
    const lastmod = new Date().toISOString().split('T')[0];
    const urls = [
      { path: '/', changefreq: 'daily', priority: '1.0' },
      { path: '/about-us', changefreq: 'weekly', priority: '0.8' },
      { path: '/contact-us', changefreq: 'weekly', priority: '0.8' },
      { path: '/privacy-policy', changefreq: 'monthly', priority: '0.7' },
      { path: '/disclaimer', changefreq: 'monthly', priority: '0.7' },
    ];
    const urlNodes = urls
      .map(
        (entry) =>
          `  <url>\n    <loc>${origin}${entry.path}</loc>\n    <lastmod>${lastmod}</lastmod>\n    <changefreq>${entry.changefreq}</changefreq>\n    <priority>${entry.priority}</priority>\n  </url>`,
      )
      .join('\n');
    res.setHeader('Content-Type', 'application/xml; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.send(
      `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urlNodes}\n</urlset>\n`,
    );
  });

  const httpServer = http.createServer(app);
  const port = Number.parseInt(process.env.PORT ?? '3000', 10);

  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*splat', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const hmrDisabled = process.env.DISABLE_HMR === 'true';
    const vite = await createViteServer({
      server: {
        port,
        middlewareMode: true,
        allowedHosts: true,
        hmr: hmrDisabled ? false : undefined,
        ws: hmrDisabled ? false : { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  httpServer.listen(port, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${port}`);
  });
}

void startServer();
