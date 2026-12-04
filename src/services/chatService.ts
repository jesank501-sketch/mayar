import { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  increment,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  BOOTSTRAPPED_ADMIN_EMAIL,
  db,
  handleFirestoreError,
  OperationType,
} from '../firebase';
import {
  AdminPresence,
  AiChatMode,
  BillingFeeSettings,
  BroadcastCategory,
  ChatMessage,
  ChatThread,
  DEFAULT_AI_PERSONA_NOTES,
  DEFAULT_BILLING_SETTINGS,
  DEFAULT_GIRL_PROFILES,
  DEFAULT_PAGE_SETTINGS,
  DEFAULT_SPONSORED_LINKS_CONFIG,
  FIELD_LIMITS,
  GirlProfile,
  MessageType,
  PresenceMode,
  PublicPageSettings,
  ReplyTarget,
  SenderRole,
  SponsoredLinksConfig,
  ThreadStatus,
  UserActivityDaily,
  UserLinkState,
} from '../types';
import { clampText } from '../utils/formatters';
import { isSafeHttpsLink } from '../utils/linkRotation';
import {
  deleteFsMediaAssetIfNeeded,
  isSafeAvatarUrl,
  isSafeMediaUrl,
} from '../utils/media';
import {
  extractPhoneFromSyntheticEmail,
  loadPendingPhoneDemoMeta,
  PhoneDemoMeta,
} from '../utils/phoneAuth';

export function getThreadIdForProfile(uid: string, profileId: string): string {
  const cleanProfile = (profileId || 'tumpa').trim();
  if (!cleanProfile || cleanProfile === 'tumpa') {
    return uid;
  }
  return `${uid}__${cleanProfile}`;
}

export function getProfileIdFromThread(thread: Pick<ChatThread, 'id' | 'profileId'>): string {
  if (thread.profileId && thread.profileId.trim()) {
    return thread.profileId.trim();
  }
  const idx = thread.id.indexOf('__');
  if (idx !== -1 && idx + 2 < thread.id.length) {
    return thread.id.slice(idx + 2);
  }
  return 'tumpa';
}

export function extractNameFromClientMessage(rawText: string): string {
  const clean = (rawText ?? '').trim();
  if (!clean || clean.length > 220) return '';

  const patterns: RegExp[] = [
    /(?:আমার\s+নাম|amr\s+nam|amar\s+na?am)\s*(?:হলো|হল|হচ্ছে|holo|hocche|is|:|-)?\s*([^\n,.!?।]{2,32})/i,
    /(?:আমি|ami)\s+([^\n,.!?।]{2,26})\s+(?:বলছি|bolchi|bolsi)/i,
    /(?:my\s+name\s+is|i\s*am|i'm|call\s+me|this\s+is)\s+([a-zA-Z\u0980-\u09FF][a-zA-Z\u0980-\u09FF\s.'-]{1,28})/i,
    /(?:mera\s+na?am|मेरा\s+नाम)\s+([^\n,.!?।]{2,28})/i,
  ];

  const blockedWords = new Set([
    'কি',
    'কী',
    'কে',
    'কেন',
    'কোথায়',
    'কিভাবে',
    'what',
    'who',
    'why',
    'how',
    'ki',
    'kya',
    'tum',
    'tumi',
    'apni',
    'tomar',
    'apnar',
    'good',
    'fine',
    'ok',
    'okay',
    'hello',
    'hi',
    'hlw',
    'busy',
    'sad',
    'happy',
    'alone',
    'single',
    'free',
    'here',
    'bhalo',
    'valo',
    'ভালো',
    'একা',
  ]);

  for (const regex of patterns) {
    const match = clean.match(regex);
    if (!match?.[1]) continue;
    let candidate = match[1]
      .replace(/\s+(?:bro|bhai|apu|sir|madam|dear|baby|jaan|sona|shona|and|ar|আর|তুমি|আপনি|তোমার)$/i, '')
      .trim();
    candidate = candidate.replace(/^[:\-–\s"']+|["'\s.!?।]+$/g, '').trim();
    if (candidate.length < 2 || candidate.length > 32) continue;
    const words = candidate.split(/\s+/).slice(0, 3);
    if (words.length === 0) continue;
    const normalizedFirst = words[0].toLowerCase();
    if (blockedWords.has(normalizedFirst)) continue;
    if (/[?？]/.test(candidate)) continue;
    return clampText(words.join(' '), FIELD_LIMITS.DISPLAY_NAME_MAX);
  }
  return '';
}

export async function saveClientHeardName(threadId: string, heardName: string): Promise<void> {
  const cleanName = clampText(heardName, FIELD_LIMITS.DISPLAY_NAME_MAX);
  if (!threadId || !cleanName) return;
  try {
    await updateDoc(doc(db, 'threads', threadId), {
      clientHeardName: cleanName,
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Non-blocking: never interrupt chat messaging
  }
}

export async function checkIsAdmin(user: User): Promise<boolean> {
  if (
    (user.email ?? '').trim().toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase() &&
    user.emailVerified
  ) {
    return true;
  }
  try {
    const adminSnap = await getDoc(doc(db, 'admins', user.uid));
    return adminSnap.exists();
  } catch {
    return false;
  }
}

export function computeEffectiveAdminOnline(presence: AdminPresence | null): boolean {
  if (!presence) return false;
  if (presence.mode === 'online') return true;
  if (presence.mode === 'offline') return false;
  if (!presence.isOnline || !presence.lastSeenAt) return false;
  return Date.now() - presence.lastSeenAt.toMillis() < 120_000;
}

export async function ensurePublicSettingsInitialized(admin: User): Promise<void> {
  const ref = doc(db, 'settings', 'public');
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        pageName: DEFAULT_PAGE_SETTINGS.pageName,
        tagline: DEFAULT_PAGE_SETTINGS.tagline,
        welcomePopupTitle: DEFAULT_PAGE_SETTINGS.welcomePopupTitle,
        welcomePopupSubtitle: DEFAULT_PAGE_SETTINGS.welcomePopupSubtitle,
        greetingMessage: DEFAULT_PAGE_SETTINGS.greetingMessage,
        offlineAutoReply: DEFAULT_PAGE_SETTINGS.offlineAutoReply,
        adminAvatarURL: DEFAULT_PAGE_SETTINGS.adminAvatarURL,
        aiEnabled: DEFAULT_PAGE_SETTINGS.aiEnabled,
        aiMode: DEFAULT_PAGE_SETTINGS.aiMode,
        aiPersonaNotes: DEFAULT_PAGE_SETTINGS.aiPersonaNotes,
        updatedAt: serverTimestamp(),
        updatedBy: admin.uid,
      });
    } else {
      const existing = snap.data() as Partial<PublicPageSettings>;
      if (!existing.offlineAutoReply || !existing.adminAvatarURL) {
        await updateDoc(ref, {
          pageName: clampText(existing.pageName, FIELD_LIMITS.PAGE_NAME_MAX, DEFAULT_PAGE_SETTINGS.pageName),
          tagline: clampText(existing.tagline, FIELD_LIMITS.TAGLINE_MAX, DEFAULT_PAGE_SETTINGS.tagline),
          welcomePopupTitle: clampText(
            existing.welcomePopupTitle,
            FIELD_LIMITS.POPUP_TITLE_MAX,
            DEFAULT_PAGE_SETTINGS.welcomePopupTitle,
          ),
          welcomePopupSubtitle: clampText(
            existing.welcomePopupSubtitle,
            FIELD_LIMITS.POPUP_SUBTITLE_MAX,
            DEFAULT_PAGE_SETTINGS.welcomePopupSubtitle,
          ),
          greetingMessage: clampText(
            existing.greetingMessage,
            FIELD_LIMITS.GREETING_MAX,
            DEFAULT_PAGE_SETTINGS.greetingMessage,
          ),
          offlineAutoReply: clampText(
            existing.offlineAutoReply,
            FIELD_LIMITS.OFFLINE_REPLY_MAX,
            DEFAULT_PAGE_SETTINGS.offlineAutoReply,
          ),
          adminAvatarURL:
            existing.adminAvatarURL && isSafeAvatarUrl(existing.adminAvatarURL)
              ? existing.adminAvatarURL
              : DEFAULT_PAGE_SETTINGS.adminAvatarURL,
          updatedAt: serverTimestamp(),
          updatedBy: admin.uid,
        });
      }
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'settings/public');
  }
}

export async function ensureBillingSettingsInitialized(admin: User): Promise<void> {
  const ref = doc(db, 'settings', 'billing');
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        premiumFeeBdt: DEFAULT_BILLING_SETTINGS.premiumFeeBdt,
        callLocked: DEFAULT_BILLING_SETTINGS.callLocked,
        comingSoonMessage: DEFAULT_BILLING_SETTINGS.comingSoonMessage,
        updatedAt: serverTimestamp(),
        updatedBy: admin.uid,
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'settings/billing');
  }
}

