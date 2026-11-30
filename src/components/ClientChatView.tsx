import React, { useEffect, useMemo, useRef, useState } from 'react';
import { User } from 'firebase/auth';
import {
  collection,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  Timestamp,
  where,
} from 'firebase/firestore';
import {
  AlertCircle,
  ArrowLeft,
  Bell,
  BellOff,
  Camera,
  Check,
  CheckCheck,
  Clock,
  Globe,
  Image as ImageIcon,
  Lock,
  LogOut,
  Megaphone,
  RefreshCw,
  Reply,
  Shield,
  Video,
  X,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../firebase';
import {
  cleanupExpiredThreadMessages,
  completeClientLinkStep,
  KEEP_RECENT_MESSAGES,
  markThreadReadByClient,
  MESSAGE_RETENTION_MS,
  recordClientMessageSentForLinkCycle,
  requestAiPersonaReply,
  sendMessageAtomic,
  sendOfflineAutoReplyIfPossible,
  type TumpaReplyStage,
  updateUserProfilePhoto,
} from '../services/chatService';
import {
  AdminPresence,
  BroadcastCategory,
  BroadcastMessage,
  ChatMessage,
  ChatThread,
  FIELD_LIMITS,
  Language,
  MessageType,
  PublicPageSettings,
  ReplyTarget,
  SponsoredLinksConfig,
  UserLinkState,
} from '../types';
import { formatMessageTime, formatRelativeTime } from '../utils/formatters';
import { resolveActiveLinkForUser } from '../utils/linkRotation';
import {
  extractPhoneFromSyntheticEmail,
  formatClientContactLabel,
  isSyntheticPhoneEmail,
} from '../utils/phoneAuth';
import {
  enableAndSubscribePushNotifications,
  isNotificationSupported,
  isStandalonePwa,
  playMessageAlertTone,
  showLocalNotification,
  syncExistingPushSubscription,
  watchServiceWorkerControllerForPush,
} from '../utils/pushNotifications';
import { Avatar } from './Avatar';
import { ChatComposer } from './ChatComposer';
import { MediaGalleryPanel } from './MediaGalleryPanel';
import { MediaMessageContent } from './MediaMessageContent';
import { NotificationPermissionModal } from './NotificationPermissionModal';
import { ProfilePhotoModal } from './ProfilePhotoModal';
import { PWAInstallButton } from './PWAInstallButton';
import { SwipeableMessageRow } from './SwipeableMessageRow';

interface ClientChatViewProps {
  user: User;
  clientPhotoURL: string;
  onClientPhotoUpdated: (url: string) => void;
  settings: PublicPageSettings;
  linksConfig: SponsoredLinksConfig;
  adminOnline: boolean;
  adminPresence: AdminPresence | null;
  lang: Language;
  onToggleLang: () => void;
  onSignOut: () => void;
  isAdminPreview?: boolean;
  onExitAdminPreview?: () => void;
}

type TimelineItem =
  | { kind: 'message'; sortMs: number; data: ChatMessage }
  | { kind: 'broadcast'; sortMs: number; data: BroadcastMessage };

const AI_ACTIVE_EXCHANGE_LIMIT = 10;
const AI_COOLDOWN_MS = 20 * 60 * 1000;

interface AiCadenceState {
  phase: 'active' | 'wrapup' | 'cooldown';
  activeReplies: number;
  wrapUpReplies: number;
  busyStartedAt: number;
  cooldownUntil: number;
}

function createDefaultAiCadenceState(): AiCadenceState {
  return {
    phase: 'active',
    activeReplies: 0,
    wrapUpReplies: 0,
    busyStartedAt: 0,
    cooldownUntil: 0,
  };
}

function resolveEffectiveAiCadence(state: AiCadenceState, now: number): AiCadenceState {
  if (state.phase === 'cooldown' && state.cooldownUntil > 0 && now >= state.cooldownUntil) {
    return createDefaultAiCadenceState();
  }
  if (
    state.phase === 'wrapup' &&
    state.busyStartedAt > 0 &&
    now - state.busyStartedAt >= AI_COOLDOWN_MS
  ) {
    return createDefaultAiCadenceState();
  }
  return state;
}

function loadAiCadenceFromStorage(storageKey: string): AiCadenceState {
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return createDefaultAiCadenceState();
    const parsed = JSON.parse(raw) as Partial<AiCadenceState>;
    const phase =
      parsed.phase === 'wrapup' || parsed.phase === 'cooldown' ? parsed.phase : 'active';
    const loaded: AiCadenceState = {
      phase,
      activeReplies: Number.isFinite(parsed.activeReplies) ? Math.max(0, Number(parsed.activeReplies)) : 0,
      wrapUpReplies: Number.isFinite(parsed.wrapUpReplies) ? Math.max(0, Number(parsed.wrapUpReplies)) : 0,
      busyStartedAt: Number.isFinite(parsed.busyStartedAt) ? Math.max(0, Number(parsed.busyStartedAt)) : 0,
      cooldownUntil: Number.isFinite(parsed.cooldownUntil) ? Math.max(0, Number(parsed.cooldownUntil)) : 0,
    };
    return resolveEffectiveAiCadence(loaded, Date.now());
  } catch {
    return createDefaultAiCadenceState();
  }
}