export async function saveBillingSettings(
  admin: User,
  billing: BillingFeeSettings,
): Promise<void> {
  const ref = doc(db, 'settings', 'billing');
  const payload = {
    premiumFeeBdt: Math.max(0, Math.min(100000, Math.round(Number(billing.premiumFeeBdt) || 0))),
    callLocked: Boolean(billing.callLocked),
    comingSoonMessage: clampText(
      billing.comingSoonMessage,
      300,
      DEFAULT_BILLING_SETTINGS.comingSoonMessage,
    ),
    updatedAt: serverTimestamp(),
    updatedBy: admin.uid,
  };
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      await updateDoc(ref, payload);
    } else {
      await setDoc(ref, payload);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'settings/billing');
  }
}

export async function ensureDefaultGirlProfilesInitialized(admin: User): Promise<void> {
  try {
    const snap = await getDocs(collection(db, 'girlProfiles'));
    const existingMap = new Map(
      snap.docs.map((d) => [d.id, d.data() as Partial<GirlProfile> & Record<string, unknown>]),
    );

    for (const profile of DEFAULT_GIRL_PROFILES) {
      const ref = doc(db, 'girlProfiles', profile.id);
      const existing = existingMap.get(profile.id);
      if (!existing) {
        await setDoc(ref, {
          id: profile.id,
          name: clampText(profile.name, 80, 'Profile'),
          tagline: clampText(profile.tagline, 160, 'Online Companion'),
          description: clampText(profile.description, 500, profile.tagline),
          avatarURL: isSafeAvatarUrl(profile.avatarURL)
            ? profile.avatarURL
            : DEFAULT_PAGE_SETTINGS.adminAvatarURL,
          isOnline: Boolean(profile.isOnline),
          aiAutoReplyEnabled: Boolean(profile.aiAutoReplyEnabled),
          isDefault: true,
          greetingMessage: clampText(
            profile.greetingMessage,
            FIELD_LIMITS.GREETING_MAX,
            DEFAULT_PAGE_SETTINGS.greetingMessage,
          ),
          offlineAutoReply: clampText(
            profile.offlineAutoReply,
            FIELD_LIMITS.OFFLINE_REPLY_MAX,
            DEFAULT_PAGE_SETTINGS.offlineAutoReply,
          ),
          aiCustomPrompt: clampText(
            profile.aiCustomPrompt,
            FIELD_LIMITS.GIRL_AI_PROMPT_MAX,
            '',
          ),
          sortOrder: profile.sortOrder,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
          updatedBy: admin.uid,
        });
        continue;
      }

      const existingKeys = Object.keys(existing);
      const allowedKeys = new Set([
        'id',
        'name',
        'tagline',
        'description',
        'avatarURL',
        'isOnline',
        'aiAutoReplyEnabled',
        'isDefault',
        'greetingMessage',
        'offlineAutoReply',
        'aiCustomPrompt',
        'sortOrder',
        'createdAt',
        'updatedAt',
        'updatedBy',
      ]);
      const hasUnknownKey = existingKeys.some((k) => !allowedKeys.has(k));
      const isMissingCoreFields =
        existing.id !== profile.id ||
        typeof existing.name !== 'string' ||
        !existing.name.trim() ||
        typeof existing.tagline !== 'string' ||
        !existing.tagline.trim() ||
        typeof existing.description !== 'string' ||
        !existing.description.trim() ||
        typeof existing.avatarURL !== 'string' ||
        !isSafeAvatarUrl(existing.avatarURL) ||
        typeof existing.isOnline !== 'boolean' ||
        typeof existing.aiAutoReplyEnabled !== 'boolean' ||
        typeof existing.isDefault !== 'boolean' ||
        typeof existing.greetingMessage !== 'string' ||
        !existing.greetingMessage.trim() ||
        typeof existing.offlineAutoReply !== 'string' ||
        !existing.offlineAutoReply.trim() ||
        typeof existing.sortOrder !== 'number' ||
        !Number.isInteger(existing.sortOrder) ||
        !existing.createdAt ||
        hasUnknownKey;

      if (isMissingCoreFields) {
        const cleanAvatar =
          typeof existing.avatarURL === 'string' && isSafeAvatarUrl(existing.avatarURL)
            ? existing.avatarURL
            : profile.avatarURL;
        await setDoc(ref, {
          id: profile.id,
          name: clampText(existing.name, 80, profile.name),
          tagline: clampText(existing.tagline, 160, profile.tagline),
          description: clampText(existing.description, 500, profile.description),
          avatarURL: cleanAvatar,
          isOnline: typeof existing.isOnline === 'boolean' ? existing.isOnline : true,
          aiAutoReplyEnabled:
            typeof existing.aiAutoReplyEnabled === 'boolean'
              ? existing.aiAutoReplyEnabled
              : true,
          isDefault: true,
          greetingMessage: clampText(
            existing.greetingMessage,
            FIELD_LIMITS.GREETING_MAX,
            profile.greetingMessage,
          ),
          offlineAutoReply: clampText(
            existing.offlineAutoReply,
            FIELD_LIMITS.OFFLINE_REPLY_MAX,
            profile.offlineAutoReply,
          ),
          aiCustomPrompt: clampText(
            typeof existing.aiCustomPrompt === 'string'
              ? existing.aiCustomPrompt
              : profile.aiCustomPrompt,
            FIELD_LIMITS.GIRL_AI_PROMPT_MAX,
            '',
          ),
          sortOrder:
            typeof existing.sortOrder === 'number' &&
            Number.isInteger(existing.sortOrder) &&
            existing.sortOrder >= 0 &&
            existing.sortOrder <= 1000
              ? existing.sortOrder
              : profile.sortOrder,
          createdAt: existing.createdAt || serverTimestamp(),
          updatedAt: serverTimestamp(),
          updatedBy: admin.uid,
        });
      } else if (existing.aiCustomPrompt === undefined) {
        await updateDoc(ref, {
          tagline: clampText(profile.tagline, 160, existing.tagline || 'Online Companion'),
          description: clampText(profile.description, 500, existing.description || profile.tagline),
          isOnline: true,
          aiAutoReplyEnabled: true,
          aiCustomPrompt: clampText(
            profile.aiCustomPrompt,
            FIELD_LIMITS.GIRL_AI_PROMPT_MAX,
            '',
          ),
          updatedAt: serverTimestamp(),
          updatedBy: admin.uid,
        });
      }
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'girlProfiles');
  }
}

export async function createCustomGirlProfile(
  admin: User,
  input: {
    name: string;
    tagline: string;
    description: string;
    avatarURL: string;
    isOnline: boolean;
    aiAutoReplyEnabled: boolean;
    greetingMessage: string;
    offlineAutoReply: string;
    aiCustomPrompt?: string;
    sortOrder?: number;
  },
): Promise<string> {
  const cleanName = clampText(input.name, 80);
  if (!cleanName) {
    throw new Error('প্রোফাইলের নাম দেওয়া আবশ্যক।');
  }
  const slugBase = cleanName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 24);
  const id = `${slugBase || 'girl'}_${Date.now().toString(36)}`;
  const safeAvatar =
    input.avatarURL && isSafeAvatarUrl(input.avatarURL)
      ? input.avatarURL
      : DEFAULT_PAGE_SETTINGS.adminAvatarURL;

  try {
    await setDoc(doc(db, 'girlProfiles', id), {
      id,
      name: cleanName,
      tagline: clampText(input.tagline, 160, 'নতুন প্রোফাইল'),
      description: clampText(input.description, 500, 'সহজ ও আন্তরিকভাবে কথা বলি।'),
      avatarURL: safeAvatar,
      isOnline: Boolean(input.isOnline),
      aiAutoReplyEnabled: Boolean(input.aiAutoReplyEnabled),
      isDefault: false,
      greetingMessage: clampText(
        input.greetingMessage,
        FIELD_LIMITS.GREETING_MAX,
        'কেমন আছো? অনেকক্ষণ ধরে একা বসে ছিলাম... একটু গল্প করবে?',
      ),
      offlineAutoReply: clampText(
        input.offlineAutoReply,
        FIELD_LIMITS.OFFLINE_REPLY_MAX,
        'এখন একটু অফলাইনে আছি, ফিরে এসে তোমার মেসেজের উত্তর দেবো।',
      ),
      aiCustomPrompt: clampText(
        input.aiCustomPrompt,
        FIELD_LIMITS.GIRL_AI_PROMPT_MAX,
        '',
      ),
      sortOrder: Math.max(0, Math.min(1000, Math.round(input.sortOrder ?? 10))),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      updatedBy: admin.uid,
    });
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `girlProfiles/${id}`);
    throw error;
  }
}

export async function updateGirlProfile(
  admin: User,
  profileId: string,
  patch: Partial<
    Pick<
      GirlProfile,
      | 'name'
      | 'tagline'
      | 'description'
      | 'avatarURL'
      | 'isOnline'
      | 'aiAutoReplyEnabled'
      | 'greetingMessage'
      | 'offlineAutoReply'
      | 'aiCustomPrompt'
      | 'sortOrder'
    >
  >,
): Promise<void> {
  const ref = doc(db, 'girlProfiles', profileId);
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      const seed = DEFAULT_GIRL_PROFILES.find((p) => p.id === profileId);
      if (!seed) return;
      const merged = { ...seed, ...patch };
      await setDoc(ref, {
        id: seed.id,
        name: clampText(merged.name, 80, seed.name),
        tagline: clampText(merged.tagline, 160, seed.tagline),
        description: clampText(merged.description, 500, seed.description),
        avatarURL: isSafeAvatarUrl(merged.avatarURL) ? merged.avatarURL : seed.avatarURL,
        isOnline: Boolean(merged.isOnline),
        aiAutoReplyEnabled: Boolean(merged.aiAutoReplyEnabled),
        isDefault: true,
        greetingMessage: clampText(
          merged.greetingMessage,
          FIELD_LIMITS.GREETING_MAX,
          seed.greetingMessage,
        ),
        offlineAutoReply: clampText(
          merged.offlineAutoReply,
          FIELD_LIMITS.OFFLINE_REPLY_MAX,
          seed.offlineAutoReply,
        ),
        aiCustomPrompt: clampText(
          merged.aiCustomPrompt,
          FIELD_LIMITS.GIRL_AI_PROMPT_MAX,
          seed.aiCustomPrompt ?? '',
        ),
        sortOrder: Math.max(0, Math.min(1000, Math.round(merged.sortOrder ?? seed.sortOrder))),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        updatedBy: admin.uid,
      });
      return;
    }

    const existingData = snap.data() as Partial<GirlProfile> & Record<string, unknown>;
    const seed = DEFAULT_GIRL_PROFILES.find((p) => p.id === profileId);
    const hasCoreFields =
      existingData.id === profileId &&
      typeof existingData.isDefault === 'boolean' &&
      Boolean(existingData.createdAt) &&
      typeof existingData.greetingMessage === 'string' &&
      existingData.greetingMessage.trim().length > 0 &&
      typeof existingData.offlineAutoReply === 'string' &&
      existingData.offlineAutoReply.trim().length > 0 &&
      typeof existingData.sortOrder === 'number' &&
      Number.isInteger(existingData.sortOrder);

    if (!hasCoreFields) {
      const safeAvatarCandidate =
        patch.avatarURL !== undefined
          ? patch.avatarURL
          : typeof existingData.avatarURL === 'string'
            ? existingData.avatarURL
            : '';
      const resolvedAvatar = isSafeAvatarUrl(safeAvatarCandidate)
        ? safeAvatarCandidate || seed?.avatarURL || DEFAULT_PAGE_SETTINGS.adminAvatarURL
        : seed?.avatarURL || DEFAULT_PAGE_SETTINGS.adminAvatarURL;

      await setDoc(ref, {
        id: profileId,
        name: clampText(
          patch.name ?? (typeof existingData.name === 'string' ? existingData.name : ''),
          80,
          seed?.name ?? 'Profile',
        ),
        tagline: clampText(
          patch.tagline ?? (typeof existingData.tagline === 'string' ? existingData.tagline : ''),
          160,
          seed?.tagline ?? 'Companion',
        ),
        description: clampText(
          patch.description ??
            (typeof existingData.description === 'string' ? existingData.description : ''),
          500,
          seed?.description ?? 'Private chat',
        ),
        avatarURL: resolvedAvatar,
        isOnline:
          typeof patch.isOnline === 'boolean'
            ? patch.isOnline
            : typeof existingData.isOnline === 'boolean'
              ? existingData.isOnline
              : true,
        aiAutoReplyEnabled:
          typeof patch.aiAutoReplyEnabled === 'boolean'
            ? patch.aiAutoReplyEnabled
            : typeof existingData.aiAutoReplyEnabled === 'boolean'
              ? existingData.aiAutoReplyEnabled
              : true,
        isDefault:
          typeof existingData.isDefault === 'boolean' ? existingData.isDefault : Boolean(seed),
        greetingMessage: clampText(
          patch.greetingMessage ??
            (typeof existingData.greetingMessage === 'string'
              ? existingData.greetingMessage
              : ''),
          FIELD_LIMITS.GREETING_MAX,
          seed?.greetingMessage ?? DEFAULT_PAGE_SETTINGS.greetingMessage,
        ),
        offlineAutoReply: clampText(
          patch.offlineAutoReply ??
            (typeof existingData.offlineAutoReply === 'string'
              ? existingData.offlineAutoReply
              : ''),
          FIELD_LIMITS.OFFLINE_REPLY_MAX,
          seed?.offlineAutoReply ?? DEFAULT_PAGE_SETTINGS.offlineAutoReply,
        ),
        aiCustomPrompt: clampText(
          patch.aiCustomPrompt ??
            (typeof existingData.aiCustomPrompt === 'string'
              ? existingData.aiCustomPrompt
              : seed?.aiCustomPrompt ?? ''),
          FIELD_LIMITS.GIRL_AI_PROMPT_MAX,
          '',
        ),
        sortOrder:
          typeof patch.sortOrder === 'number'
            ? Math.max(0, Math.min(1000, Math.round(patch.sortOrder)))
            : typeof existingData.sortOrder === 'number' && Number.isInteger(existingData.sortOrder)
              ? existingData.sortOrder
              : seed?.sortOrder ?? 10,
        createdAt: existingData.createdAt || serverTimestamp(),
        updatedAt: serverTimestamp(),
        updatedBy: admin.uid,
      });
      return;
    }

    const updatePayload: Record<string, unknown> = {
      updatedAt: serverTimestamp(),
      updatedBy: admin.uid,
    };
    if (patch.name !== undefined) updatePayload.name = clampText(patch.name, 80, 'Profile');
    if (patch.tagline !== undefined) updatePayload.tagline = clampText(patch.tagline, 160, 'Companion');
    if (patch.description !== undefined) updatePayload.description = clampText(patch.description, 500, 'Private chat');
    if (patch.avatarURL !== undefined && isSafeAvatarUrl(patch.avatarURL)) {
      updatePayload.avatarURL = patch.avatarURL || DEFAULT_PAGE_SETTINGS.adminAvatarURL;
    }
    if (typeof patch.isOnline === 'boolean') updatePayload.isOnline = patch.isOnline;
    if (typeof patch.aiAutoReplyEnabled === 'boolean') {
      updatePayload.aiAutoReplyEnabled = patch.aiAutoReplyEnabled;
    }
    if (patch.greetingMessage !== undefined) {
      updatePayload.greetingMessage = clampText(
        patch.greetingMessage,
        FIELD_LIMITS.GREETING_MAX,
        DEFAULT_PAGE_SETTINGS.greetingMessage,
      );
    }
    if (patch.offlineAutoReply !== undefined) {
      updatePayload.offlineAutoReply = clampText(
        patch.offlineAutoReply,
        FIELD_LIMITS.OFFLINE_REPLY_MAX,
        DEFAULT_PAGE_SETTINGS.offlineAutoReply,
      );
    }
    if (patch.aiCustomPrompt !== undefined) {
      updatePayload.aiCustomPrompt = clampText(
        patch.aiCustomPrompt,
        FIELD_LIMITS.GIRL_AI_PROMPT_MAX,
        '',
      );
    }
    if (typeof patch.sortOrder === 'number') {
      updatePayload.sortOrder = Math.max(0, Math.min(1000, Math.round(patch.sortOrder)));
    }

    await updateDoc(ref, updatePayload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `girlProfiles/${profileId}`);
  }
}

export async function deleteCustomGirlProfile(profileId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'girlProfiles', profileId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `girlProfiles/${profileId}`);
  }
}

export function getTodayDateKey(now = new Date()): string {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Dhaka',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(now);
    const y = parts.find((p) => p.type === 'year')?.value ?? '2026';
    const m = parts.find((p) => p.type === 'month')?.value ?? '01';
    const d = parts.find((p) => p.type === 'day')?.value ?? '01';
    return `${y}${m}${d}`;
  } catch {
    const y = String(now.getFullYear());
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    return `${y}${m}${d}`;
  }
}