function saveAiCadenceToStorage(storageKey: string, state: AiCadenceState): void {
  try {
    window.localStorage.setItem(storageKey, JSON.stringify(state));
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

function decideNextReplyStage(
  state: AiCadenceState,
  now: number,
): { allowed: boolean; stage: TumpaReplyStage } {
  const effective = resolveEffectiveAiCadence(state, now);
  if (effective.phase === 'cooldown') {
    return { allowed: false, stage: 'active' };
  }
  if (effective.phase === 'wrapup') {
    if (effective.wrapUpReplies === 0) return { allowed: true, stage: 'wrapup_1' };
    if (effective.wrapUpReplies === 1) return { allowed: true, stage: 'wrapup_2' };
    if (effective.wrapUpReplies === 2) return { allowed: true, stage: 'wrapup_3' };
    return { allowed: false, stage: 'wrapup_3' };
  }
  if (effective.activeReplies >= AI_ACTIVE_EXCHANGE_LIMIT - 1) {
    return { allowed: true, stage: 'busy_notice' };
  }
  return { allowed: true, stage: 'active' };
}

function advanceAiCadenceAfterReply(
  state: AiCadenceState,
  stage: TumpaReplyStage,
  now: number,
): AiCadenceState {
  const effective = resolveEffectiveAiCadence(state, now);
  if (stage === 'active') {
    return {
      ...effective,
      phase: 'active',
      activeReplies: effective.activeReplies + 1,
    };
  }
  if (stage === 'busy_notice') {
    return {
      phase: 'wrapup',
      activeReplies: AI_ACTIVE_EXCHANGE_LIMIT,
      wrapUpReplies: 0,
      busyStartedAt: now,
      cooldownUntil: 0,
    };
  }
  if (stage === 'wrapup_1') {
    return { ...effective, phase: 'wrapup', wrapUpReplies: 1 };
  }
  if (stage === 'wrapup_2') {
    return { ...effective, phase: 'wrapup', wrapUpReplies: 2 };
  }
  return {
    phase: 'cooldown',
    activeReplies: AI_ACTIVE_EXCHANGE_LIMIT,
    wrapUpReplies: 3,
    busyStartedAt: effective.busyStartedAt || now,
    cooldownUntil: now + AI_COOLDOWN_MS,
  };
}

function getCategoryLabel(category: BroadcastCategory, lang: Language): string {
  if (lang === 'bn') {
    switch (category) {
      case 'urgent':
        return 'জরুরি নোটিশ';
      case 'offer':
        return 'বিশেষ অফার';
      case 'update':
        return 'গুরুত্বপূর্ণ আপডেট';
      default:
        return 'সবার জন্য ঘোষণা';
    }
  }
  switch (category) {
    case 'urgent':
      return 'Urgent Notice';
    case 'offer':
      return 'Special Offer';
    case 'update':
      return 'Page Update';
    default:
      return 'Announcement';
  }
}

export const ClientChatView: React.FC<ClientChatViewProps> = ({
  user,
  clientPhotoURL,
  onClientPhotoUpdated,
  settings,
  linksConfig,
  adminOnline,
  adminPresence,
  lang,
  onToggleLang,
  onSignOut,
  isAdminPreview = false,
  onExitAdminPreview,
}) => {
  const [thread, setThread] = useState<ChatThread | null>(null);
  const [threadExists, setThreadExists] = useState(false);
  const [userLinkState, setUserLinkState] = useState<UserLinkState | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [broadcasts, setBroadcasts] = useState<BroadcastMessage[]>([]);
  const [msgLimit, setMsgLimit] = useState(60);
  const [hasMoreMessages, setHasMoreMessages] = useState(false);
  const [loadingChat, setLoadingChat] = useState(true);

  const [activeTab, setActiveTab] = useState<'all' | 'media' | 'announcements'>('all');
  const [mobileShowSidebar, setMobileShowSidebar] = useState(false);
  const [photoModalOpen, setPhotoModalOpen] = useState(false);
  const [videoCallNotice, setVideoCallNotice] = useState(false);
  const [notifPermission, setNotifPermission] = useState<
    NotificationPermission | 'unsupported'
  >(() => (isNotificationSupported() ? Notification.permission : 'unsupported'));
  const [enablingNotif, setEnablingNotif] = useState(false);
  const [notifDismissed, setNotifDismissed] = useState(false);
  const [notifModalOpen, setNotifModalOpen] = useState(false);
  const [pushSynced, setPushSynced] = useState(false);
  const [incomingToast, setIncomingToast] = useState<string | null>(null);
  const [replyingTo, setReplyingTo] = useState<ReplyTarget | null>(null);
  const [highlightedMsgId, setHighlightedMsgId] = useState<string | null>(null);
  const [isAiTyping, setIsAiTyping] = useState(false);
  const [aiErrorNotice, setAiErrorNotice] = useState<string | null>(null);
  const [previewCooldownUntil, setPreviewCooldownUntil] = useState<number>(0);

  const scrollBottomRef = useRef<HTMLDivElement | null>(null);
  const highlightTimerRef = useRef<number | null>(null);
  const aiDebounceTimerRef = useRef<number | null>(null);
  const aiTypingDelayTimerRef = useRef<number | null>(null);
  const offlineReplyTimerRef = useRef<number | null>(null);
  const aiAbortRef = useRef<AbortController | null>(null);
  const aiRequestSeqRef = useRef(0);
  const latestAdminMsgIdRef = useRef<string>('initial');
  const lastAiContextRef = useRef<{
    history: Array<{ role: 'client' | 'assistant'; text: string; messageType: MessageType }>;
    shouldSendOfflineAutoReply: boolean;
    lastAdminId: string;
    replyStage: TumpaReplyStage;
  } | null>(null);
  const lastMarkedClientReadMsRef = useRef<number>(0);
  const markingClientReadRef = useRef(false);
  const lastCleanupRunRef = useRef<number>(0);
  const prevTotalCountRef = useRef(0);
  const initializedMessagesRef = useRef(false);
  const seenMessageIdsRef = useRef<Set<string>>(new Set());
  const initializedBroadcastsRef = useRef(false);
  const seenBroadcastIdsRef = useRef<Set<string>>(new Set());
  const activeTabRef = useRef(activeTab);
  const settingsRef = useRef(settings);
  const langRef = useRef(lang);
  const offlineAutoReplySentRef = useRef<string | null>(null);
  const offlineMarkerStorageKey = `bartaconnect_offline_reply_${user.uid}`;
  const aiCadenceStorageKey = `bartaconnect_ai_cadence_${user.uid}`;
  const aiCadenceRef = useRef<AiCadenceState>(createDefaultAiCadenceState());

  useEffect(() => {
    return () => {
      if (aiDebounceTimerRef.current) {
        window.clearTimeout(aiDebounceTimerRef.current);
      }
      if (aiTypingDelayTimerRef.current) {
        window.clearTimeout(aiTypingDelayTimerRef.current);
      }
      if (offlineReplyTimerRef.current) {
        window.clearTimeout(offlineReplyTimerRef.current);
      }
      aiAbortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    try {
      offlineAutoReplySentRef.current = window.localStorage.getItem(offlineMarkerStorageKey);
    } catch {
      offlineAutoReplySentRef.current = null;
    }
  }, [offlineMarkerStorageKey]);

  useEffect(() => {
    const loaded = loadAiCadenceFromStorage(aiCadenceStorageKey);
    aiCadenceRef.current = loaded;
    if (loaded.phase === 'cooldown' && loaded.cooldownUntil > Date.now()) {
      setPreviewCooldownUntil(loaded.cooldownUntil);
    } else {
      setPreviewCooldownUntil(0);
    }
  }, [aiCadenceStorageKey]);

  useEffect(() => {
    activeTabRef.current = activeTab;
  }, [activeTab]);

  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);

  useEffect(() => {
    langRef.current = lang;
  }, [lang]);

  // Clear single-shot offline auto-reply marker and cancel pending auto-reply if Admin replies manually
  useEffect(() => {
    let lastAdminId = 'initial';
    let lastAdminMsgMs = 0;
    for (let i = messages.length - 1; i >= 0; i -= 1) {
      if (messages[i].senderRole === 'admin') {
        lastAdminId = messages[i].id;
        lastAdminMsgMs = messages[i].createdAt ? messages[i].createdAt.toMillis() : 0;
        break;
      }
    }
    const prevAdminId = latestAdminMsgIdRef.current;
    const hasBusyOrCooldown =
      aiCadenceRef.current.phase !== 'active' &&
      (aiCadenceRef.current.busyStartedAt > 0 || aiCadenceRef.current.cooldownUntil > 0);
    const adminRepliedAfterBusy =
      lastAdminId !== 'initial' &&
      lastAdminMsgMs > 0 &&
      hasBusyOrCooldown &&
      lastAdminMsgMs >= aiCadenceRef.current.busyStartedAt;

    if (prevAdminId !== lastAdminId) {
      latestAdminMsgIdRef.current = lastAdminId;
      if (lastAdminId !== 'initial') {
        aiRequestSeqRef.current += 1;
        if (aiDebounceTimerRef.current) {
          window.clearTimeout(aiDebounceTimerRef.current);
          aiDebounceTimerRef.current = null;
        }
        if (aiTypingDelayTimerRef.current) {
          window.clearTimeout(aiTypingDelayTimerRef.current);
          aiTypingDelayTimerRef.current = null;
        }
        if (offlineReplyTimerRef.current) {
          window.clearTimeout(offlineReplyTimerRef.current);
          offlineReplyTimerRef.current = null;
        }
        aiAbortRef.current?.abort();
        setIsAiTyping(false);

        if (prevAdminId !== 'initial' || adminRepliedAfterBusy) {
          const resetCadence = createDefaultAiCadenceState();
          aiCadenceRef.current = resetCadence;
          saveAiCadenceToStorage(aiCadenceStorageKey, resetCadence);
          setPreviewCooldownUntil(0);
        }
      }
    } else if (adminRepliedAfterBusy) {
      const resetCadence = createDefaultAiCadenceState();
      aiCadenceRef.current = resetCadence;
      saveAiCadenceToStorage(aiCadenceStorageKey, resetCadence);
      setPreviewCooldownUntil(0);
    }
    if (
      offlineAutoReplySentRef.current &&
      offlineAutoReplySentRef.current !== lastAdminId
    ) {
      offlineAutoReplySentRef.current = null;
      try {
        window.localStorage.removeItem(offlineMarkerStorageKey);
      } catch {
        // Ignore
      }
    }
  }, [messages, offlineMarkerStorageKey, aiCadenceStorageKey]);

  useEffect(() => {
    if (adminOnline && offlineAutoReplySentRef.current) {
      offlineAutoReplySentRef.current = null;
      try {
        window.localStorage.removeItem(offlineMarkerStorageKey);
      } catch {
        // Ignore
      }
    }
  }, [adminOnline, offlineMarkerStorageKey]);

  // Sync Web Push subscription automatically if notification permission was previously granted
  useEffect(() => {
    if (isAdminPreview) return;
    if (isNotificationSupported()) {
      const currentPerm = Notification.permission;
      setNotifPermission(currentPerm);
      if (currentPerm === 'default' && isStandalonePwa()) {
        const promptKey = `bartaconnect_pwa_notif_prompted_${user.uid}`;
        try {
          if (!window.sessionStorage.getItem(promptKey)) {
            window.sessionStorage.setItem(promptKey, '1');
            setNotifModalOpen(true);
          }
        } catch {
          setNotifModalOpen(true);
        }
      }
    }
    void syncExistingPushSubscription(user).then((ok) => setPushSynced(ok));
    return watchServiceWorkerControllerForPush(user);
  }, [user, isAdminPreview]);

  const handleEnableNotifications = async (): Promise<
    NotificationPermission | 'unsupported'
  > => {
    if (enablingNotif) return notifPermission;
    setEnablingNotif(true);
    try {
      const result = await enableAndSubscribePushNotifications(user);
      setNotifPermission(result);
      if (result === 'granted') {
        const synced = await syncExistingPushSubscription(user);
        setPushSynced(synced);
        void showLocalNotification({
          title: settings.pageName,
          body:
            lang === 'bn'
              ? 'নোটিফিকেশন চালু হয়েছে! নতুন মেসেজ আসলেই সাথে সাথে জানতে পারবেন।'
              : 'Notifications enabled! You will be alerted whenever a new message arrives.',
          tag: 'notif-enabled',
        });
      } else {
        setNotifModalOpen(true);
      }
      return result;
    } finally {
      setEnablingNotif(false);
    }
  };

  // 0. Real-time per-user rotating link cycle state
  useEffect(() => {
    if (isAdminPreview) {
      setUserLinkState(null);
      return;
    }
    const path = `linkStates/${user.uid}`;
    const unsub = onSnapshot(
      doc(db, 'linkStates', user.uid),
      (snap) => {
        if (snap.exists()) {
          setUserLinkState({ id: snap.id, ...(snap.data() as Omit<UserLinkState, 'id'>) });
        } else {
          setUserLinkState(null);
        }
      },
      (error) => {
        handleFirestoreError(error, OperationType.GET, path);
      },
    );
    return () => unsub();
  }, [user.uid, isAdminPreview]);

  // 1. Real-time thread header listener
  useEffect(() => {
    const threadPath = `threads/${user.uid}`;
    const unsub = onSnapshot(
      doc(db, 'threads', user.uid),
      (snap) => {
        if (snap.exists()) {
          setThreadExists(true);
          setThread({ id: snap.id, ...(snap.data() as Omit<ChatThread, 'id'>) });
        } else {
          setThreadExists(false);
          setThread(null);
        }
      },
      (error) => {
        handleFirestoreError(error, OperationType.GET, threadPath);
      },
    );
    return () => unsub();
  }, [user.uid]);

  // 2. Mark incoming admin messages as read only when client chat is actively visible
  useEffect(() => {
    const syncClientReadReceipt = () => {
      if (isAdminPreview || !thread || activeTab !== 'all') return;
      if (document.visibilityState !== 'visible') return;
      const lastMsgMs = thread.lastMessageAt ? thread.lastMessageAt.toMillis() : 0;
      const clientReadMs = thread.clientLastReadAt ? thread.clientLastReadAt.toMillis() : 0;
      const needsReadUpdate =
        thread.unreadByClient > 0 ||
        (thread.lastMessageSender === 'admin' && lastMsgMs > 0 && clientReadMs < lastMsgMs);

      if (!needsReadUpdate || markingClientReadRef.current) return;
      if (lastMsgMs > 0 && lastMarkedClientReadMsRef.current >= lastMsgMs && thread.unreadByClient === 0) {
        return;
      }

      markingClientReadRef.current = true;
      lastMarkedClientReadMsRef.current = Math.max(lastMsgMs, Date.now());
      void markThreadReadByClient(user.uid).finally(() => {
        markingClientReadRef.current = false;
      });
    };

    syncClientReadReceipt();
    document.addEventListener('visibilitychange', syncClientReadReceipt);
    window.addEventListener('focus', syncClientReadReceipt);
    return () => {
      document.removeEventListener('visibilitychange', syncClientReadReceipt);
      window.removeEventListener('focus', syncClientReadReceipt);
    };
  }, [thread, user.uid, isAdminPreview, activeTab]);

  // 3. Real-time private 1-to-1 messages listener (paginated)
  useEffect(() => {
    const path = `threads/${user.uid}/messages`;
    const q = query(
      collection(db, 'threads', user.uid, 'messages'),
      orderBy('createdAt', 'desc'),
      limit(msgLimit),
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs
          .map((d) => {
            const raw = d.data() as Partial<ChatMessage>;
            return {
              id: d.id,
              threadId: raw.threadId || user.uid,
              senderId: raw.senderId || '',
              senderRole: raw.senderRole || 'client',
              senderName: raw.senderName || 'User',
              messageType: raw.messageType || 'text',
              text: raw.text || '',
              mediaUrl: raw.mediaUrl || '',
              mediaMimeType: raw.mediaMimeType || '',
              ...(raw.replyToMessageId
                ? {
                    replyToMessageId: raw.replyToMessageId,
                    replyToSenderName: raw.replyToSenderName || 'User',
                    replyToSenderRole: raw.replyToSenderRole || 'client',
                    replyToText: raw.replyToText || '',
                    replyToMessageType: raw.replyToMessageType || 'text',
                  }
                : {}),
              createdAt: raw.createdAt as Timestamp,
            };
          })
          .reverse();
        setMessages(list);
        setHasMoreMessages(snap.docs.length >= msgLimit);
        setLoadingChat(false);

        if (!initializedMessagesRef.current) {
          list.forEach((m) => seenMessageIdsRef.current.add(m.id));
          initializedMessagesRef.current = true;
        } else if (!isAdminPreview) {
          const newlyArrived = list.filter((m) => !seenMessageIdsRef.current.has(m.id));
          newlyArrived.forEach((m) => {
            seenMessageIdsRef.current.add(m.id);
            const isRecent =
              !m.createdAt || Date.now() - m.createdAt.toMillis() < 120_000;
            if (!isRecent) return;
            if (m.senderRole === 'admin' || m.senderRole === 'system') {
              const currentLang = langRef.current;
              const preview =
                m.messageType === 'audio'
                  ? currentLang === 'bn'
                    ? 'নতুন ভয়েস মেসেজ পাঠিয়েছেন'
                    : 'Sent a voice message'
                  : m.messageType === 'image'
                    ? currentLang === 'bn'
                      ? 'নতুন ছবি পাঠিয়েছেন'
                      : 'Sent a photo'
                    : m.messageType === 'video'
                      ? currentLang === 'bn'
                        ? 'নতুন ভিডিও পাঠিয়েছেন'
                        : 'Sent a video'
                      : m.text || (currentLang === 'bn' ? 'নতুন মেসেজ' : 'New message');

              playMessageAlertTone();
              try {
                navigator.vibrate?.([160, 80, 160]);
              } catch {
                // Ignore unsupported vibrate
              }
              if (activeTabRef.current !== 'all') {
                setIncomingToast(preview);
              }
              const shouldNotify =
                document.visibilityState !== 'visible' ||
                !document.hasFocus() ||
                activeTabRef.current !== 'all';
              if (shouldNotify) {
                void showLocalNotification({
                  title: settingsRef.current.pageName,
                  body: preview,
                  tag: `thread-${user.uid}`,
                });
              }
            }
          });
        }
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, path);
      },
    );
    return () => unsub();
  }, [user.uid, msgLimit, isAdminPreview]);

  // 4. Real-time broadcasts listener (O(1) fan-out for 100k+ users)
  useEffect(() => {
    const path = 'broadcasts';
    const q = query(
      collection(db, 'broadcasts'),
      where('createdAt', '>=', Timestamp.fromMillis(0)),
      orderBy('createdAt', 'desc'),
      limit(25),
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs
          .map((d) => ({
            id: d.id,
            ...(d.data() as Omit<BroadcastMessage, 'id'>),
          }))
          .reverse();
        setBroadcasts(list);

        if (!initializedBroadcastsRef.current) {
          list.forEach((b) => seenBroadcastIdsRef.current.add(b.id));
          initializedBroadcastsRef.current = true;
        } else if (!isAdminPreview) {
          const newlyArrived = list.filter((b) => !seenBroadcastIdsRef.current.has(b.id));
          newlyArrived.forEach((b) => {
            seenBroadcastIdsRef.current.add(b.id);
            const isRecent =
              !b.createdAt || Date.now() - b.createdAt.toMillis() < 120_000;
            if (!isRecent) return;
            const shouldNotify =
              document.visibilityState !== 'visible' ||
              !document.hasFocus() ||
              activeTabRef.current === 'media';
            if (shouldNotify) {
              const currentLang = langRef.current;
              void showLocalNotification({
                title: b.title || settingsRef.current.pageName,
                body:
                  b.text ||
                  (currentLang === 'bn' ? 'নতুন ঘোষণা এসেছে' : 'New page announcement'),
                tag: `broadcast-${b.id}`,
              });
            }
          });
        }
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, path);
      },
    );
    return () => unsub();
  }, [isAdminPreview]);

  const mediaCount = useMemo(
    () =>
      messages.filter((m) => m.messageType === 'image' || m.messageType === 'video').length,
    [messages],
  );

  // Merge private 1-to-1 messages and page broadcasts chronologically
  const timeline = useMemo<TimelineItem[]>(() => {
    if (activeTab === 'announcements') {
      return broadcasts.map((b) => ({
        kind: 'broadcast',
        sortMs: b.createdAt ? b.createdAt.toMillis() : Date.now(),
        data: b,
      }));
    }

    const items: TimelineItem[] = [
      ...messages.map((m) => ({
        kind: 'message' as const,
        sortMs: m.createdAt ? m.createdAt.toMillis() : Date.now(),
        data: m,
      })),
      ...broadcasts.map((b) => ({
        kind: 'broadcast' as const,
        sortMs: b.createdAt ? b.createdAt.toMillis() : Date.now(),
        data: b,
      })),
    ];

    items.sort((a, b) => a.sortMs - b.sortMs);
    return items;
  }, [messages, broadcasts, activeTab]);

  // Scroll to bottom when new items arrive or typing indicator appears
  useEffect(() => {
    if (activeTab === 'all' && (timeline.length > prevTotalCountRef.current || isAiTyping)) {
      scrollBottomRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
    prevTotalCountRef.current = timeline.length;
  }, [timeline.length, activeTab, isAiTyping]);

  useEffect(() => {
    return () => {
      if (highlightTimerRef.current) {
        window.clearTimeout(highlightTimerRef.current);
      }
    };
  }, []);

  // Auto-erase messages older than 60 minutes while keeping the latest 4 messages
  useEffect(() => {
    if (isAdminPreview || !threadExists) return;
    if (!hasMoreMessages && messages.length <= KEEP_RECENT_MESSAGES) return;

    const runCleanup = () => {
      const now = Date.now();
      if (now - lastCleanupRunRef.current < 10_000) return;
      lastCleanupRunRef.current = now;
      void cleanupExpiredThreadMessages(user.uid);
    };

    const olderMessages =
      messages.length > KEEP_RECENT_MESSAGES
        ? messages.slice(0, messages.length - KEEP_RECENT_MESSAGES)
        : [];
    const cutoffMs = Date.now() - MESSAGE_RETENTION_MS;
    const hasImmediateExpired =
      hasMoreMessages ||
      olderMessages.some((m) => m.createdAt && m.createdAt.toMillis() <= cutoffMs);

    if (hasImmediateExpired) {
      runCleanup();
    }

    let nextExpiryMs: number | null = null;
    for (const m of olderMessages) {
      if (!m.createdAt) continue;
      const exp = m.createdAt.toMillis() + MESSAGE_RETENTION_MS;
      if (exp > Date.now() && (nextExpiryMs === null || exp < nextExpiryMs)) {
        nextExpiryMs = exp;
      }
    }

    const delayMs =
      nextExpiryMs !== null
        ? Math.max(1500, Math.min(nextExpiryMs - Date.now() + 1500, 3_600_000))
        : 60_000;
    const timer = window.setTimeout(runCleanup, delayMs);
    return () => window.clearTimeout(timer);
  }, [user.uid, isAdminPreview, threadExists, messages, hasMoreMessages]);

  const handleJumpToMessage = (messageId: string) => {
    const targetEl = document.getElementById(`msg-${messageId}`);
    if (!targetEl) return;
    targetEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setHighlightedMsgId(messageId);
    if (highlightTimerRef.current) {
      window.clearTimeout(highlightTimerRef.current);
    }
    highlightTimerRef.current = window.setTimeout(() => {
      setHighlightedMsgId((prev) => (prev === messageId ? null : prev));
    }, 1600);
  };

  const handleSelectReply = (m: ChatMessage) => {
    const senderLabel =
      m.senderRole === 'admin' || m.senderRole === 'system'
        ? settings.pageName
        : m.senderName || clientDisplayName;
    setReplyingTo({
      messageId: m.id,
      senderName: senderLabel,
      senderRole: m.senderRole,
      text: (m.text || '').slice(0, FIELD_LIMITS.REPLY_PREVIEW_MAX),
      messageType: m.messageType || 'text',
    });
  };

  const handleSendPayload = async (payload: {
    messageType: MessageType;
    text: string;
    mediaUrl?: string;
    mediaMimeType?: string;
    replyTo?: ReplyTarget | null;
  }) => {
    let lastAdminIndex = -1;
    let lastAdminId = 'initial';
    for (let i = messages.length - 1; i >= 0; i -= 1) {
      if (messages[i].senderRole === 'admin') {
        lastAdminIndex = i;
        lastAdminId = messages[i].id;
        break;
      }
    }

    const alreadySentOfflineSinceAdmin = messages
      .slice(lastAdminIndex + 1)
      .some((m) => m.senderRole === 'system' && m.text === settings.offlineAutoReply);

    let savedMarker = offlineAutoReplySentRef.current;
    if (!savedMarker) {
      try {
        savedMarker = window.localStorage.getItem(offlineMarkerStorageKey);
      } catch {
        savedMarker = null;
      }
    }
    const canSendOfflineFallbackOnce =
      !isAdminPreview &&
      !alreadySentOfflineSinceAdmin &&
      savedMarker !== lastAdminId &&
      Boolean(settings.offlineAutoReply.trim());
    const shouldSendOfflineAutoReply = !adminOnline && canSendOfflineFallbackOnce;

    await sendMessageAtomic({
      threadId: user.uid,
      sender: user,
      senderRole: 'client',
      text: payload.text,
      messageType: payload.messageType,
      mediaUrl: payload.mediaUrl,
      mediaMimeType: payload.mediaMimeType,
      replyTo: payload.replyTo ?? replyingTo,
      threadExists,
      senderPhotoOverride: clientPhotoURL,
    });
    setReplyingTo(null);
    setActiveTab('all');
    const messageSentAt = Date.now();
    const REPLY_TARGET_DELAY_MS = 15_000;
    const TYPING_START_DELAY_MS = 2_500;

    if (!isAdminPreview && linksConfig.enabled) {
      void recordClientMessageSentForLinkCycle(user.uid, userLinkState);
    }

    const waitAbortAware = (ms: number, signal: AbortSignal): Promise<boolean> => {
      if (ms <= 0) return Promise.resolve(!signal.aborted);
      if (signal.aborted) return Promise.resolve(false);
      return new Promise((resolve) => {
        const onAbort = () => {
          window.clearTimeout(timer);
          resolve(false);
        };
        const timer = window.setTimeout(() => {
          signal.removeEventListener('abort', onAbort);
          resolve(!signal.aborted);
        }, ms);
        signal.addEventListener('abort', onAbort, { once: true });
      });
    };

    const runAiPersonaReply = (params: {
      historySnapshot: Array<{
        role: 'client' | 'assistant';
        text: string;
        messageType: MessageType;
      }>;
      fallbackOffline: boolean;
      fallbackAdminId: string;
      replyStage: TumpaReplyStage;
      debounceMs: number;
    }) => {
      if (aiDebounceTimerRef.current) {
        window.clearTimeout(aiDebounceTimerRef.current);
      }
      if (aiTypingDelayTimerRef.current) {
        window.clearTimeout(aiTypingDelayTimerRef.current);
      }
      if (offlineReplyTimerRef.current) {
        window.clearTimeout(offlineReplyTimerRef.current);
      }
      aiAbortRef.current?.abort();

      const seq = aiRequestSeqRef.current + 1;
      aiRequestSeqRef.current = seq;
      setIsAiTyping(false);
      setAiErrorNotice(null);
      lastAiContextRef.current = {
        history: params.historySnapshot,
        shouldSendOfflineAutoReply: params.fallbackOffline,
        lastAdminId: params.fallbackAdminId,
        replyStage: params.replyStage,
      };

      const controller = new AbortController();
      aiAbortRef.current = controller;

      aiTypingDelayTimerRef.current = window.setTimeout(() => {
        if (!controller.signal.aborted && aiRequestSeqRef.current === seq) {
          setIsAiTyping(true);
        }
      }, TYPING_START_DELAY_MS);

      const execute = () => {
        if (controller.signal.aborted || aiRequestSeqRef.current !== seq) return;

        void (async () => {
          try {
            let aiResult = await requestAiPersonaReply({
              user,
              threadId: user.uid,
              clientName: clientDisplayName,
              messages: params.historySnapshot,
              customPersonaNotes: settingsRef.current.aiPersonaNotes,
              replyStage: params.replyStage,
              signal: controller.signal,
            });

            if (controller.signal.aborted || aiResult.aborted || aiRequestSeqRef.current !== seq) {
              return;
            }

            // Automatic single transient retry if backend exists but returned a temporary failure
            if (!aiResult.replyText && !aiResult.noBackend) {
              const canRetry = await waitAbortAware(1200, controller.signal);
              if (!canRetry || controller.signal.aborted || aiRequestSeqRef.current !== seq) {
                return;
              }
              aiResult = await requestAiPersonaReply({
                user,
                threadId: user.uid,
                clientName: clientDisplayName,
                messages: params.historySnapshot,
                customPersonaNotes: settingsRef.current.aiPersonaNotes,
                replyStage: params.replyStage,
                signal: controller.signal,
              });
              if (controller.signal.aborted || aiResult.aborted || aiRequestSeqRef.current !== seq) {
                return;
              }
            }

            if (aiResult.replyText) {
              if (aiTypingDelayTimerRef.current) {
                window.clearTimeout(aiTypingDelayTimerRef.current);
                aiTypingDelayTimerRef.current = null;
              }
              setIsAiTyping(true);

              const remainingMs = Math.max(
                0,
                messageSentAt + REPLY_TARGET_DELAY_MS - Date.now(),
              );
              const stillActive = await waitAbortAware(remainingMs, controller.signal);
              if (
                !stillActive ||
                controller.signal.aborted ||
                aiRequestSeqRef.current !== seq ||
                latestAdminMsgIdRef.current !== params.fallbackAdminId
              ) {
                return;
              }

              await sendMessageAtomic({
                threadId: user.uid,
                sender: user,
                senderRole: 'system',
                text: aiResult.replyText,
                messageType: 'text',
                threadExists: true,
                senderPhotoOverride: clientPhotoURL,
                senderNameOverride: settingsRef.current.pageName,
              });
              const updatedCadence = advanceAiCadenceAfterReply(
                aiCadenceRef.current,
                params.replyStage,
                Date.now(),
              );
              aiCadenceRef.current = updatedCadence;
              saveAiCadenceToStorage(aiCadenceStorageKey, updatedCadence);
              setPreviewCooldownUntil(
                updatedCadence.phase === 'cooldown' ? updatedCadence.cooldownUntil : 0,
              );
              setAiErrorNotice(null);
              lastAiContextRef.current = null;
              return;
            }

            if (aiResult.error) {
              if (isAdminPreview) {
                setAiErrorNotice(aiResult.error);
              } else {
                console.warn('Auto-reply unavailable:', aiResult.error);
              }
            }

            if (
              params.fallbackOffline ||
              (!isAdminPreview && canSendOfflineFallbackOnce) ||
              (aiResult.noBackend && canSendOfflineFallbackOnce)
            ) {
              const remainingMs = Math.max(
                0,
                messageSentAt + REPLY_TARGET_DELAY_MS - Date.now(),
              );
              const stillActive = await waitAbortAware(remainingMs, controller.signal);
              if (
                !stillActive ||
                controller.signal.aborted ||
                aiRequestSeqRef.current !== seq ||
                latestAdminMsgIdRef.current !== params.fallbackAdminId
              ) {
                return;
              }
              offlineAutoReplySentRef.current = params.fallbackAdminId;
              try {
                window.localStorage.setItem(offlineMarkerStorageKey, params.fallbackAdminId);
              } catch {
                // Ignore
              }
              await sendOfflineAutoReplyIfPossible({
                user,
                settings: settingsRef.current,
                clientPhotoURL,
              });
            }
          } catch (err) {
            if (!controller.signal.aborted && aiRequestSeqRef.current === seq) {
              const msg =
                err instanceof Error && err.message
                  ? err.message
                  : 'Could not deliver AI reply.';
              if (isAdminPreview) {
                setAiErrorNotice(msg);
              } else {
                console.warn('Auto-reply delivery error:', msg);
              }
            }
          } finally {
            if (aiTypingDelayTimerRef.current) {
              window.clearTimeout(aiTypingDelayTimerRef.current);
              aiTypingDelayTimerRef.current = null;
            }
            if (aiRequestSeqRef.current === seq) {
              setIsAiTyping(false);
            }
          }
        })();
      };

      if (params.debounceMs > 0) {
        aiDebounceTimerRef.current = window.setTimeout(execute, params.debounceMs);
      } else {
        execute();
      }
    };

    const aiMode = settings.aiMode ?? 'always';
    const shouldUseAiReply =
      settings.aiEnabled !== false &&
      aiMode !== 'off' &&
      (aiMode === 'always' || !adminOnline);

    if (shouldUseAiReply) {
      const nowMs = Date.now();
      const effectiveCadence = resolveEffectiveAiCadence(aiCadenceRef.current, nowMs);
      aiCadenceRef.current = effectiveCadence;
      saveAiCadenceToStorage(aiCadenceStorageKey, effectiveCadence);

      const cadenceDecision = decideNextReplyStage(effectiveCadence, nowMs);
      const effectiveReply = payload.replyTo ?? replyingTo;
      const formatWithReply = (text: string, replyQuote?: string) =>
        replyQuote && replyQuote.trim()
          ? `[রিপ্লাই করছে "${replyQuote.trim().slice(0, 140)}" এর উত্তরে]: ${text}`
          : text;

      const historySnapshot: Array<{
        role: 'client' | 'assistant';
        text: string;
        messageType: MessageType;
      }> = [
        ...messages.slice(-13).map((m) => ({
          role: (m.senderRole === 'client' ? 'client' : 'assistant') as 'client' | 'assistant',
          text: formatWithReply(m.text, m.replyToText),
          messageType: m.messageType || 'text',
        })),
        {
          role: 'client',
          text: formatWithReply(payload.text, effectiveReply?.text),
          messageType: payload.messageType,
        },
      ];

      if (!cadenceDecision.allowed) {
        setIsAiTyping(false);
        setAiErrorNotice(null);
        if (isAdminPreview) {
          setPreviewCooldownUntil(effectiveCadence.cooldownUntil || nowMs + AI_COOLDOWN_MS);
          lastAiContextRef.current = {
            history: historySnapshot,
            shouldSendOfflineAutoReply: shouldSendOfflineAutoReply,
            lastAdminId,
            replyStage: 'active',
          };
        }
        return;
      }
      setPreviewCooldownUntil(0);

      runAiPersonaReply({
        historySnapshot,
        fallbackOffline: shouldSendOfflineAutoReply,
        fallbackAdminId: lastAdminId,
        replyStage: cadenceDecision.stage,
        debounceMs: 600,
      });
      return;
    }

    setIsAiTyping(false);
    setAiErrorNotice(null);

    // Fallback: send static offline auto-reply after 15 seconds ONCE per offline stretch when AI is off
    if (shouldSendOfflineAutoReply) {
      if (offlineReplyTimerRef.current) {
        window.clearTimeout(offlineReplyTimerRef.current);
      }
      const baselineAdminId = lastAdminId;
      offlineReplyTimerRef.current = window.setTimeout(() => {
        offlineReplyTimerRef.current = null;
        if (latestAdminMsgIdRef.current !== baselineAdminId) return;
        offlineAutoReplySentRef.current = baselineAdminId;
        try {
          window.localStorage.setItem(offlineMarkerStorageKey, baselineAdminId);
        } catch {
          // Ignore
        }
        void sendOfflineAutoReplyIfPossible({
          user,
          settings: settingsRef.current,
          clientPhotoURL,
        });
      }, REPLY_TARGET_DELAY_MS);
    }
  };

  const handleRetryAiReply = () => {
    const saved = lastAiContextRef.current;
    if (!saved || saved.history.length === 0) {
      setAiErrorNotice(null);
      return;
    }

    if (aiDebounceTimerRef.current) {
      window.clearTimeout(aiDebounceTimerRef.current);
    }
    if (aiTypingDelayTimerRef.current) {
      window.clearTimeout(aiTypingDelayTimerRef.current);
    }
    aiAbortRef.current?.abort();

    const seq = aiRequestSeqRef.current + 1;
    aiRequestSeqRef.current = seq;
    const controller = new AbortController();
    aiAbortRef.current = controller;
    setAiErrorNotice(null);
    setIsAiTyping(true);

    void (async () => {
      try {
        const aiResult = await requestAiPersonaReply({
          user,
          threadId: user.uid,
          clientName: clientDisplayName,
          messages: saved.history,
          customPersonaNotes: settingsRef.current.aiPersonaNotes,
          replyStage: saved.replyStage,
          signal: controller.signal,
        });
        if (controller.signal.aborted || aiResult.aborted || aiRequestSeqRef.current !== seq) {
          return;
        }
        if (aiResult.replyText) {
          await sendMessageAtomic({
            threadId: user.uid,
            sender: user,
            senderRole: 'system',
            text: aiResult.replyText,
            messageType: 'text',
            threadExists: true,
            senderPhotoOverride: clientPhotoURL,
            senderNameOverride: settingsRef.current.pageName,
          });
          const updatedCadence = advanceAiCadenceAfterReply(
            aiCadenceRef.current,
            saved.replyStage,
            Date.now(),
          );
          aiCadenceRef.current = updatedCadence;
          saveAiCadenceToStorage(aiCadenceStorageKey, updatedCadence);
          setAiErrorNotice(null);
          lastAiContextRef.current = null;
        } else if (aiResult.error) {
          setAiErrorNotice(aiResult.error);
        }
      } catch (err) {
        if (!controller.signal.aborted && aiRequestSeqRef.current === seq) {
          const msg =
            err instanceof Error && err.message ? err.message : 'Could not deliver AI reply.';
          setAiErrorNotice(msg);
        }
      } finally {
        if (aiRequestSeqRef.current === seq) {
          setIsAiTyping(false);
        }
      }
    })();
  };

  const handleResetPreviewCooldown = () => {
    const resetCadence = createDefaultAiCadenceState();
    aiCadenceRef.current = resetCadence;
    saveAiCadenceToStorage(aiCadenceStorageKey, resetCadence);
    setPreviewCooldownUntil(0);
    if (lastAiContextRef.current && lastAiContextRef.current.history.length > 0) {
      lastAiContextRef.current.replyStage = 'active';
      handleRetryAiReply();
    }
  };

  const activeRotatingLink = useMemo(
    () =>
      resolveActiveLinkForUser({
        userId: user.uid,
        links: linksConfig.links,
        assignedFirstLink: userLinkState?.assignedFirstLink,
        cycleCount: userLinkState?.cycleCount ?? 0,
      }),
    [user.uid, linksConfig.links, userLinkState?.assignedFirstLink, userLinkState?.cycleCount],
  );

  const messagesSentInCycle = userLinkState?.messagesSinceLink ?? 0;
  const isSponsoredGateActive = Boolean(
    !isAdminPreview &&
      linksConfig.enabled &&
      activeRotatingLink &&
      messagesSentInCycle >= linksConfig.messagesBeforeLink,
  );

  const handleSaveClientPhoto = async (newPhotoURL: string) => {
    await updateUserProfilePhoto({
      user,
      photoURL: newPhotoURL,
      isAdminUser: false,
      currentSettings: settings,
    });
    onClientPhotoUpdated(newPhotoURL);
  };

  const clientDisplayName =
    thread?.clientName ||
    user.displayName ||
    (isSyntheticPhoneEmail(user.email)
      ? extractPhoneFromSyntheticEmail(user.email)
      : user.email?.split('@')[0]) ||
    'Client';

  const clientContactLabel = formatClientContactLabel({
    email: user.email,
    phone: thread?.clientPhone,
    address: thread?.clientAddress,
  });

  const hasSavedGreetingInMessages = messages.some(
    (m) => m.senderRole === 'system' && m.text === settings.greetingMessage,
  );

  const { lastClientMsgId, lastSeenClientMsgId } = useMemo(() => {
    let lastId: string | null = null;
    let lastSeenId: string | null = null;
    const adminReadMs = thread?.adminLastReadAt ? thread.adminLastReadAt.toMillis() : null;
    let seenNonGreetingReplyAfterIndex = -1;
    for (let i = messages.length - 1; i >= 0; i -= 1) {
      const m = messages[i];
      if (
        m.senderRole === 'admin' ||
        (m.senderRole === 'system' && m.text !== settings.greetingMessage)
      ) {
        seenNonGreetingReplyAfterIndex = i;
        break;
      }
    }
    for (let i = 0; i < messages.length; i += 1) {
      const m = messages[i];
      if (m.senderRole !== 'client') continue;
      lastId = m.id;
      const repliedAfterClient = i < seenNonGreetingReplyAfterIndex;
      const isSeen = Boolean(
        repliedAfterClient ||
          (m.createdAt &&
            thread &&
            (adminReadMs !== null
              ? m.createdAt.toMillis() <= adminReadMs
              : thread.unreadByAdmin === 0)),
      );
      if (isSeen) {
        lastSeenId = m.id;
      }
    }
    return { lastClientMsgId: lastId, lastSeenClientMsgId: lastSeenId };
  }, [messages, thread, settings.greetingMessage]);

  const isPersonaActiveNow =
    settings.aiEnabled !== false &&
    (settings.aiMode === 'always' ||
      (settings.aiMode === 'offline_only' && !adminOnline));

  const adminStatusLabel = isAiTyping
    ? lang === 'bn'
      ? 'লিখছেন...'
      : 'Typing...'
    : adminOnline || isPersonaActiveNow
      ? lang === 'bn'
        ? 'এখন অনলাইনে আছেন'
        : 'Active now'
      : adminPresence?.lastSeenAt
        ? lang === 'bn'
          ? `অফলাইন · শেষ দেখা ${formatRelativeTime(adminPresence.lastSeenAt, lang)} আগে`
          : `Offline · Last seen ${formatRelativeTime(adminPresence.lastSeenAt, lang)} ago`
        : lang === 'bn'
          ? 'অফলাইন · মেসেজ রেখে যান'
          : 'Offline · Leave a message';

  return (
    <div className="h-[100dvh] w-full bg-slate-100 flex flex-col overflow-hidden">
      {/* Desktop Workspace Top Bar (consolidated into chat header on mobile to save vertical space) */}
      <header className="hidden md:flex h-14 bg-white border-b border-slate-200 px-6 items-center justify-between gap-6 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <span className="text-base font-bold text-slate-900 tracking-tight whitespace-nowrap shrink-0 font-display">
            {settings.pageName}
          </span>
        </div>

        <div className="flex items-center gap-4 text-xs text-slate-500">
          <span className="flex items-center gap-1.5 whitespace-nowrap shrink-0">
            <Lock className="w-3.5 h-3.5 text-slate-400" />
            {lang === 'bn' ? 'ব্যক্তিগত মেসেঞ্জার চ্যাট' : 'Private Messenger Chat'}
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {isAdminPreview && onExitAdminPreview && (
            <button
              type="button"
              onClick={onExitAdminPreview}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Shield className="w-3.5 h-3.5" />
              <span>{lang === 'bn' ? 'অ্যাডমিন প্যানেলে ফিরুন' : 'Back to Admin'}</span>
            </button>
          )}
          <PWAInstallButton lang={lang} variant="compact" />
          <button
            type="button"
            onClick={onToggleLang}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Globe className="w-3.5 h-3.5" />
            <span>{lang === 'bn' ? 'EN' : 'বাংলা'}</span>
          </button>
          <button
            type="button"
            onClick={onSignOut}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>{lang === 'bn' ? 'লগআউট' : 'Sign Out'}</span>
          </button>
        </div>
      </header>

      {/* Messenger Split Container */}
      <div className="flex-1 flex min-h-0 max-w-6xl w-full mx-auto bg-white lg:my-4 lg:rounded-2xl lg:border lg:border-rose-100 lg:shadow-sm overflow-hidden">
        {/* Left Sidebar */}
        <aside
          className={`${
            mobileShowSidebar ? 'flex' : 'hidden'
          } md:flex flex-col min-h-0 w-full md:w-80 border-r border-slate-200 bg-white shrink-0`}
        >
          <div className="p-4 border-b border-slate-200">
            <h1 className="text-base font-bold text-slate-900">
              {lang === 'bn' ? 'একান্ত চ্যাট' : 'Messages'}
            </h1>
            <p className="text-xs text-rose-600/90 mt-0.5">
              {lang === 'bn'
                ? 'একান্ত ব্যক্তিগত রোমান্টিক কথোপকথন'
                : 'Private 1-on-1 conversation'}
            </p>

            {/* 3-Tab Segmented Navigation: Chat | Pics & Videos | Updates */}
            <div className="mt-3 grid grid-cols-3 gap-1 p-1 bg-rose-50/70 rounded-lg">
              <button
                type="button"
                onClick={() => {
                  setActiveTab('all');
                  setMobileShowSidebar(false);
                }}
                className={`px-2 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  activeTab === 'all'
                    ? 'bg-white text-rose-700 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {lang === 'bn' ? 'চ্যাট' : 'Chat'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setActiveTab('media');
                  setMobileShowSidebar(false);
                }}
                className={`px-2 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  activeTab === 'media'
                    ? 'bg-white text-rose-700 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {lang === 'bn' ? `ছবি/ভিডিও (${mediaCount})` : `Media (${mediaCount})`}
              </button>
              <button
                type="button"
                onClick={() => {
                  setActiveTab('announcements');
                  setMobileShowSidebar(false);
                }}
                className={`px-2 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  activeTab === 'announcements'
                    ? 'bg-white text-rose-700 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {lang === 'bn'
                  ? `বার্তা (${broadcasts.length})`
                  : `Notes (${broadcasts.length})`}
              </button>
            </div>
          </div>

          {/* Single Contact Row */}
          <div className="flex-1 overflow-y-auto p-2 space-y-1">
            <button
              type="button"
              onClick={() => {
                setActiveTab('all');
                setMobileShowSidebar(false);
              }}
              className={`w-full flex items-center gap-3 p-3 rounded-xl text-left transition-colors cursor-pointer ${
                activeTab === 'all' ? 'bg-rose-50/90 border border-rose-100' : 'hover:bg-slate-50'
              }`}
            >
              <Avatar src={settings.adminAvatarURL} name={settings.pageName} size="lg" />
              <div className="flex-1 min-w-0">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-sm font-semibold text-slate-900 truncate">
                    {settings.pageName}
                  </p>
                  <span className="text-[11px] text-slate-400 tabular-nums shrink-0">
                    {thread?.lastMessageAt ? formatRelativeTime(thread.lastMessageAt, lang) : ''}
                  </span>
                </div>
                <p className="text-xs text-slate-500 truncate mt-0.5 flex items-center gap-1.5">
                  <span
                    aria-hidden="true"
                    className={`inline-block w-2 h-2 rounded-full shrink-0 ${
                      adminOnline || isPersonaActiveNow ? 'bg-emerald-500' : 'bg-slate-400'
                    }`}
                  />
                  <span className="truncate">
                    {isAiTyping
                      ? lang === 'bn'
                        ? 'লিখছেন...'
                        : 'Typing...'
                      : adminOnline || isPersonaActiveNow
                        ? lang === 'bn'
                          ? 'অনলাইন'
                          : 'Active now'
                        : lang === 'bn'
                          ? 'অফলাইন'
                          : 'Offline'}
                  </span>
                </p>
              </div>
            </button>

            {broadcasts.length > 0 && (
              <div className="pt-4 px-2">
                <p className="text-xs font-semibold text-slate-500 mb-2">
                  {lang === 'bn' ? 'সর্বশেষ পেজ ঘোষণা' : 'Latest Page Announcements'}
                </p>
                <div className="space-y-1.5">
                  {broadcasts
                    .slice(-3)
                    .reverse()
                    .map((b) => (
                      <button
                        key={b.id}
                        type="button"
                        onClick={() => {
                          setActiveTab('announcements');
                          setMobileShowSidebar(false);
                        }}
                        className="w-full text-left p-2.5 rounded-xl border border-slate-200/80 hover:bg-slate-50 transition-colors cursor-pointer"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-slate-800 truncate">
                            {b.title}
                          </span>
                          <span className="text-[11px] text-slate-400 tabular-nums shrink-0">
                            {formatRelativeTime(b.createdAt, lang)}
                          </span>
                        </div>
                        <p className="text-xs text-slate-500 truncate mt-0.5">{b.text}</p>
                      </button>
                    ))}
                </div>
              </div>
            )}
          </div>

          {/* Client User Footer with Change Profile Picture Option */}
          <div className="p-3.5 border-t border-slate-200 bg-slate-50/70 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <Avatar src={clientPhotoURL} name={clientDisplayName} size="sm" />
              <div className="min-w-0">
                <p className="text-xs font-semibold text-slate-900 truncate">
                  {clientDisplayName}
                </p>
                <p className="text-[11px] text-slate-500 truncate">{clientContactLabel}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setPhotoModalOpen(true)}
              title={lang === 'bn' ? 'প্রোফাইল ছবি পরিবর্তন করুন' : 'Change profile photo'}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-lg shrink-0 cursor-pointer"
            >
              <Camera className="w-3.5 h-3.5" />
              <span>{lang === 'bn' ? 'ছবি' : 'Photo'}</span>
            </button>
          </div>
        </aside>

        {/* Right Chat Window */}
        <section
          className={`${
            mobileShowSidebar ? 'hidden' : 'flex'
          } md:flex flex-1 flex-col min-w-0 min-h-0 bg-white`}
        >
          {/* Chat Thread Header (Compact single header on mobile, spacious on desktop) */}
          <div className="px-3 md:px-6 py-2 md:py-3.5 border-b border-slate-200 flex items-center justify-between gap-2 md:gap-4 bg-white shrink-0 pt-safe">
            <div className="flex items-center gap-2.5 md:gap-3 min-w-0">
              {isAdminPreview && onExitAdminPreview && (
                <button
                  type="button"
                  onClick={onExitAdminPreview}
                  aria-label={lang === 'bn' ? 'অ্যাডমিন প্যানেলে ফিরুন' : 'Back to Admin'}
                  className="md:hidden min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center text-blue-700 bg-blue-50 cursor-pointer shrink-0"
                >
                  <ArrowLeft className="w-5 h-5" />
                </button>
              )}
              <Avatar src={settings.adminAvatarURL} name={settings.pageName} size="md" />
              <div className="min-w-0">
                <h2 className="text-sm font-bold text-slate-900 truncate">{settings.pageName}</h2>
                <p className="text-xs text-slate-500 truncate flex items-center gap-1.5">
                  <span
                    aria-hidden="true"
                    className={`inline-block w-2 h-2 rounded-full shrink-0 ${
                      adminOnline || isPersonaActiveNow ? 'bg-emerald-500' : 'bg-slate-400'
                    }`}
                  />
                  <span className="truncate">
                    {activeTab === 'media'
                      ? lang === 'bn'
                        ? 'ছবি ও ভিডিও সেকশন'
                        : 'Photos & Videos'
                      : activeTab === 'announcements'
                        ? lang === 'bn'
                          ? 'পেজ ঘোষণা'
                          : 'Announcements'
                        : adminStatusLabel}
                  </span>
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1 sm:gap-2 shrink-0">
              {/* Desktop Toggle Pics & Videos Section */}
              <button
                type="button"
                onClick={() =>
                  setActiveTab((prev) => (prev === 'media' ? 'all' : 'media'))
                }
                className={`hidden md:inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  activeTab === 'media'
                    ? 'bg-blue-600 text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                <ImageIcon className="w-3.5 h-3.5" />
                <span>
                  {lang === 'bn' ? `ছবি ও ভিডিও (${mediaCount})` : `Pics & Videos (${mediaCount})`}
                </span>
              </button>

              {/* Mobile PWA Install Button (hidden automatically once installed) */}
              <div className="md:hidden">
                <PWAInstallButton lang={lang} variant="compact" />
              </div>

              {/* Mobile / Desktop Notification Bell Trigger */}
              {!isAdminPreview && notifPermission !== 'unsupported' && (
                <button
                  type="button"
                  onClick={() => {
                    if (notifPermission === 'denied' || notifPermission === 'granted') {
                      setNotifDismissed(false);
                      setNotifModalOpen(true);
                    } else {
                      void handleEnableNotifications();
                    }
                  }}
                  disabled={enablingNotif}
                  aria-label={
                    lang === 'bn' ? 'নোটিফিকেশন স্ট্যাটাস' : 'Notification settings'
                  }
                  title={
                    notifPermission === 'denied'
                      ? lang === 'bn'
                        ? 'ব্রাউজার সেটিংস থেকে নোটিফিকেশন অনুমতি দিন'
                        : 'Notifications blocked in browser settings'
                      : notifPermission === 'granted'
                        ? lang === 'bn'
                          ? 'নোটিফিকেশন চালু আছে (টেস্ট/সিঙ্ক করুন)'
                          : 'Notifications enabled (Test / Sync)'
                        : lang === 'bn'
                          ? 'নোটিফিকেশন চালু করুন'
                          : 'Enable notifications'
                  }
                  className={`min-w-[44px] min-h-[44px] md:min-h-0 md:min-w-0 inline-flex items-center justify-center gap-1.5 md:px-2.5 md:py-1.5 text-xs font-medium rounded-xl md:rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    notifPermission === 'granted'
                      ? 'text-emerald-700 bg-emerald-50 hover:bg-emerald-100'
                      : 'text-blue-700 bg-blue-50 hover:bg-blue-100'
                  }`}
                >
                  {notifPermission === 'denied' ? (
                    <BellOff className="w-4 h-4 md:w-3.5 md:h-3.5 text-amber-600" />
                  ) : (
                    <Bell className="w-4 h-4 md:w-3.5 md:h-3.5" />
                  )}
                  <span className="hidden lg:inline">
                    {notifPermission === 'denied'
                      ? lang === 'bn'
                        ? 'ব্লক করা'
                        : 'Blocked'
                      : notifPermission === 'granted'
                        ? lang === 'bn'
                          ? 'অ্যালার্ট চালু'
                          : 'Alerts On'
                        : lang === 'bn'
                          ? 'চালু করুন'
                          : 'Turn On'}
                  </span>
                </button>
              )}

              {/* Mobile Profile Pic Button (44px hitbox) */}
              <button
                type="button"
                onClick={() => setPhotoModalOpen(true)}
                aria-label={lang === 'bn' ? 'প্রোফাইল ছবি পরিবর্তন' : 'Change profile photo'}
                className="md:hidden min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center text-slate-600 hover:bg-slate-100 active:scale-95 cursor-pointer"
              >
                <Camera className="w-4 h-4" />
              </button>

              {/* Locked / Off Video Call Option */}
              <button
                type="button"
                onClick={() => setVideoCallNotice((prev) => !prev)}
                title={
                  lang === 'bn'
                    ? 'ভিডিও কল (বর্তমানে লক / বন্ধ)'
                    : 'Video Call (Currently Locked / Off)'
                }
                aria-label={lang === 'bn' ? 'ভিডিও কল (লক করা)' : 'Video Call (Locked)'}
                className="min-w-[44px] min-h-[44px] md:min-h-0 md:min-w-0 inline-flex items-center justify-center gap-1 md:px-3 md:py-1.5 text-xs font-medium text-slate-500 md:bg-slate-100 hover:bg-slate-100 md:hover:bg-slate-200/80 rounded-xl md:rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Video className="w-4 h-4 md:w-3.5 md:h-3.5 text-slate-400" />
                <Lock className="w-3 h-3 text-slate-500" />
                <span className="hidden lg:inline">
                  {lang === 'bn' ? 'ভিডিও কল (লক)' : 'Video Call (Off)'}
                </span>
              </button>

              {/* Mobile Language + Sign Out */}
              <button
                type="button"
                onClick={onToggleLang}
                aria-label="Toggle language"
                className="md:hidden min-w-[44px] min-h-[44px] px-2 rounded-xl flex items-center justify-center text-xs font-semibold text-slate-600 hover:bg-slate-100 cursor-pointer"
              >
                {lang === 'bn' ? 'EN' : 'বাং'}
              </button>
              <button
                type="button"
                onClick={onSignOut}
                aria-label={lang === 'bn' ? 'লগআউট' : 'Sign Out'}
                className="md:hidden min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center text-slate-600 hover:bg-slate-100 cursor-pointer"
              >
                <LogOut className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Mobile 1-Tap Segmented Tab Bar */}
          <div className="md:hidden px-3 py-1.5 bg-slate-50 border-b border-slate-200 grid grid-cols-3 gap-1 shrink-0">
            <button
              type="button"
              onClick={() => setActiveTab('all')}
              className={`min-h-[34px] px-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                activeTab === 'all'
                  ? 'bg-white text-blue-700 shadow-xs'
                  : 'text-slate-600'
              }`}
            >
              {lang === 'bn' ? 'সরাসরি চ্যাট' : 'Chat'}
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('media')}
              className={`min-h-[34px] px-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                activeTab === 'media'
                  ? 'bg-white text-blue-700 shadow-xs'
                  : 'text-slate-600'
              }`}
            >
              {lang === 'bn' ? `ছবি/ভিডিও (${mediaCount})` : `Media (${mediaCount})`}
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('announcements')}
              className={`min-h-[34px] px-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                activeTab === 'announcements'
                  ? 'bg-white text-blue-700 shadow-xs'
                  : 'text-slate-600'
              }`}
            >
              {lang === 'bn'
                ? `ঘোষণা (${broadcasts.length})`
                : `News (${broadcasts.length})`}
            </button>
          </div>

          {/* 1-Tap Mobile Notification Opt-In Banner */}
          {!isAdminPreview &&
            !notifDismissed &&
            (notifPermission === 'default' || notifPermission === 'denied') && (
              <div className="px-3 sm:px-6 py-2 bg-blue-50/90 border-b border-blue-200 flex items-center justify-between gap-2 text-xs shrink-0">
                <div className="flex items-center gap-2 min-w-0 text-blue-950">
                  {notifPermission === 'denied' ? (
                    <BellOff className="w-4 h-4 text-amber-600 shrink-0" />
                  ) : (
                    <Bell className="w-4 h-4 text-blue-600 shrink-0" />
                  )}
                  <span className="truncate sm:whitespace-normal font-medium">
                    {notifPermission === 'denied'
                      ? lang === 'bn'
                        ? 'নোটিফিকেশন বন্ধ করা আছে — মেসেজ অ্যালার্ট পেতে ব্রাউজার সেটিংস থেকে অনুমতি দিন।'
                        : 'Notifications are blocked — allow notifications in browser site settings for reply alerts.'
                      : lang === 'bn'
                        ? 'মেসেজ আসলেই মোবাইলে সাথে সাথে নোটিফিকেশন পেতে চালু করুন'
                        : 'Turn on mobile notifications to get instant reply alerts'}
                  </span>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {notifPermission === 'default' ? (
                    <button
                      type="button"
                      onClick={() => void handleEnableNotifications()}
                      disabled={enablingNotif}
                      className="min-h-[34px] px-3 py-1 bg-blue-600 hover:bg-blue-700 text-white font-semibold rounded-lg transition-colors whitespace-nowrap cursor-pointer disabled:opacity-60"
                    >
                      {enablingNotif
                        ? lang === 'bn'
                          ? 'চালু হচ্ছে...'
                          : 'Enabling...'
                        : lang === 'bn'
                          ? 'চালু করুন'
                          : 'Turn On'}
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setNotifModalOpen(true)}
                      className="min-h-[34px] px-3 py-1 bg-amber-500 hover:bg-amber-600 text-white font-semibold rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                    >
                      {lang === 'bn' ? 'চালু করার নিয়ম' : 'Fix Alerts'}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setNotifDismissed(true)}
                    aria-label={lang === 'bn' ? 'বন্ধ করুন' : 'Dismiss'}
                    className="min-w-[34px] min-h-[34px] rounded-lg flex items-center justify-center text-slate-500 hover:bg-blue-100 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>
            )}

          {videoCallNotice && (
            <div className="px-4 sm:px-6 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-3 text-xs text-slate-700">
              <span className="flex items-center gap-2">
                <Lock className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                <span>
                  {lang === 'bn'
                    ? 'ভিডিও কল ফিচারটি বর্তমানে অ্যাডমিন কর্তৃক লক/বন্ধ রাখা হয়েছে। আপনি টেক্সট, ছবি, ভয়েস এবং ভিডিও মেসেজ পাঠাতে পারবেন।'
                    : 'Live video calling is currently locked/off by the page admin. You can send text, photos, voice, and video messages below.'}
                </span>
              </span>
              <button
                type="button"
                onClick={() => setVideoCallNotice(false)}
                className="text-slate-500 hover:text-slate-800 font-medium cursor-pointer shrink-0"
              >
                {lang === 'bn' ? 'ঠিক আছে' : 'Dismiss'}
              </button>
            </div>
          )}

          {incomingToast && (
            <div className="px-4 sm:px-6 py-2 bg-emerald-50 border-b border-emerald-200 flex items-center justify-between gap-2 text-xs text-emerald-900 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setActiveTab('all');
                  setIncomingToast(null);
                }}
                className="flex items-center gap-2 font-semibold truncate cursor-pointer text-left"
              >
                <Bell className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                <span className="truncate">
                  {settings.pageName}: {incomingToast}
                </span>
              </button>
              <button
                type="button"
                onClick={() => setIncomingToast(null)}
                className="text-emerald-700 hover:text-emerald-900 font-medium shrink-0 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {activeTab === 'media' ? (
            <MediaGalleryPanel
              messages={messages}
              lang={lang}
              onClose={() => setActiveTab('all')}
            />
          ) : (
            <div className="flex-1 min-h-0 overflow-y-auto px-4 sm:px-6 py-5 space-y-4 bg-gradient-to-b from-rose-50/45 via-white to-pink-50/35">
              {activeTab === 'all' && (
                <div className="flex justify-center">
                  <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-rose-50 border border-rose-100 text-[11px] text-rose-700/80">
                    <Clock className="w-3 h-3 shrink-0" />
                    <span>
                      {lang === 'bn'
                        ? 'গোপনীয়তার জন্য ৬০ মিনিট পর পুরনো মেসেজ মুছে যায় (সর্বশেষ ৪টি থাকে)'
                        : 'Older messages auto-clear after 60m for privacy (latest 4 kept)'}
                    </span>
                  </div>
                </div>
              )}

              {hasMoreMessages && activeTab === 'all' && (
                <div className="flex justify-center">
                  <button
                    type="button"
                    onClick={() => setMsgLimit((prev) => prev + 60)}
                    className="px-4 py-1.5 text-xs font-medium text-slate-600 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors cursor-pointer"
                  >
                    {lang === 'bn' ? 'আগের মেসেজ দেখুন' : 'Load earlier messages'}
                  </button>
                </div>
              )}

              {/* Default Greeting Bubble if not already saved inside thread */}
              {activeTab === 'all' && !hasSavedGreetingInMessages && (
                <div className="flex items-end gap-2.5 max-w-xl">
                  <Avatar src={settings.adminAvatarURL} name={settings.pageName} size="sm" />
                  <div className="space-y-1">
                    <div className="bg-white border border-rose-100 text-slate-800 text-sm leading-relaxed px-4 py-3 rounded-2xl rounded-bl-sm shadow-2xs">
                      {settings.greetingMessage}
                    </div>
                    <p className="text-[11px] text-slate-400 px-1">
                      {settings.pageName}
                    </p>
                  </div>
                </div>
              )}

              {loadingChat ? (
                <div className="py-12 text-center text-sm text-slate-500">
                  {lang === 'bn' ? 'মেসেজ লোড হচ্ছে...' : 'Loading messages...'}
                </div>
              ) : timeline.length === 0 && activeTab === 'announcements' ? (
                <div className="py-12 text-center text-sm text-slate-500">
                  {lang === 'bn'
                    ? 'এখনো কোনো সাধারণ বার্তা প্রকাশ করা হয়নি।'
                    : 'No announcements yet.'}
                </div>
              ) : (
                timeline.map((item) => {
                  if (item.kind === 'broadcast') {
                    const b = item.data;
                    return (
                      <div key={`b-${b.id}`} className="flex justify-center py-1">
                        <div className="w-full max-w-lg bg-white border border-rose-200 rounded-2xl p-4 shadow-xs">
                          <div className="flex items-center justify-between gap-2 text-xs text-rose-700 font-medium mb-1.5">
                            <span className="inline-flex items-center gap-1.5">
                              <Megaphone className="w-3.5 h-3.5 shrink-0" />
                              <span>{getCategoryLabel(b.category, lang)}</span>
                            </span>
                            <span className="text-slate-400 tabular-nums font-normal">
                              {formatMessageTime(b.createdAt, lang)}
                            </span>
                          </div>
                          <h3 className="text-sm font-bold text-slate-900">{b.title}</h3>
                          <p className="mt-1 text-sm text-slate-700 leading-relaxed whitespace-pre-wrap">
                            {b.text}
                          </p>
                        </div>
                      </div>
                    );
                  }

                  const m = item.data;
                  const isOwn = m.senderRole === 'client';

                  if (isOwn) {
                    const isLastSeen = lastSeenClientMsgId === m.id;
                    const isLastSentPending =
                      lastClientMsgId === m.id && lastClientMsgId !== lastSeenClientMsgId;
                    return (
                      <SwipeableMessageRow
                        key={`m-${m.id}`}
                        messageId={m.id}
                        isOwn={true}
                        isHighlighted={highlightedMsgId === m.id}
                        onSwipeReply={() => handleSelectReply(m)}
                      >
                        <div className="flex justify-end items-end gap-2">
                          <div className="max-w-[82%] sm:max-w-lg space-y-1 flex flex-col items-end">
                            <div className="bg-gradient-to-br from-rose-600 to-pink-600 text-white px-4 py-2.5 rounded-2xl rounded-br-sm shadow-2xs">
                              <MediaMessageContent
                                message={m}
                                isOwn={true}
                                lang={lang}
                                onJumpToMessage={handleJumpToMessage}
                              />
                            </div>
                            <div className="flex items-center gap-2 px-1">
                              <button
                                type="button"
                                onClick={() => handleSelectReply(m)}
                                aria-label={lang === 'bn' ? 'রিপ্লাই করুন' : 'Reply'}
                                title={lang === 'bn' ? 'রিপ্লাই করুন' : 'Reply'}
                                className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[11px] text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded transition-colors cursor-pointer"
                              >
                                <Reply className="w-3 h-3" />
                                <span>{lang === 'bn' ? 'রিপ্লাই' : 'Reply'}</span>
                              </button>
                              <span className="text-[11px] text-slate-400 tabular-nums">
                                {formatMessageTime(m.createdAt, lang)}
                              </span>
                            </div>
                            {isLastSeen && (
                              <div className="flex items-center gap-1.5 px-1 text-[11px] font-medium text-rose-600">
                                <Avatar
                                  src={settings.adminAvatarURL}
                                  name={settings.pageName}
                                  size="xs"
                                />
                                <CheckCheck className="w-3.5 h-3.5 shrink-0" />
                                <span>{lang === 'bn' ? 'দেখেছেন' : 'Seen'}</span>
                              </div>
                            )}
                            {isLastSentPending && (
                              <div className="flex items-center gap-1 px-1 text-[11px] text-slate-400">
                                <Check className="w-3 h-3 shrink-0" />
                                <span>{lang === 'bn' ? 'পাঠানো হয়েছে' : 'Sent'}</span>
                              </div>
                            )}
                          </div>
                          <Avatar src={clientPhotoURL} name={clientDisplayName} size="sm" />
                        </div>
                      </SwipeableMessageRow>
                    );
                  }

                  return (
                    <SwipeableMessageRow
                      key={`m-${m.id}`}
                      messageId={m.id}
                      isOwn={false}
                      isHighlighted={highlightedMsgId === m.id}
                      onSwipeReply={() => handleSelectReply(m)}
                    >
                      <div className="flex items-end gap-2.5 max-w-[85%] sm:max-w-lg">
                        <Avatar src={settings.adminAvatarURL} name={settings.pageName} size="sm" />
                        <div className="space-y-1">
                          <div className="bg-white border border-rose-100 text-slate-900 px-4 py-2.5 rounded-2xl rounded-bl-sm shadow-2xs">
                            <MediaMessageContent
                              message={m}
                              isOwn={false}
                              lang={lang}
                              onJumpToMessage={handleJumpToMessage}
                            />
                          </div>
                          <div className="flex flex-wrap items-center gap-2 px-1">
                            <span className="text-[11px] text-slate-400 tabular-nums">
                              {settings.pageName}
                              {' · '}
                              {formatMessageTime(m.createdAt, lang)}
                            </span>
                            <button
                              type="button"
                              onClick={() => handleSelectReply(m)}
                              aria-label={lang === 'bn' ? 'রিপ্লাই করুন' : 'Reply'}
                              title={lang === 'bn' ? 'রিপ্লাই করুন' : 'Reply'}
                              className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[11px] text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded transition-colors cursor-pointer"
                            >
                              <Reply className="w-3 h-3" />
                              <span>{lang === 'bn' ? 'রিপ্লাই' : 'Reply'}</span>
                            </button>
                          </div>
                        </div>
                      </div>
                    </SwipeableMessageRow>
                  );
                })
              )}

              {activeTab === 'all' && isAiTyping && (
                <div className="flex items-end gap-2.5 max-w-xs">
                  <Avatar src={settings.adminAvatarURL} name={settings.pageName} size="sm" />
                  <div className="bg-white border border-rose-100 text-rose-500 px-4 py-3 rounded-2xl rounded-bl-sm shadow-2xs inline-flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full bg-rose-400 animate-bounce [animation-delay:0ms]" />
                    <span className="w-2 h-2 rounded-full bg-rose-400 animate-bounce [animation-delay:150ms]" />
                    <span className="w-2 h-2 rounded-full bg-rose-400 animate-bounce [animation-delay:300ms]" />
                  </div>
                </div>
              )}

              <div ref={scrollBottomRef} />
            </div>
          )}

          {isAdminPreview && (settings.aiEnabled === false || settings.aiMode === 'off') && (
            <div className="px-4 sm:px-6 py-2 bg-amber-50 border-t border-amber-200 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-950 shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <AlertCircle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                <span>
                  {lang === 'bn'
                    ? 'অ্যাডমিন সেটিংস থেকে AI অটো-রিপ্লাই বর্তমানে বন্ধ (OFF) আছে, তাই অটো উত্তর আসছে না।'
                    : 'AI Auto-Reply is currently turned OFF in Admin Settings.'}
                </span>
              </div>
              {onExitAdminPreview && (
                <button
                  type="button"
                  onClick={onExitAdminPreview}
                  className="px-2.5 py-1 rounded-md bg-amber-600 text-white hover:bg-amber-700 font-medium cursor-pointer shrink-0"
                >
                  {lang === 'bn' ? 'অ্যাডমিন প্যানেলে চালু করুন' : 'Enable in Admin'}
                </button>
              )}
            </div>
          )}

          {isAdminPreview && previewCooldownUntil > Date.now() && !aiErrorNotice && (
            <div className="px-4 sm:px-6 py-2 bg-amber-50 border-t border-amber-200 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-900 shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <Clock className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                <span>
                  {lang === 'bn'
                    ? '১৩টি উত্তরের পর টুম্পা এখন ২০ মিনিটের বিরতিতে আছে (প্রিভিউ)।'
                    : 'Tumpa is on her 20-minute break after 13 replies (Preview).'}
                </span>
              </div>
              <button
                type="button"
                onClick={handleResetPreviewCooldown}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-amber-600 text-white hover:bg-amber-700 font-medium cursor-pointer transition-colors shrink-0"
              >
                <RefreshCw className="w-3 h-3" />
                <span>
                  {lang === 'bn' ? 'বিরতি রিসেট ও চালু করুন' : 'Reset Break & Resume'}
                </span>
              </button>
            </div>
          )}

          {aiErrorNotice && isAdminPreview && (
            <div className="px-4 sm:px-6 py-2 bg-rose-50 border-t border-rose-200 flex flex-wrap items-center justify-between gap-2 text-xs text-rose-800 shrink-0">
              <div className="flex items-start gap-2 min-w-0 flex-1">
                <AlertCircle className="w-3.5 h-3.5 text-rose-600 shrink-0 mt-0.5" />
                <span className="leading-relaxed break-words">{aiErrorNotice}</span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {lastAiContextRef.current && (
                  <button
                    type="button"
                    onClick={handleRetryAiReply}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-rose-600 text-white hover:bg-rose-700 font-medium cursor-pointer transition-colors"
                  >
                    <RefreshCw className="w-3 h-3" />
                    <span>{lang === 'bn' ? 'আবার চেষ্টা করুন' : 'Retry'}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setAiErrorNotice(null)}
                  aria-label={lang === 'bn' ? 'বন্ধ করুন' : 'Dismiss'}
                  className="p-1 rounded-md text-rose-600 hover:bg-rose-100 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}

          {/* Messenger Media + Text Composer */}
          <ChatComposer
            user={user}
            threadId={user.uid}
            lang={lang}
            replyingTo={replyingTo}
            onCancelReply={() => setReplyingTo(null)}
            placeholder={
              lang === 'bn'
                ? 'মেসেজ লিখুন, ভয়েস রেকর্ড করুন অথবা ছবি/ভিডিও পাঠান...'
                : 'Write a message, record voice, or send photo/video...'
            }
            sponsoredGate={
              !isAdminPreview && linksConfig.enabled && activeRotatingLink
                ? {
                    active: isSponsoredGateActive,
                    linkUrl: activeRotatingLink,
                    messagesSentInCycle,
                    messagesBeforeLink: linksConfig.messagesBeforeLink,
                    minStaySeconds: linksConfig.minStaySeconds,
                    onLinkVisited: async () => {
                      await completeClientLinkStep({
                        userId: user.uid,
                        visitedLink: activeRotatingLink,
                        currentState: userLinkState,
                      });
                    },
                  }
                : undefined
            }
            onSendPayload={handleSendPayload}
          />
        </section>
      </div>

      <ProfilePhotoModal
        isOpen={photoModalOpen}
        onClose={() => setPhotoModalOpen(false)}
        currentPhotoURL={clientPhotoURL}
        displayName={clientDisplayName}
        lang={lang}
        onSavePhoto={handleSaveClientPhoto}
      />

      <NotificationPermissionModal
        isOpen={notifModalOpen}
        onClose={() => setNotifModalOpen(false)}
        permission={notifPermission}
        lang={lang}
        enabling={enablingNotif}
        pushSynced={pushSynced}
        onRetryPermission={handleEnableNotifications}
      />
    </div>
  );
};