export async function recordClientPresenceTick(params: {
  userId: string;
  deltaSeconds: number;
  activeProfileId?: string;
}): Promise<void> {
  const { userId, deltaSeconds, activeProfileId } = params;
  if (!userId || deltaSeconds < 0) return;
  const dateKey = getTodayDateKey();
  const docId = `${userId}_${dateKey}`;
  const ref = doc(db, 'userActivityDaily', docId);
  const safeDelta = Math.max(0, Math.min(300, Math.round(deltaSeconds)));

  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      const profiles = activeProfileId ? [activeProfileId.slice(0, 64)] : [];
      await setDoc(ref, {
        userId,
        dateKey,
        activeSeconds: Math.min(86400, safeDelta),
        bannerImpressions: 0,
        popupImpressions: 0,
        linkClicks: 0,
        activeProfileIds: profiles,
        updatedAt: serverTimestamp(),
      });
    } else {
      const data = snap.data() as Partial<UserActivityDaily>;
      const prevSec = typeof data.activeSeconds === 'number' ? data.activeSeconds : 0;
      const nextSec = Math.min(86400, prevSec + safeDelta);
      const prevProfiles = Array.isArray(data.activeProfileIds) ? data.activeProfileIds : [];
      const nextProfiles =
        activeProfileId && !prevProfiles.includes(activeProfileId) && prevProfiles.length < 20
          ? [...prevProfiles, activeProfileId.slice(0, 64)]
          : prevProfiles;

      await updateDoc(ref, {
        activeSeconds: nextSec,
        activeProfileIds: nextProfiles,
        updatedAt: serverTimestamp(),
      });
    }
  } catch {
    // Non-blocking analytics heartbeat
  }
}

export async function recordClientAdEvent(params: {
  userId: string;
  type: 'banner' | 'popup' | 'click';
}): Promise<void> {
  const { userId, type } = params;
  if (!userId) return;
  const dateKey = getTodayDateKey();
  const docId = `${userId}_${dateKey}`;
  const ref = doc(db, 'userActivityDaily', docId);

  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        userId,
        dateKey,
        activeSeconds: 0,
        bannerImpressions: type === 'banner' ? 1 : 0,
        popupImpressions: type === 'popup' ? 1 : 0,
        linkClicks: type === 'click' ? 1 : 0,
        activeProfileIds: [],
        updatedAt: serverTimestamp(),
      });
    } else {
      const data = snap.data() as Partial<UserActivityDaily>;
      if (type === 'banner') {
        const nextVal = Math.min(5000, (data.bannerImpressions ?? 0) + 1);
        await updateDoc(ref, { bannerImpressions: nextVal, updatedAt: serverTimestamp() });
      } else if (type === 'popup') {
        const nextVal = Math.min(1000, (data.popupImpressions ?? 0) + 1);
        await updateDoc(ref, { popupImpressions: nextVal, updatedAt: serverTimestamp() });
      } else {
        const nextVal = Math.min(1000, (data.linkClicks ?? 0) + 1);
        await updateDoc(ref, { linkClicks: nextVal, updatedAt: serverTimestamp() });
      }
    }
  } catch {
    // Non-blocking ad analytics event
  }
}

export async function updateAdminPresence(
  admin: User,
  isOnline: boolean,
  mode: PresenceMode,
): Promise<void> {
  const ref = doc(db, 'presence', 'admin');
  try {
    await setDoc(ref, {
      isOnline,
      mode,
      lastSeenAt: serverTimestamp(),
      updatedBy: admin.uid,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'presence/admin');
  }
}

export async function ensureProfileThread(params: {
  user: User;
  profile: GirlProfile;
  settings: PublicPageSettings;
  clientPhotoURL: string;
}): Promise<string> {
  const { user, profile, settings, clientPhotoURL } = params;
  const threadId = getThreadIdForProfile(user.uid, profile.id);
  const threadRef = doc(db, 'threads', threadId);

  const fallbackPhone = extractPhoneFromSyntheticEmail(user.email);
  const storedDemoMeta = loadPendingPhoneDemoMeta(user.email);
  const displayName = clampText(
    storedDemoMeta?.displayName ||
      user.displayName ||
      (fallbackPhone ? fallbackPhone : user.email?.split('@')[0]),
    FIELD_LIMITS.DISPLAY_NAME_MAX,
    'Client User',
  );
  const email = clampText(user.email, FIELD_LIMITS.EMAIL_MAX, 'client@user.local');
  const finalPhone = clampText(storedDemoMeta?.phone || fallbackPhone, FIELD_LIMITS.PHONE_MAX);
  const finalAddress = clampText(storedDemoMeta?.address, FIELD_LIMITS.ADDRESS_MAX);

  try {
    const snap = await getDoc(threadRef);
    if (!snap.exists()) {
      const greetingText = clampText(
        profile.greetingMessage || settings.greetingMessage,
        FIELD_LIMITS.GREETING_MAX,
        'স্বাগতম! আপনার সাথে কথা বলতে আমি অপেক্ষা করছি।',
      );
      const batch = writeBatch(db);
      batch.set(threadRef, {
        clientId: user.uid,
        profileId: profile.id,
        clientName: displayName,
        clientEmail: email,
        clientPhotoURL: isSafeAvatarUrl(clientPhotoURL) ? clientPhotoURL : '',
        ...(finalPhone ? { clientPhone: finalPhone } : {}),
        ...(finalAddress ? { clientAddress: finalAddress } : {}),
        lastMessageText: clampText(greetingText, FIELD_LIMITS.THREAD_PREVIEW_MAX),
        lastMessageSender: 'system',
        lastMessageAt: serverTimestamp(),
        unreadByAdmin: 0,
        unreadByClient: 1,
        status: 'open',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      if (greetingText) {
        const welcomeMsgRef = doc(collection(db, 'threads', threadId, 'messages'));
        batch.set(welcomeMsgRef, {
          threadId,
          senderId: user.uid,
          senderRole: 'system',
          senderName: clampText(profile.name, FIELD_LIMITS.DISPLAY_NAME_MAX, settings.pageName),
          messageType: 'text',
          text: greetingText,
          mediaUrl: '',
          mediaMimeType: '',
          createdAt: serverTimestamp(),
        });
      }

      await batch.commit();
    }
  } catch {
    // Allow view retry if transient network issue
  }

  return threadId;
}

export async function ensureUserAndThread(
  user: User,
  isAdminUser: boolean,
  demoMeta?: PhoneDemoMeta | null,
): Promise<string> {
  const uid = user.uid;
  const fallbackPhone = extractPhoneFromSyntheticEmail(user.email);
  const storedDemoMeta = demoMeta ?? loadPendingPhoneDemoMeta(user.email);
  const initialDisplayName = clampText(
    storedDemoMeta?.displayName ||
      user.displayName ||
      (fallbackPhone ? fallbackPhone : user.email?.split('@')[0]),
    FIELD_LIMITS.DISPLAY_NAME_MAX,
    'Client User',
  );
  const email = clampText(user.email, FIELD_LIMITS.EMAIL_MAX, 'client@user.local');
  const authPhoto = clampText(user.photoURL, FIELD_LIMITS.PHOTO_URL_MAX, '');
  let activePhotoURL = isSafeAvatarUrl(authPhoto) ? authPhoto : '';
  let finalDisplayName = initialDisplayName;
  let finalPhone = clampText(storedDemoMeta?.phone || fallbackPhone, FIELD_LIMITS.PHONE_MAX);
  let finalAddress = clampText(storedDemoMeta?.address, FIELD_LIMITS.ADDRESS_MAX);

  const userPath = `users/${uid}`;
  const userRef = doc(db, 'users', uid);

  try {
    const userSnap = await getDoc(userRef);
    if (!userSnap.exists()) {
      await setDoc(userRef, {
        uid,
        displayName: finalDisplayName,
        email,
        photoURL: activePhotoURL,
        ...(finalPhone ? { phone: finalPhone } : {}),
        ...(finalAddress ? { address: finalAddress } : {}),
        createdAt: serverTimestamp(),
        lastSeenAt: serverTimestamp(),
      });
    } else {
      const existingData = userSnap.data() as {
        photoURL?: string;
        displayName?: string;
        phone?: string;
        address?: string;
      };
      if (existingData.photoURL && isSafeAvatarUrl(existingData.photoURL)) {
        activePhotoURL = existingData.photoURL;
      }
      finalDisplayName = clampText(
        storedDemoMeta?.displayName ||
          user.displayName ||
          existingData.displayName ||
          (fallbackPhone ? fallbackPhone : user.email?.split('@')[0]),
        FIELD_LIMITS.DISPLAY_NAME_MAX,
        'Client User',
      );
      finalPhone = finalPhone || clampText(existingData.phone, FIELD_LIMITS.PHONE_MAX);
      finalAddress = finalAddress || clampText(existingData.address, FIELD_LIMITS.ADDRESS_MAX);

      await updateDoc(userRef, {
        displayName: finalDisplayName,
        photoURL: activePhotoURL,
        ...(finalPhone ? { phone: finalPhone } : {}),
        ...(finalAddress ? { address: finalAddress } : {}),
        lastSeenAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, userPath);
  }

  if (isAdminUser) {
    const seedResults = await Promise.allSettled([
      ensurePublicSettingsInitialized(user),
      ensureSponsoredLinksInitialized(user),
      ensureBillingSettingsInitialized(user),
      ensureDefaultGirlProfilesInitialized(user),
    ]);
    seedResults.forEach((result) => {
      if (result.status === 'rejected') {
        console.warn('Admin seed initializer skipped:', result.reason);
      }
    });
    return activePhotoURL;
  }

  const threadPath = `threads/${uid}`;
  const threadRef = doc(db, 'threads', uid);
  try {
    const threadSnap = await getDoc(threadRef);
    if (!threadSnap.exists()) {
      let greetingText = DEFAULT_GIRL_PROFILES[0].greetingMessage;
      let pageName = DEFAULT_GIRL_PROFILES[0].name;
      try {
        const [settingsSnap, tumpaSnap] = await Promise.all([
          getDoc(doc(db, 'settings', 'public')),
          getDoc(doc(db, 'girlProfiles', 'tumpa')),
        ]);
        if (tumpaSnap.exists()) {
          const tp = tumpaSnap.data() as Partial<GirlProfile>;
          greetingText = clampText(tp.greetingMessage, FIELD_LIMITS.GREETING_MAX, greetingText);
          pageName = clampText(tp.name, 80, pageName);
        } else if (settingsSnap.exists()) {
          const s = settingsSnap.data() as Partial<PublicPageSettings>;
          greetingText = clampText(s.greetingMessage, FIELD_LIMITS.GREETING_MAX, greetingText);
          pageName = clampText(s.pageName, FIELD_LIMITS.PAGE_NAME_MAX, pageName);
        }
      } catch {
        // Use defaults
      }

      const batch = writeBatch(db);
      batch.set(threadRef, {
        clientId: uid,
        profileId: 'tumpa',
        clientName: finalDisplayName,
        clientEmail: email,
        clientPhotoURL: activePhotoURL,
        ...(finalPhone ? { clientPhone: finalPhone } : {}),
        ...(finalAddress ? { clientAddress: finalAddress } : {}),
        lastMessageText: greetingText ? clampText(greetingText, FIELD_LIMITS.THREAD_PREVIEW_MAX) : '',
        lastMessageSender: greetingText ? 'system' : 'admin',
        lastMessageAt: serverTimestamp(),
        unreadByAdmin: 0,
        unreadByClient: greetingText ? 1 : 0,
        status: 'open',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      if (greetingText) {
        const welcomeMsgRef = doc(collection(db, 'threads', uid, 'messages'));
        batch.set(welcomeMsgRef, {
          threadId: uid,
          senderId: uid,
          senderRole: 'system',
          senderName: pageName,
          messageType: 'text',
          text: greetingText,
          mediaUrl: '',
          mediaMimeType: '',
          createdAt: serverTimestamp(),
        });
      }

      await batch.commit();
    } else {
      const existingThread = threadSnap.data() as {
        clientName?: string;
        clientPhone?: string;
        clientAddress?: string;
        clientPhotoURL?: string;
      };
      const needsContactSync =
        (finalDisplayName && existingThread.clientName !== finalDisplayName) ||
        (finalPhone && existingThread.clientPhone !== finalPhone) ||
        (finalAddress && existingThread.clientAddress !== finalAddress);
      if (needsContactSync) {
        await updateDoc(threadRef, {
          clientName: finalDisplayName,
          clientPhotoURL: activePhotoURL || existingThread.clientPhotoURL || '',
          ...(finalPhone ? { clientPhone: finalPhone } : {}),
          ...(finalAddress ? { clientAddress: finalAddress } : {}),
          updatedAt: serverTimestamp(),
        });
      }
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, threadPath);
  }

  return activePhotoURL;
}

export async function updateUserProfilePhoto(params: {
  user: User;
  photoURL: string;
  isAdminUser: boolean;
  currentSettings: PublicPageSettings;
}): Promise<void> {
  const { user, photoURL, isAdminUser, currentSettings } = params;
  if (!isSafeAvatarUrl(photoURL)) {
    throw new Error('Invalid avatar URL');
  }

  const cleanPhoto = photoURL.slice(0, FIELD_LIMITS.PHOTO_URL_MAX);
  const storedDemoMeta = loadPendingPhoneDemoMeta(user.email);
  const fallbackPhone = extractPhoneFromSyntheticEmail(user.email);
  const displayName = clampText(
    storedDemoMeta?.displayName ||
      user.displayName ||
      fallbackPhone ||
      user.email?.split('@')[0],
    FIELD_LIMITS.DISPLAY_NAME_MAX,
    'User',
  );

  try {
    await updateDoc(doc(db, 'users', user.uid), {
      displayName,
      photoURL: cleanPhoto,
      lastSeenAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${user.uid}`);
  }

  if (isAdminUser) {
    await savePublicSettings(user, {
      ...currentSettings,
      adminAvatarURL: cleanPhoto || DEFAULT_PAGE_SETTINGS.adminAvatarURL,
    });
    return;
  }

  try {
    const snap = await getDocs(
      query(collection(db, 'threads'), where('clientId', '==', user.uid)),
    );
    if (!snap.empty) {
      const batch = writeBatch(db);
      snap.docs.forEach((threadDoc) => {
        batch.update(threadDoc.ref, {
          clientName: displayName,
          clientPhotoURL: cleanPhoto,
          updatedAt: serverTimestamp(),
        });
      });
      await batch.commit();
    } else {
      await updateDoc(doc(db, 'threads', user.uid), {
        clientName: displayName,
        clientPhotoURL: cleanPhoto,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `threads/${user.uid}`);
  }
}

export async function sendMessageAtomic(params: {
  threadId: string;
  profileId?: string;
  sender: User;
  senderRole: SenderRole;
  text: string;
  messageType?: MessageType;
  mediaUrl?: string;
  mediaMimeType?: string;
  threadExists: boolean;
  senderPhotoOverride?: string;
  senderNameOverride?: string;
  replyTo?: ReplyTarget | null;
}): Promise<void> {
  const {
    threadId,
    profileId,
    sender,
    senderRole,
    text,
    messageType = 'text',
    mediaUrl = '',
    mediaMimeType = '',
    threadExists,
    senderPhotoOverride,
    senderNameOverride,
    replyTo,
  } = params;

  const cleanText = clampText(text, FIELD_LIMITS.MESSAGE_TEXT_MAX);
  const cleanMediaUrl = mediaUrl.trim().slice(0, FIELD_LIMITS.MEDIA_URL_MAX);
  const cleanMime = mediaMimeType.trim().slice(0, FIELD_LIMITS.MEDIA_MIME_MAX);

  if (messageType === 'text' && !cleanText) return;
  if (messageType !== 'text' && !isSafeMediaUrl(cleanMediaUrl)) {
    throw new Error('Invalid media URL');
  }

  const storedDemoMeta = senderRole === 'client' ? loadPendingPhoneDemoMeta(sender.email) : null;
  const fallbackPhone =
    senderRole === 'client' ? extractPhoneFromSyntheticEmail(sender.email) : '';
  const senderPhone = clampText(storedDemoMeta?.phone || fallbackPhone, FIELD_LIMITS.PHONE_MAX);
  const senderAddress = clampText(storedDemoMeta?.address, FIELD_LIMITS.ADDRESS_MAX);

  const senderName = clampText(
    senderNameOverride ||
      sender.displayName ||
      storedDemoMeta?.displayName ||
      (fallbackPhone ? fallbackPhone : sender.email?.split('@')[0]),
    FIELD_LIMITS.DISPLAY_NAME_MAX,
    senderRole === 'admin' ? 'Admin' : 'Client',
  );

  const previewSource =
    cleanText ||
    (messageType === 'image'
      ? '📷 Photo shared'
      : messageType === 'video'
        ? '🎬 Video shared'
        : '🎤 Audio message');
  const previewText = clampText(previewSource, FIELD_LIMITS.THREAD_PREVIEW_MAX);

  const threadRef = doc(db, 'threads', threadId);
  let resolvedThreadExists = threadExists;
  if (!resolvedThreadExists) {
    try {
      const checkSnap = await getDoc(threadRef);
      resolvedThreadExists = checkSnap.exists();
    } catch {
      resolvedThreadExists = false;
    }
  }

  const messagesColRef = collection(db, 'threads', threadId, 'messages');
  const newMessageRef = doc(messagesColRef);
  const batch = writeBatch(db);

  const rawPhoto =
    senderPhotoOverride !== undefined
      ? senderPhotoOverride
      : clampText(sender.photoURL, FIELD_LIMITS.PHOTO_URL_MAX, '');
  const resolvedPhoto = isSafeAvatarUrl(rawPhoto) ? rawPhoto : '';
  const derivedProfileId =
    profileId ||
    (threadId.includes('__') ? threadId.slice(threadId.indexOf('__') + 2) : 'tumpa');
  const ownerClientId =
    senderRole === 'client' ? sender.uid : threadId.split('__')[0] || threadId;

  if (!resolvedThreadExists) {
    const email = clampText(sender.email, FIELD_LIMITS.EMAIL_MAX, 'client@user.local');
    batch.set(threadRef, {
      clientId: ownerClientId,
      profileId: derivedProfileId,
      clientName: senderName,
      clientEmail: email,
      clientPhotoURL: resolvedPhoto,
      ...(senderPhone ? { clientPhone: senderPhone } : {}),
      ...(senderAddress ? { clientAddress: senderAddress } : {}),
      lastMessageText: previewText,
      lastMessageSender: senderRole,
      lastMessageAt: serverTimestamp(),
      unreadByAdmin: senderRole === 'client' ? 1 : 0,
      unreadByClient: senderRole === 'admin' ? 1 : 0,
      ...(senderRole === 'client' ? { clientLastReadAt: serverTimestamp() } : {}),
      ...(senderRole === 'admin' ? { adminLastReadAt: serverTimestamp() } : {}),
      status: 'open',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } else if (senderRole === 'client') {
    batch.update(threadRef, {
      profileId: derivedProfileId,
      clientName: senderName,
      clientPhotoURL: resolvedPhoto,
      lastMessageText: previewText,
      lastMessageSender: 'client',
      lastMessageAt: serverTimestamp(),
      unreadByAdmin: increment(1),
      clientLastReadAt: serverTimestamp(),
      status: 'open',
      updatedAt: serverTimestamp(),
    });
  } else if (senderRole === 'system') {
    batch.update(threadRef, {
      lastMessageText: previewText,
      lastMessageSender: 'system',
      lastMessageAt: serverTimestamp(),
      status: 'open',
      updatedAt: serverTimestamp(),
    });
  } else {
    batch.update(threadRef, {
      lastMessageText: previewText,
      lastMessageSender: 'admin',
      lastMessageAt: serverTimestamp(),
      unreadByClient: increment(1),
      unreadByAdmin: 0,
      adminLastReadAt: serverTimestamp(),
      status: 'open',
      updatedAt: serverTimestamp(),
    });
  }

  const cleanReplyId =
    replyTo?.messageId && /^[a-zA-Z0-9_\-]{1,128}$/.test(replyTo.messageId)
      ? replyTo.messageId
      : '';

  batch.set(newMessageRef, {
    threadId,
    senderId: sender.uid,
    senderRole,
    senderName,
    messageType,
    text: cleanText,
    mediaUrl: messageType === 'text' ? '' : cleanMediaUrl,
    mediaMimeType: messageType === 'text' ? '' : cleanMime,
    ...(cleanReplyId && replyTo
      ? {
          replyToMessageId: cleanReplyId,
          replyToSenderName: clampText(
            replyTo.senderName,
            FIELD_LIMITS.DISPLAY_NAME_MAX,
            'User',
          ),
          replyToSenderRole: replyTo.senderRole,
          replyToText: clampText(replyTo.text, FIELD_LIMITS.REPLY_PREVIEW_MAX),
          replyToMessageType: replyTo.messageType,
        }
      : {}),
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `threads/${threadId}/messages`);
  }
}

export type TumpaReplyStage =
  | 'active'
  | 'busy_notice'
  | 'wrapup_1'
  | 'wrapup_2'
  | 'wrapup_3';

export interface AiPersonaReplyResult {
  replyText: string | null;
  error?: string;
  aborted?: boolean;
  noBackend?: boolean;
}

function getAiApiBase(): string {
  const configured = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.trim();
  return configured ? configured.replace(/\/+$/, '') : '';
}

function formatAiHttpFailureMessage(status: number, url: string): string {
  if (url.includes('__cookie_check')) {
    return 'সেশন যাচাইয়ের মেয়াদ শেষ হয়েছে। অনুগ্রহ করে পেজটি রিলোড করে আবার মেসেজ দিন।';
  }
  if (status === 401) {
    return 'লগইন সেশন মেয়াদ শেষ হয়েছে। অনুগ্রহ করে পেজটি রিলোড করে আবার চেষ্টা করুন।';
  }
  if (status === 404) {
    return 'এই লিংকে AI ব্যাকএন্ড সার্ভার চালু নেই। অনুগ্রহ করে ডেভেলপমেন্ট অ্যাপ থেকে চ্যাট করুন বা অ্যাপটি রিস্টার্ট/রিপাবলিশ করুন।';
  }
  if (status === 429) {
    return 'একসাথে অনেক অনুরোধ এসেছে। কয়েক সেকেন্ড পর আবার চেষ্টা করুন।';
  }
  return 'AI সার্ভারে সাময়িক সমস্যা হয়েছে। অনুগ্রহ করে "আবার চেষ্টা করুন" বাটনে ট্যাপ করুন।';
}

export async function requestAiPersonaReply(params: {
  user: User;
  threadId: string;
  clientName: string;
  profileName?: string;
  profileTagline?: string;
  profileDescription?: string;
  profileCustomPrompt?: string;
  messages: Array<{
    role: 'client' | 'assistant';
    text: string;
    messageType?: MessageType;
    replyToText?: string;
    replyToSenderRole?: string;
    replyToSenderName?: string;
    replyToMessageType?: MessageType;
  }>;
  customPersonaNotes?: string;
  replyStage?: TumpaReplyStage;
  knownDays?: number;
  diagnostic?: boolean;
  signal?: AbortSignal;
}): Promise<AiPersonaReplyResult> {
  const {
    user,
    threadId,
    clientName,
    profileName,
    profileTagline,
    profileDescription,
    profileCustomPrompt,
    messages,
    customPersonaNotes,
    replyStage,
    knownDays,
    diagnostic,
    signal,
  } = params;
  if (signal?.aborted) {
    return { replyText: null, aborted: true };
  }

  const controller = new AbortController();
  let timedOut = false;
  let callerAborted = false;

  const onCallerAbort = () => {
    callerAborted = true;
    controller.abort();
  };
  signal?.addEventListener('abort', onCallerAbort, { once: true });

  const timeoutId = globalThis.setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, 95_000);

  const configuredBase = getAiApiBase();
  const primaryApiUrl = `${configuredBase}/api/ai/chat-reply`;
  const payload = JSON.stringify({
    threadId,
    clientName,
    profileName: profileName ?? '',
    profileTagline: profileTagline ?? '',
    profileDescription: profileDescription ?? '',
    profileCustomPrompt: profileCustomPrompt ?? '',
    customPersonaNotes: customPersonaNotes ?? '',
    ...(replyStage ? { replyStage } : {}),
    ...(typeof knownDays === 'number' && Number.isFinite(knownDays)
      ? { knownDays: Math.max(0, Math.floor(knownDays)) }
      : {}),
    ...(diagnostic ? { diagnostic: true } : {}),
    messages: messages.slice(-14),
  });

  const postReply = async (targetUrl: string, forceRefreshToken: boolean): Promise<Response> => {
    const idToken = await user.getIdToken(forceRefreshToken);
    return await fetch(targetUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: payload,
      signal: controller.signal,
    });
  };

  const isNetworkFetchError = (err: unknown): boolean => {
    if (!(err instanceof Error)) return false;
    const lower = err.message.toLowerCase();
    return (
      lower.includes('failed to fetch') ||
      lower.includes('load failed') ||
      lower.includes('networkerror') ||
      lower.includes('fetch')
    );
  };

  const diagnoseFetchFailure = async (): Promise<{ error: string; noBackend?: boolean }> => {
    try {
      const healthResp = await fetch('/api/health', { cache: 'no-store' });
      const healthType = (healthResp.headers.get('content-type') ?? '').toLowerCase();
      if (!healthResp.ok || !healthType.includes('application/json')) {
        return {
          noBackend: true,
          error:
            'এই ডোমেইনে AI সার্ভার (/api/ai/chat-reply) চালু নেই। নতুন কোড (functions ফোল্ডারসহ) GitHub-এ পুশ করে Cloudflare Pages-এ পুনরায় Deploy করুন।',
        };
      }
      const healthData = (await healthResp.json().catch(() => null)) as {
        ok?: boolean;
        aiConfigured?: boolean;
      } | null;
      if (!healthData?.ok) {
        return {
          noBackend: true,
          error:
            'এই ডোমেইনে AI সার্ভার (/api/ai/chat-reply) চালু নেই। Cloudflare Pages-এ নতুন কোড Deploy করুন।',
        };
      }
      if (healthData.aiConfigured === false) {
        return {
          error:
            'Cloudflare Pages-এর Environment variables (Production)-এ GEMINI_API_KEY সেট করা নেই। সেট করে পুনরায় Deploy করুন।',
        };
      }
      return {
        error: 'সার্ভারের সাথে সংযোগে সাময়িক সমস্যা হয়েছে। কয়েক সেকেন্ড পর আবার চেষ্টা করুন।',
      };
    } catch {
      return {
        error: 'সার্ভারের সাথে সংযোগ পাওয়া যাচ্ছে না। ইন্টারনেট সংযোগ বা পেজ রিলোড করে আবার চেষ্টা করুন।',
      };
    }
  };

  try {
    let activeUrl = primaryApiUrl;
    let resp: Response;
    try {
      resp = await postReply(activeUrl, false);
    } catch (firstErr) {
      if (configuredBase && isNetworkFetchError(firstErr) && !controller.signal.aborted) {
        activeUrl = '/api/ai/chat-reply';
        resp = await postReply(activeUrl, false);
      } else {
        throw firstErr;
      }
    }

    if (resp.status === 401) {
      resp = await postReply(activeUrl, true);
    }

    const rawBody = await resp.text().catch(() => '');
    const trimmedBody = rawBody.trim();
    const contentType = (resp.headers.get('content-type') ?? '').toLowerCase();
    const looksLikeJson =
      contentType.includes('application/json') ||
      trimmedBody.startsWith('{') ||
      trimmedBody.startsWith('[');

    let data: { replyText?: unknown; error?: unknown } | null = null;
    if (looksLikeJson && trimmedBody) {
      try {
        data = JSON.parse(trimmedBody) as { replyText?: unknown; error?: unknown };
      } catch {
        data = null;
      }
    }

    if (!resp.ok) {
      const serverErr =
        typeof data?.error === 'string' && data.error.trim()
          ? data.error.trim()
          : formatAiHttpFailureMessage(resp.status, resp.url || activeUrl);
      return {
        replyText: null,
        error: serverErr,
        noBackend: resp.status === 404 || (!data && !resp.url.includes('__cookie_check')),
      };
    }

    if (!data) {
      return {
        replyText: null,
        error: formatAiHttpFailureMessage(resp.status, resp.url || activeUrl),
        noBackend: !resp.url.includes('__cookie_check'),
      };
    }

    const text = typeof data?.replyText === 'string' ? data.replyText.trim() : '';
    if (!text) {
      return { replyText: null, error: 'AI থেকে কোনো উত্তর পাওয়া যায়নি। আবার চেষ্টা করুন।' };
    }

    return { replyText: clampText(text, FIELD_LIMITS.MESSAGE_TEXT_MAX) };
  } catch (err) {
    if (callerAborted || (signal?.aborted && err instanceof Error && err.name === 'AbortError')) {
      return { replyText: null, aborted: true };
    }
    if (timedOut) {
      return {
        replyText: null,
        error: 'উত্তর আসতে একটু দেরি হচ্ছে। অনুগ্রহ করে আবার চেষ্টা করুন।',
      };
    }
    if (isNetworkFetchError(err)) {
      const diag = await diagnoseFetchFailure();
      return { replyText: null, ...diag };
    }
    const msg = err instanceof Error && err.message ? err.message : 'নেটওয়ার্ক সমস্যা হয়েছে। আবার চেষ্টা করুন।';
    return { replyText: null, error: msg };
  } finally {
    globalThis.clearTimeout(timeoutId);
    signal?.removeEventListener('abort', onCallerAbort);
  }
}

export async function sendOfflineAutoReplyIfPossible(params: {
  user: User;
  threadId?: string;
  profileId?: string;
  settings: PublicPageSettings;
  clientPhotoURL: string;
  offlineReplyOverride?: string;
  senderNameOverride?: string;
}): Promise<void> {
  const {
    user,
    threadId = user.uid,
    profileId,
    settings,
    clientPhotoURL,
    offlineReplyOverride,
    senderNameOverride,
  } = params;
  try {
    let replyText = clampText(offlineReplyOverride, FIELD_LIMITS.OFFLINE_REPLY_MAX);
    if (!replyText) {
      const settingsSnap = await getDoc(doc(db, 'settings', 'public'));
      if (settingsSnap.exists()) {
        const remoteSettings = settingsSnap.data() as Partial<PublicPageSettings>;
        replyText = clampText(remoteSettings.offlineAutoReply, FIELD_LIMITS.OFFLINE_REPLY_MAX);
      }
    }
    if (!replyText) return;

    await sendMessageAtomic({
      threadId,
      profileId,
      sender: user,
      senderRole: 'system',
      text: replyText,
      messageType: 'text',
      threadExists: true,
      senderPhotoOverride: clientPhotoURL,
      senderNameOverride: senderNameOverride || settings.pageName,
    });
  } catch {
    // Non-blocking retention auto-reply: never fail the client's sent message
  }
}

export async function markThreadReadByClient(threadId: string): Promise<void> {
  const path = `threads/${threadId}`;
  try {
    await updateDoc(doc(db, 'threads', threadId), {
      unreadByClient: 0,
      clientLastReadAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateThreadAdminState(
  threadId: string,
  status: ThreadStatus,
  markRead = true,
): Promise<void> {
  const path = `threads/${threadId}`;
  try {
    await updateDoc(doc(db, 'threads', threadId), {
      unreadByAdmin: 0,
      ...(markRead ? { adminLastReadAt: serverTimestamp() } : {}),
      status,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

function getMessagePreviewText(msg: Pick<ChatMessage, 'text' | 'messageType'>): string {
  const clean = msg.text.trim();
  if (clean) return clampText(clean, FIELD_LIMITS.THREAD_PREVIEW_MAX);
  if (msg.messageType === 'image') return '📷 Photo shared';
  if (msg.messageType === 'video') return '🎬 Video shared';
  if (msg.messageType === 'audio') return '🎤 Audio message';
  return '';
}

export async function deleteChatMessage(params: {
  threadId: string;
  messageId: string;
  isLatestMessage: boolean;
  remainingLatest: ChatMessage | null;
}): Promise<void> {
  const { threadId, messageId, isLatestMessage, remainingLatest } = params;
  const msgPath = `threads/${threadId}/messages/${messageId}`;
  const msgRef = doc(db, 'threads', threadId, 'messages', messageId);
  let mediaUrlToClean = '';
  try {
    const snap = await getDoc(msgRef);
    if (snap.exists()) {
      mediaUrlToClean = String((snap.data() as { mediaUrl?: string }).mediaUrl ?? '');
    }
  } catch {
    // Proceed with delete
  }
  try {
    await deleteDoc(msgRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, msgPath);
  }
  if (mediaUrlToClean.startsWith('/fs-media/')) {
    void deleteFsMediaAssetIfNeeded(mediaUrlToClean);
  }

  if (!isLatestMessage) return;

  try {
    await updateDoc(doc(db, 'threads', threadId), {
      lastMessageText: remainingLatest ? getMessagePreviewText(remainingLatest) : '',
      lastMessageSender: remainingLatest ? remainingLatest.senderRole : 'admin',
      lastMessageAt: remainingLatest?.createdAt ?? serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Non-blocking preview sync if thread was concurrently removed
  }
}

export async function deleteChatThread(threadId: string): Promise<void> {
  const messagesPath = `threads/${threadId}/messages`;
  let messageRefs: Array<ReturnType<typeof doc>> = [];
  const fsMediaUrls: string[] = [];
  try {
    const snap = await getDocs(collection(db, 'threads', threadId, 'messages'));
    messageRefs = snap.docs.map((d) => {
      const mUrl = (d.data() as { mediaUrl?: string }).mediaUrl;
      if (typeof mUrl === 'string' && mUrl.startsWith('/fs-media/')) {
        fsMediaUrls.push(mUrl);
      }
      return d.ref;
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, messagesPath);
  }

  await Promise.all(fsMediaUrls.map((u) => deleteFsMediaAssetIfNeeded(u)));

  const chunkSize = 400;
  try {
    if (messageRefs.length === 0) {
      await deleteDoc(doc(db, 'threads', threadId));
      return;
    }
    for (let i = 0; i < messageRefs.length; i += chunkSize) {
      const batch = writeBatch(db);
      const chunk = messageRefs.slice(i, i + chunkSize);
      chunk.forEach((ref) => batch.delete(ref));
      const isLastChunk = i + chunkSize >= messageRefs.length;
      if (isLastChunk) {
        batch.delete(doc(db, 'threads', threadId));
      }
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `threads/${threadId}`);
  }
}

export const MESSAGE_RETENTION_MINUTES = 60;
export const MESSAGE_RETENTION_MS = MESSAGE_RETENTION_MINUTES * 60 * 1000;
export const KEEP_RECENT_MESSAGES = 4;

export async function cleanupExpiredThreadMessages(threadId: string): Promise<number> {
  if (!threadId) return 0;
  try {
    const q = query(
      collection(db, 'threads', threadId, 'messages'),
      orderBy('createdAt', 'desc'),
      limit(300),
    );
    const snap = await getDocs(q);
    if (snap.docs.length <= KEEP_RECENT_MESSAGES) {
      return 0;
    }

    const cutoffMs = Date.now() - MESSAGE_RETENTION_MS;
    const olderDocs = snap.docs.slice(KEEP_RECENT_MESSAGES);
    const expiredDocs = olderDocs.filter((d) => {
      const createdAt = d.data().createdAt as Timestamp | undefined;
      return Boolean(
        createdAt &&
          typeof createdAt.toMillis === 'function' &&
          createdAt.toMillis() <= cutoffMs,
      );
    });
    const expiredRefs = expiredDocs.map((d) => d.ref);

    if (expiredRefs.length === 0) {
      return 0;
    }

    const chunkSize = 400;
    for (let i = 0; i < expiredRefs.length; i += chunkSize) {
      const batch = writeBatch(db);
      const chunk = expiredRefs.slice(i, i + chunkSize);
      chunk.forEach((ref) => batch.delete(ref));
      await batch.commit();
    }

    expiredDocs.forEach((d) => {
      const mUrl = (d.data() as { mediaUrl?: string }).mediaUrl;
      if (typeof mUrl === 'string' && mUrl.startsWith('/fs-media/')) {
        void deleteFsMediaAssetIfNeeded(mUrl);
      }
    });

    return expiredRefs.length;
  } catch {
    return 0;
  }
}

export async function createBroadcast(params: {
  author: User;
  title: string;
  text: string;
  category: BroadcastCategory;
}): Promise<void> {
  const title = clampText(params.title, FIELD_LIMITS.BROADCAST_TITLE_MAX);
  const text = clampText(params.text, FIELD_LIMITS.MESSAGE_TEXT_MAX);
  if (!title || !text) return;

  const authorName = clampText(
    params.author.displayName || params.author.email?.split('@')[0],
    FIELD_LIMITS.DISPLAY_NAME_MAX,
    'Page Admin',
  );

  const newDocRef = doc(collection(db, 'broadcasts'));
  try {
    await setDoc(newDocRef, {
      title,
      text,
      category: params.category,
      authorId: params.author.uid,
      authorName,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `broadcasts/${newDocRef.id}`);
  }
}

export async function editBroadcast(params: {
  broadcastId: string;
  title: string;
  text: string;
  category: BroadcastCategory;
}): Promise<void> {
  const title = clampText(params.title, FIELD_LIMITS.BROADCAST_TITLE_MAX);
  const text = clampText(params.text, FIELD_LIMITS.MESSAGE_TEXT_MAX);
  if (!title || !text) return;

  const path = `broadcasts/${params.broadcastId}`;
  try {
    await updateDoc(doc(db, 'broadcasts', params.broadcastId), {
      title,
      text,
      category: params.category,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function removeBroadcast(broadcastId: string): Promise<void> {
  const path = `broadcasts/${broadcastId}`;
  try {
    await deleteDoc(doc(db, 'broadcasts', broadcastId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function savePublicSettings(
  admin: User,
  settings: PublicPageSettings,
): Promise<void> {
  const path = 'settings/public';
  const ref = doc(db, 'settings', 'public');
  const resolvedMode: AiChatMode =
    settings.aiMode === 'offline_only' ? 'offline_only' : 'always';
  const payload = {
    pageName: clampText(settings.pageName, FIELD_LIMITS.PAGE_NAME_MAX, DEFAULT_PAGE_SETTINGS.pageName),
    tagline: clampText(settings.tagline, FIELD_LIMITS.TAGLINE_MAX, DEFAULT_PAGE_SETTINGS.tagline),
    welcomePopupTitle: clampText(
      settings.welcomePopupTitle,
      FIELD_LIMITS.POPUP_TITLE_MAX,
      DEFAULT_PAGE_SETTINGS.welcomePopupTitle,
    ),
    welcomePopupSubtitle: clampText(
      settings.welcomePopupSubtitle,
      FIELD_LIMITS.POPUP_SUBTITLE_MAX,
      DEFAULT_PAGE_SETTINGS.welcomePopupSubtitle,
    ),
    greetingMessage: clampText(
      settings.greetingMessage,
      FIELD_LIMITS.GREETING_MAX,
      DEFAULT_PAGE_SETTINGS.greetingMessage,
    ),
    offlineAutoReply: clampText(
      settings.offlineAutoReply,
      FIELD_LIMITS.OFFLINE_REPLY_MAX,
      DEFAULT_PAGE_SETTINGS.offlineAutoReply,
    ),
    adminAvatarURL: isSafeAvatarUrl(settings.adminAvatarURL)
      ? settings.adminAvatarURL || DEFAULT_PAGE_SETTINGS.adminAvatarURL
      : DEFAULT_PAGE_SETTINGS.adminAvatarURL,
    aiEnabled: true,
    aiMode: resolvedMode,
    aiPersonaNotes: clampText(
      settings.aiPersonaNotes ?? DEFAULT_AI_PERSONA_NOTES,
      FIELD_LIMITS.AI_PERSONA_NOTES_MAX,
    ),
    updatedAt: serverTimestamp(),
    updatedBy: admin.uid,
  };

  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      await updateDoc(ref, payload);
    } else {
      await setDoc(ref, payload);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function ensureSponsoredLinksInitialized(admin: User): Promise<void> {
  const ref = doc(db, 'settings', 'links');
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        enabled: DEFAULT_SPONSORED_LINKS_CONFIG.enabled,
        messagesBeforeLink: DEFAULT_SPONSORED_LINKS_CONFIG.messagesBeforeLink,
        minStaySeconds: DEFAULT_SPONSORED_LINKS_CONFIG.minStaySeconds,
        links: DEFAULT_SPONSORED_LINKS_CONFIG.links,
        updatedAt: serverTimestamp(),
        updatedBy: admin.uid,
      });
    } else {
      const existing = snap.data() as Partial<SponsoredLinksConfig>;
      if (typeof existing.minStaySeconds !== 'number') {
        await updateDoc(ref, {
          minStaySeconds: DEFAULT_SPONSORED_LINKS_CONFIG.minStaySeconds,
          updatedAt: serverTimestamp(),
          updatedBy: admin.uid,
        });
      }
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'settings/links');
  }
}

export async function saveSponsoredLinksConfig(
  admin: User,
  config: SponsoredLinksConfig,
): Promise<void> {
  const cleanLinks = config.links
    .map((l) => l.trim().slice(0, FIELD_LIMITS.LINK_URL_MAX))
    .filter(isSafeHttpsLink)
    .slice(0, 20);

  if (cleanLinks.length === 0) {
    throw new Error('At least one valid https:// link is required.');
  }

  const cleanInterval = Math.min(50, Math.max(1, Math.round(config.messagesBeforeLink || 5)));
  const cleanMinStay = Math.min(120, Math.max(0, Math.round(config.minStaySeconds ?? 20)));
  const payload = {
    enabled: Boolean(config.enabled),
    messagesBeforeLink: cleanInterval,
    minStaySeconds: cleanMinStay,
    links: cleanLinks,
    updatedAt: serverTimestamp(),
    updatedBy: admin.uid,
  };

  const ref = doc(db, 'settings', 'links');
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      await updateDoc(ref, payload);
    } else {
      await setDoc(ref, payload);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'settings/links');
  }
}

export async function recordClientMessageSentForLinkCycle(
  userId: string,
  currentState: UserLinkState | null,
): Promise<void> {
  const ref = doc(db, 'linkStates', userId);
  try {
    if (!currentState) {
      const snap = await getDoc(ref);
      if (!snap.exists()) {
        await setDoc(ref, {
          userId,
          messagesSinceLink: 1,
          cycleCount: 0,
          assignedFirstLink: '',
          lastClickedLink: '',
          updatedAt: serverTimestamp(),
        });
        return;
      }
    }
    await updateDoc(ref, {
      messagesSinceLink: increment(1),
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Non-blocking counter update: never break message sending
  }
}

export async function completeClientLinkStep(params: {
  userId: string;
  visitedLink: string;
  currentState: UserLinkState | null;
}): Promise<void> {
  const { userId, visitedLink, currentState } = params;
  const cleanVisited = isSafeHttpsLink(visitedLink)
    ? visitedLink.trim().slice(0, FIELD_LIMITS.LINK_URL_MAX)
    : '';
  const ref = doc(db, 'linkStates', userId);
  try {
    let exists = Boolean(currentState);
    if (!exists) {
      const snap = await getDoc(ref);
      exists = snap.exists();
    }
    if (!exists) {
      await setDoc(ref, {
        userId,
        messagesSinceLink: 0,
        cycleCount: 1,
        assignedFirstLink: '',
        lastClickedLink: cleanVisited,
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        messagesSinceLink: 0,
        cycleCount: increment(1),
        lastClickedLink: cleanVisited,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `linkStates/${userId}`);
  }
}

export async function adminAssignFirstLinkForUser(params: {
  userId: string;
  assignedFirstLink: string;
  resetCounter?: boolean;
  currentState: UserLinkState | null;
}): Promise<void> {
  const { userId, assignedFirstLink, resetCounter = false, currentState } = params;
  const cleanAssigned =
    assignedFirstLink && isSafeHttpsLink(assignedFirstLink)
      ? assignedFirstLink.trim().slice(0, FIELD_LIMITS.LINK_URL_MAX)
      : '';

  const ref = doc(db, 'linkStates', userId);
  try {
    let exists = Boolean(currentState);
    if (!exists) {
      const snap = await getDoc(ref);
      exists = snap.exists();
    }
    if (!exists) {
      await setDoc(ref, {
        userId,
        messagesSinceLink: 0,
        cycleCount: 0,
        assignedFirstLink: cleanAssigned,
        lastClickedLink: '',
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        assignedFirstLink: cleanAssigned,
        ...(resetCounter ? { messagesSinceLink: 0, cycleCount: 0 } : {}),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `linkStates/${userId}`);
  }
}
