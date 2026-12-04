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
  Clock,
  Globe,
  Image as ImageIcon,
  Lock,
  LogOut,
  Megaphone,
  Phone,
  RefreshCw,
  Reply,
  Shield,
  Video,
  X,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../firebase';
import {
  buildEmergencyTumpaFallbackReply,
  formatTurnWithReplyQuote,
} from '../../shared/tumpaFallback';
import {
  cleanupExpiredThreadMessages,
  completeClientLinkStep,
  ensureProfileThread,
  extractNameFromClientMessage,
  getProfileIdFromThread,
  getThreadIdForProfile,
  KEEP_RECENT_MESSAGES,
  markThreadReadByClient,
  MESSAGE_RETENTION_MS,
  recordClientMessageSentForLinkCycle,
  requestAiPersonaReply,
  saveClientHeardName,
  sendMessageAtomic,
  type TumpaReplyStage,
  updateUserProfilePhoto,
} from '../services/chatService';
import {
  AdminPresence,
  BillingFeeSettings,
  BroadcastCategory,
  BroadcastMessage,
  ChatMessage,
  ChatThread,
  DEFAULT_BILLING_SETTINGS,
  DEFAULT_GIRL_PROFILES,
  FIELD_LIMITS,
  GirlProfile,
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
import { ADSTERRA_BANNERS, AdsterraBanner } from './AdsterraAds';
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
  girlProfiles?: GirlProfile[];
  billingSettings?: BillingFeeSettings;
  linksConfig: SponsoredLinksConfig;
  adminOnline: boolean;
  adminPresence: AdminPresence | null;
  lang: Language;
  romanticMode?: boolean;
  onToggleLang: () => void;
  onSignOut: () => void;
  isAdminPreview?: boolean;
  onExitAdminPreview?: () => void;
  onBannerImpression?: () => void;
  onPresenceTick?: (deltaSeconds: number, activeProfileId: string) => void;
}

type TimelineItem =
  | { kind: 'message'; sortMs: number; data: ChatMessage }
  | { kind: 'broadcast'; sortMs: number; data: BroadcastMessage };

const AI_REPLY_DELAY_MS = 20_000;
const AI_TYPING_START_MS = 12_000;

interface AiCadenceState {
  activeReplies: number;
  lastReplyAt: number;
}

function createDefaultAiCadenceState(): AiCadenceState {
  return {
    activeReplies: 0,
    lastReplyAt: 0,
  };
}

function getHumanReplyTiming(_activeReplies: number): {
  targetDelayMs: number;
  typingStartDelayMs: number;
} {
  // Reply after 20s; keep writing logo OFF for the first 12s and show it for the final 8s.
  return {
    targetDelayMs: AI_REPLY_DELAY_MS,
    typingStartDelayMs: AI_TYPING_START_MS,
  };
}

function loadAiCadenceFromStorage(storageKey: string): AiCadenceState {
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return createDefaultAiCadenceState();
    const parsed = JSON.parse(raw) as Partial<AiCadenceState & { lastReplyAt?: number }>;
    return {
      activeReplies: Number.isFinite(parsed.activeReplies)
        ? Math.max(0, Number(parsed.activeReplies))
        : 0,
      lastReplyAt: Number.isFinite(parsed.lastReplyAt)
        ? Math.max(0, Number(parsed.lastReplyAt))
        : 0,
    };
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

function advanceAiCadenceAfterReply(state: AiCadenceState, now: number): AiCadenceState {
  return {
    activeReplies: state.activeReplies + 1,
    lastReplyAt: now,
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
      return 'Joruri Notice';
    case 'offer':
      return 'Bishes Offer';
    case 'update':
      return 'Page Update';
    default:
      return 'Sobar Jonno Goshona';
  }
}

export const ClientChatView: React.FC<ClientChatViewProps> = ({
  user,
  clientPhotoURL,
  onClientPhotoUpdated,
  settings,
  girlProfiles = DEFAULT_GIRL_PROFILES,
  billingSettings = DEFAULT_BILLING_SETTINGS,
  linksConfig,
  adminOnline: _adminOnline,
  adminPresence: _adminPresence,
  lang,
  romanticMode = true,
  onToggleLang,
  onSignOut,
  isAdminPreview = false,
  onExitAdminPreview,
  onBannerImpression,
  onPresenceTick,
}) => {
  const profiles = useMemo<GirlProfile[]>(() => {
    const base = girlProfiles.length > 0 ? girlProfiles : DEFAULT_GIRL_PROFILES;
    return [...base].sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
  }, [girlProfiles]);

  const [activeProfileId, setActiveProfileId] = useState<string>('tumpa');
  const activeProfile = useMemo<GirlProfile>(
    () => profiles.find((p) => p.id === activeProfileId) || profiles[0] || DEFAULT_GIRL_PROFILES[0],
    [profiles, activeProfileId],
  );
  const activeThreadId = useMemo(
    () => getThreadIdForProfile(user.uid, activeProfile.id),
    [user.uid, activeProfile.id],
  );

  const [threadsByProfileId, setThreadsByProfileId] = useState<Record<string, ChatThread>>({});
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
  const [callModalOpen, setCallModalOpen] = useState(false);
  const [premiumRequested, setPremiumRequested] = useState(false);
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

  const scrollBottomRef = useRef<HTMLDivElement | null>(null);
  const highlightTimerRef = useRef<number | null>(null);
  const aiDebounceTimerRef = useRef<number | null>(null);
  const aiTypingDelayTimerRef = useRef<number | null>(null);
  const offlineReplyTimerRef = useRef<number | null>(null);
  const aiAbortRef = useRef<AbortController | null>(null);
  const aiRequestSeqRef = useRef(0);
  const isAiRunInFlightRef = useRef(false);
  const recoveredMsgIdsRef = useRef<Set<string>>(new Set());
  const ensuredProfileIdsRef = useRef<Set<string>>(new Set());
  const latestAdminMsgIdRef = useRef<string>('initial');
  const lastAiContextRef = useRef<{
    threadId: string;
    profile: GirlProfile;
    knownClientName: string;
    history: Array<{
      role: 'client' | 'assistant';
      text: string;
      messageType: MessageType;
      replyToText?: string;
      replyToSenderRole?: string;
      replyToMessageType?: MessageType;
    }>;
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
  const activeProfileRef = useRef(activeProfile);
  const activeThreadIdRef = useRef(activeThreadId);
  const langRef = useRef(lang);
  const offlineAutoReplySentRef = useRef<string | null>(null);
  const offlineMarkerStorageKey = `bartaconnect_offline_reply_${activeThreadId}`;
  const aiCadenceStorageKey = `bartaconnect_ai_cadence_${activeThreadId}`;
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
  }, [aiCadenceStorageKey]);

  useEffect(() => {
    activeTabRef.current = activeTab;
  }, [activeTab]);

  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);

  useEffect(() => {
    activeProfileRef.current = activeProfile;
  }, [activeProfile]);

  useEffect(() => {
    activeThreadIdRef.current = activeThreadId;
  }, [activeThreadId]);

  useEffect(() => {
    langRef.current = lang;
  }, [lang]);

  // Reset transient per-thread state cleanly when switching profiles
  useEffect(() => {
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
    isAiRunInFlightRef.current = false;
    setIsAiTyping(false);
    setAiErrorNotice(null);
    setReplyingTo(null);
    setMessages([]);
    setThread(null);
    setMsgLimit(60);
    setLoadingChat(true);
    latestAdminMsgIdRef.current = 'initial';
    lastMarkedClientReadMsRef.current = 0;
    prevTotalCountRef.current = 0;
    initializedMessagesRef.current = false;
    seenMessageIdsRef.current.clear();
    recoveredMsgIdsRef.current.clear();
  }, [activeThreadId]);

  // Visibility-aware 60s client active time heartbeat
  useEffect(() => {
    if (isAdminPreview || !onPresenceTick) return;
    const id = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        onPresenceTick(60, activeProfileRef.current.id);
      }
    }, 60_000);
    return () => window.clearInterval(id);
  }, [isAdminPreview, onPresenceTick]);

  // Clear single-shot offline auto-reply marker and cancel pending auto-reply if Admin replies manually
  useEffect(() => {
    let lastAdminId = 'initial';
    for (let i = messages.length - 1; i >= 0; i -= 1) {
      if (messages[i].senderRole === 'admin') {
        lastAdminId = messages[i].id;
        break;
      }
    }
    const prevAdminId = latestAdminMsgIdRef.current;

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
        isAiRunInFlightRef.current = false;
        setIsAiTyping(false);

        if (prevAdminId !== 'initial') {
          const resetCadence = createDefaultAiCadenceState();
          aiCadenceRef.current = resetCadence;
          saveAiCadenceToStorage(aiCadenceStorageKey, resetCadence);
        }
      }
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
    if (activeProfile.isOnline && offlineAutoReplySentRef.current) {
      offlineAutoReplySentRef.current = null;
      try {
        window.localStorage.removeItem(offlineMarkerStorageKey);
      } catch {
        // Ignore
      }
    }
  }, [activeProfile.isOnline, offlineMarkerStorageKey]);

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

  // 0b. Real-time summary of all user's profile threads for the Messenger sidebar
  useEffect(() => {
    const q = query(collection(db, 'threads'), where('clientId', '==', user.uid));
    const unsub = onSnapshot(
      q,
      (snap) => {
        const nextMap: Record<string, ChatThread> = {};
        snap.docs.forEach((d) => {
          const data = d.data() as Omit<ChatThread, 'id'>;
          const t: ChatThread = { id: d.id, ...data };
          const pid = getProfileIdFromThread(t);
          nextMap[pid] = t;
        });
        setThreadsByProfileId(nextMap);
      },
      () => {
        // Ignore sidebar summary errors
      },
    );
    return () => unsub();
  }, [user.uid]);

  // 1. Real-time thread header listener for active girl profile
  useEffect(() => {
    const threadPath = `threads/${activeThreadId}`;
    const unsub = onSnapshot(
      doc(db, 'threads', activeThreadId),
      (snap) => {
        if (snap.exists()) {
          setThreadExists(true);
          setThread({ id: snap.id, ...(snap.data() as Omit<ChatThread, 'id'>) });
        } else {
          setThreadExists(false);
          setThread(null);
          if (!isAdminPreview && !ensuredProfileIdsRef.current.has(activeProfile.id)) {
            ensuredProfileIdsRef.current.add(activeProfile.id);
            void ensureProfileThread({
              user,
              profile: activeProfile,
              settings: settingsRef.current,
              clientPhotoURL,
            });
          }
        }
      },
      (error) => {
        handleFirestoreError(error, OperationType.GET, threadPath);
      },
    );
    return () => unsub();
  }, [activeThreadId, activeProfile, isAdminPreview, user, clientPhotoURL]);

  // 2. Mark incoming messages as read only when client chat is actively visible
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
      void markThreadReadByClient(activeThreadId).finally(() => {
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
  }, [thread, activeThreadId, isAdminPreview, activeTab]);

  // 3. Real-time private 1-to-1 messages listener for active girl profile (paginated)
  useEffect(() => {
    const path = `threads/${activeThreadId}/messages`;
    const q = query(
      collection(db, 'threads', activeThreadId, 'messages'),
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
              threadId: raw.threadId || activeThreadId,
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
                    : 'Notun voice message pathiyechen'
                  : m.messageType === 'image'
                    ? currentLang === 'bn'
                      ? 'নতুন ছবি পাঠিয়েছেন'
                      : 'Notun chobi pathiyechen'
                    : m.messageType === 'video'
                      ? currentLang === 'bn'
                        ? 'নতুন ভিডিও পাঠিয়েছেন'
                        : 'Notun video pathiyechen'
                      : m.text || (currentLang === 'bn' ? 'নতুন মেসেজ' : 'Notun message');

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
                  title: activeProfileRef.current.name || settingsRef.current.pageName,
                  body: preview,
                  tag: `thread-${activeThreadId}`,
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
  }, [activeThreadId, msgLimit, isAdminPreview]);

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
                  (currentLang === 'bn' ? 'নতুন ঘোষণা এসেছে' : 'Notun goshona eseche'),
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
      void cleanupExpiredThreadMessages(activeThreadId);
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
  }, [activeThreadId, isAdminPreview, threadExists, messages, hasMoreMessages]);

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
        ? activeProfile.name || settings.pageName
        : m.senderName || clientDisplayName;
    setReplyingTo({
      messageId: m.id,
      senderName: senderLabel,
      senderRole: m.senderRole,
      text: (m.text || '').slice(0, FIELD_LIMITS.REPLY_PREVIEW_MAX),
      messageType: m.messageType || 'text',
    });
  };

  type AiHistoryItem = {
    role: 'client' | 'assistant';
    text: string;
    messageType: MessageType;
    replyToText?: string;
    replyToSenderRole?: string;
    replyToMessageType?: MessageType;
  };

  const getClientKnownDays = (): number => {
    const authCreatedMs = user.metadata?.creationTime
      ? Date.parse(user.metadata.creationTime)
      : NaN;
    const threadCreatedMs =
      thread?.createdAt && typeof thread.createdAt.toMillis === 'function'
        ? thread.createdAt.toMillis()
        : Number.isFinite(authCreatedMs)
          ? authCreatedMs
          : Date.now();
    return Math.max(0, Math.floor((Date.now() - threadCreatedMs) / 86_400_000));
  };

  const buildHistorySnapshotFromMessages = (
    sourceMessages: ChatMessage[],
    pendingMessage?: {
      text: string;
      messageType: MessageType;
      replyTo?: ReplyTarget | null;
    },
  ): AiHistoryItem[] => {
    const byId = new Map<string, ChatMessage>();
    for (const msg of sourceMessages) {
      byId.set(msg.id, msg);
    }

    const toItem = (m: ChatMessage): AiHistoryItem => {
      const quoted = m.replyToMessageId ? byId.get(m.replyToMessageId) : undefined;
      return {
        role: m.senderRole === 'client' ? 'client' : 'assistant',
        text: m.text,
        messageType: m.messageType || 'text',
        ...(m.replyToMessageId || m.replyToText
          ? {
              replyToText: quoted?.text || m.replyToText || '',
              replyToSenderRole: quoted?.senderRole || m.replyToSenderRole,
              replyToMessageType: quoted?.messageType || m.replyToMessageType,
            }
          : {}),
      };
    };

    const sliced = pendingMessage
      ? sourceMessages.slice(-13).map(toItem)
      : sourceMessages.slice(-14).map(toItem);

    if (pendingMessage) {
      const r = pendingMessage.replyTo;
      const quoted = r?.messageId ? byId.get(r.messageId) : undefined;
      sliced.push({
        role: 'client',
        text: pendingMessage.text,
        messageType: pendingMessage.messageType,
        ...(r
          ? {
              replyToText: quoted?.text || r.text || '',
              replyToSenderRole: quoted?.senderRole || r.senderRole,
              replyToMessageType: quoted?.messageType || r.messageType,
            }
          : {}),
      });
    }

    return sliced;
  };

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

  const buildLocalEmergencyReply = (
    historySnapshot: AiHistoryItem[],
    replyStage: TumpaReplyStage,
    knownDays: number,
    profile: GirlProfile,
    knownClientName: string,
  ): string =>
    buildEmergencyTumpaFallbackReply({
      clientName: knownClientName,
      profileName: profile.name,
      profileTagline: profile.tagline,
      profileDescription: profile.description,
      profileCustomPrompt: profile.aiCustomPrompt,
      knownDays,
      replyStage,
      turns: historySnapshot.map((item) => {
        const mediaFallback =
          item.messageType === 'image'
            ? '[Photo]'
            : item.messageType === 'video'
              ? '[Video]'
              : item.messageType === 'audio'
                ? '[Voice message]'
                : '';
        return {
          role: item.role === 'assistant' ? 'model' : 'user',
          text: formatTurnWithReplyQuote({
            text: item.text || mediaFallback,
            replyToText: item.replyToText,
            replyToSenderRole: item.replyToSenderRole,
            replyToMessageType: item.replyToMessageType,
            profileName: profile.name,
          }),
        };
      }),
    });

  const runAiPersonaReply = (params: {
    targetThreadId: string;
    targetProfile: GirlProfile;
    knownClientName: string;
    historySnapshot: AiHistoryItem[];
    fallbackAdminId: string;
    replyStage: TumpaReplyStage;
    debounceMs: number;
    targetDelayMs: number;
    typingDelayMs: number;
    startedAtMs: number;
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
    isAiRunInFlightRef.current = true;
    setIsAiTyping(false);
    setAiErrorNotice(null);
    lastAiContextRef.current = {
      threadId: params.targetThreadId,
      profile: params.targetProfile,
      knownClientName: params.knownClientName,
      history: params.historySnapshot,
      lastAdminId: params.fallbackAdminId,
      replyStage: params.replyStage,
    };

    const controller = new AbortController();
    aiAbortRef.current = controller;

    aiTypingDelayTimerRef.current = window.setTimeout(() => {
      if (
        !controller.signal.aborted &&
        aiRequestSeqRef.current === seq &&
        activeThreadIdRef.current === params.targetThreadId
      ) {
        setIsAiTyping(true);
      }
    }, params.typingDelayMs);

    const clientKnownDays = getClientKnownDays();

    const deliverSystemReply = async (replyText: string) => {
      const typingWaitMs = Math.max(
        0,
        params.startedAtMs + params.typingDelayMs - Date.now(),
      );
      if (typingWaitMs > 0) {
        const stillWaitingTyping = await waitAbortAware(typingWaitMs, controller.signal);
        if (
          !stillWaitingTyping ||
          controller.signal.aborted ||
          aiRequestSeqRef.current !== seq ||
          activeThreadIdRef.current !== params.targetThreadId ||
          latestAdminMsgIdRef.current !== params.fallbackAdminId
        ) {
          return;
        }
      }

      if (aiTypingDelayTimerRef.current) {
        window.clearTimeout(aiTypingDelayTimerRef.current);
        aiTypingDelayTimerRef.current = null;
      }
      setIsAiTyping(true);

      const remainingMs = Math.max(
        0,
        params.startedAtMs + params.targetDelayMs - Date.now(),
      );
      const stillActive = await waitAbortAware(remainingMs, controller.signal);
      if (
        !stillActive ||
        controller.signal.aborted ||
        aiRequestSeqRef.current !== seq ||
        activeThreadIdRef.current !== params.targetThreadId ||
        latestAdminMsgIdRef.current !== params.fallbackAdminId
      ) {
        return;
      }

      await sendMessageAtomic({
        threadId: params.targetThreadId,
        profileId: params.targetProfile.id,
        sender: user,
        senderRole: 'system',
        text: replyText,
        messageType: 'text',
        threadExists: true,
        senderPhotoOverride: clientPhotoURL,
        senderNameOverride: params.targetProfile.name || settingsRef.current.pageName,
      });
      const updatedCadence = advanceAiCadenceAfterReply(aiCadenceRef.current, Date.now());
      aiCadenceRef.current = updatedCadence;
      saveAiCadenceToStorage(aiCadenceStorageKey, updatedCadence);
      setAiErrorNotice(null);
      lastAiContextRef.current = null;
    };

    const execute = () => {
      if (
        controller.signal.aborted ||
        aiRequestSeqRef.current !== seq ||
        activeThreadIdRef.current !== params.targetThreadId
      ) {
        return;
      }

      void (async () => {
        try {
          let aiResult = await requestAiPersonaReply({
            user,
            threadId: params.targetThreadId,
            clientName: params.knownClientName,
            profileName: params.targetProfile.name,
            profileTagline: params.targetProfile.tagline,
            profileDescription: params.targetProfile.description,
            profileCustomPrompt: params.targetProfile.aiCustomPrompt,
            messages: params.historySnapshot,
            customPersonaNotes: settingsRef.current.aiPersonaNotes,
            replyStage: params.replyStage,
            knownDays: clientKnownDays,
            signal: controller.signal,
          });

          if (
            controller.signal.aborted ||
            aiResult.aborted ||
            aiRequestSeqRef.current !== seq ||
            activeThreadIdRef.current !== params.targetThreadId
          ) {
            return;
          }

          // Automatic single transient retry if backend exists but returned a temporary failure
          if (!aiResult.replyText && !aiResult.noBackend) {
            const canRetry = await waitAbortAware(1000, controller.signal);
            if (
              !canRetry ||
              controller.signal.aborted ||
              aiRequestSeqRef.current !== seq ||
              activeThreadIdRef.current !== params.targetThreadId
            ) {
              return;
            }
            aiResult = await requestAiPersonaReply({
              user,
              threadId: params.targetThreadId,
              clientName: params.knownClientName,
              profileName: params.targetProfile.name,
              profileTagline: params.targetProfile.tagline,
              profileDescription: params.targetProfile.description,
              profileCustomPrompt: params.targetProfile.aiCustomPrompt,
              messages: params.historySnapshot,
              customPersonaNotes: settingsRef.current.aiPersonaNotes,
              replyStage: params.replyStage,
              knownDays: clientKnownDays,
              signal: controller.signal,
            });
            if (
              controller.signal.aborted ||
              aiResult.aborted ||
              aiRequestSeqRef.current !== seq ||
              activeThreadIdRef.current !== params.targetThreadId
            ) {
              return;
            }
          }

          if (aiResult.replyText) {
            await deliverSystemReply(aiResult.replyText);
            return;
          }

          if (isAdminPreview && aiResult.error) {
            setAiErrorNotice(aiResult.error);
            return;
          }

          const emergencyText = buildLocalEmergencyReply(
            params.historySnapshot,
            params.replyStage,
            clientKnownDays,
            params.targetProfile,
            params.knownClientName,
          );
          await deliverSystemReply(emergencyText);
        } catch (err) {
          if (
            !controller.signal.aborted &&
            aiRequestSeqRef.current === seq &&
            activeThreadIdRef.current === params.targetThreadId
          ) {
            if (isAdminPreview) {
              const msg =
                err instanceof Error && err.message
                  ? err.message
                  : 'Could not deliver AI reply.';
              setAiErrorNotice(msg);
            } else {
              try {
                const emergencyText = buildLocalEmergencyReply(
                  params.historySnapshot,
                  params.replyStage,
                  clientKnownDays,
                  params.targetProfile,
                  params.knownClientName,
                );
                await deliverSystemReply(emergencyText);
              } catch {
                // Swallow final unexpected delivery failure
              }
            }
          }
        } finally {
          if (aiTypingDelayTimerRef.current) {
            window.clearTimeout(aiTypingDelayTimerRef.current);
            aiTypingDelayTimerRef.current = null;
          }
          if (aiRequestSeqRef.current === seq) {
            isAiRunInFlightRef.current = false;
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

  // Auto-recover pending client message for all profiles with AI auto-reply enabled
  useEffect(() => {
    if (loadingChat || isAdminPreview || messages.length === 0) return;
    if (activeProfile.aiAutoReplyEnabled === false) return;
    const lastMsg = messages[messages.length - 1];
    if (lastMsg.senderRole !== 'client') return;
    if (recoveredMsgIdsRef.current.has(lastMsg.id)) return;
    if (!lastMsg.createdAt) return;

    const ageMs = Date.now() - lastMsg.createdAt.toMillis();
    if (ageMs < 3_000 || ageMs > 300_000) return;

    const capturedThreadId = activeThreadId;
    const capturedProfile = activeProfile;
    const capturedHeardName = thread?.clientHeardName || '';

    const timer = window.setTimeout(() => {
      if (
        isAiRunInFlightRef.current ||
        recoveredMsgIdsRef.current.has(lastMsg.id) ||
        activeThreadIdRef.current !== capturedThreadId
      ) {
        return;
      }
      recoveredMsgIdsRef.current.add(lastMsg.id);

      let lastAdminId = 'initial';
      for (let i = messages.length - 1; i >= 0; i -= 1) {
        if (messages[i].senderRole === 'admin') {
          lastAdminId = messages[i].id;
          break;
        }
      }

      const remainingDelay = Math.max(1500, AI_REPLY_DELAY_MS - ageMs);
      const remainingTypingDelay = Math.max(0, AI_TYPING_START_MS - ageMs);
      const snapshot = buildHistorySnapshotFromMessages(messages);

      runAiPersonaReply({
        targetThreadId: capturedThreadId,
        targetProfile: capturedProfile,
        knownClientName: capturedHeardName,
        historySnapshot: snapshot,
        fallbackAdminId: lastAdminId,
        replyStage: 'active',
        debounceMs: 0,
        targetDelayMs: remainingDelay,
        typingDelayMs: remainingTypingDelay,
        startedAtMs: Date.now(),
      });
    }, 1800);

    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loadingChat, isAdminPreview, messages, activeProfile, activeThreadId, thread?.clientHeardName]);

  const handleSendPayload = async (payload: {
    messageType: MessageType;
    text: string;
    mediaUrl?: string;
    mediaMimeType?: string;
    replyTo?: ReplyTarget | null;
  }) => {
    let lastAdminId = 'initial';
    for (let i = messages.length - 1; i >= 0; i -= 1) {
      if (messages[i].senderRole === 'admin') {
        lastAdminId = messages[i].id;
        break;
      }
    }

    const effectiveReply = payload.replyTo ?? replyingTo;
    const currentThreadId = activeThreadId;
    const currentProfile = activeProfile;

    const extractedName =
      payload.messageType === 'text' ? extractNameFromClientMessage(payload.text) : '';

    await sendMessageAtomic({
      threadId: currentThreadId,
      profileId: currentProfile.id,
      sender: user,
      senderRole: 'client',
      text: payload.text,
      messageType: payload.messageType,
      mediaUrl: payload.mediaUrl,
      mediaMimeType: payload.mediaMimeType,
      replyTo: effectiveReply,
      threadExists,
      senderPhotoOverride: clientPhotoURL,
    });
    if (extractedName && extractedName !== thread?.clientHeardName) {
      void saveClientHeardName(currentThreadId, extractedName);
    }

    setReplyingTo(null);
    setActiveTab('all');
    const messageSentAt = Date.now();
    const existingAiReplyCount = messages.filter(
      (m) => m.senderRole === 'system' && m.text !== currentProfile.greetingMessage,
    ).length;
    const effectiveReplyCount =
      existingAiReplyCount === 0 && aiCadenceRef.current.activeReplies > 0
        ? 0
        : Math.max(aiCadenceRef.current.activeReplies, existingAiReplyCount);
    if (effectiveReplyCount !== aiCadenceRef.current.activeReplies) {
      aiCadenceRef.current = {
        ...aiCadenceRef.current,
        activeReplies: effectiveReplyCount,
      };
      saveAiCadenceToStorage(aiCadenceStorageKey, aiCadenceRef.current);
    }
    const {
      targetDelayMs: replyTargetDelayMs,
      typingStartDelayMs: typingStartDelayMs,
    } = getHumanReplyTiming(effectiveReplyCount);

    if (!isAdminPreview && linksConfig.enabled) {
      void recordClientMessageSentForLinkCycle(user.uid, userLinkState);
    }

    // Auto-reply for ALL profiles unless explicitly disabled in Admin Panel
    if (currentProfile.aiAutoReplyEnabled === false) {
      return;
    }

    const knownClientName = extractedName || thread?.clientHeardName || '';
    const historySnapshot = buildHistorySnapshotFromMessages(messages, {
      text: payload.text,
      messageType: payload.messageType,
      replyTo: effectiveReply,
    });

    runAiPersonaReply({
      targetThreadId: currentThreadId,
      targetProfile: currentProfile,
      knownClientName,
      historySnapshot,
      fallbackAdminId: lastAdminId,
      replyStage: 'active',
      debounceMs: 600,
      targetDelayMs: replyTargetDelayMs,
      typingDelayMs: typingStartDelayMs,
      startedAtMs: messageSentAt,
    });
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
    isAiRunInFlightRef.current = true;
    const controller = new AbortController();
    aiAbortRef.current = controller;
    setAiErrorNotice(null);
    setIsAiTyping(true);

    const clientKnownDays = getClientKnownDays();

    void (async () => {
      try {
        const aiResult = await requestAiPersonaReply({
          user,
          threadId: saved.threadId,
          clientName: saved.knownClientName,
          profileName: saved.profile.name,
          profileTagline: saved.profile.tagline,
          profileDescription: saved.profile.description,
          profileCustomPrompt: saved.profile.aiCustomPrompt,
          messages: saved.history,
          customPersonaNotes: settingsRef.current.aiPersonaNotes,
          replyStage: saved.replyStage,
          knownDays: clientKnownDays,
          signal: controller.signal,
        });
        if (controller.signal.aborted || aiResult.aborted || aiRequestSeqRef.current !== seq) {
          return;
        }
        const replyToDeliver =
          aiResult.replyText ||
          (!isAdminPreview
            ? buildLocalEmergencyReply(
                saved.history,
                saved.replyStage,
                clientKnownDays,
                saved.profile,
                saved.knownClientName,
              )
            : null);

        if (replyToDeliver) {
          await sendMessageAtomic({
            threadId: saved.threadId,
            profileId: saved.profile.id,
            sender: user,
            senderRole: 'system',
            text: replyToDeliver,
            messageType: 'text',
            threadExists: true,
            senderPhotoOverride: clientPhotoURL,
            senderNameOverride: saved.profile.name || settingsRef.current.pageName,
          });
          const updatedCadence = advanceAiCadenceAfterReply(
            aiCadenceRef.current,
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
          isAiRunInFlightRef.current = false;
          setIsAiTyping(false);
        }
      }
    })();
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

  const activeGreetingText =
    activeProfile.greetingMessage || settings.greetingMessage;

  const hasSavedGreetingInMessages = messages.some(
    (m) => m.senderRole === 'system' && m.text === activeGreetingText,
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
        (m.senderRole === 'system' && m.text !== activeGreetingText)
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
  }, [messages, thread, activeGreetingText]);

  const isActiveOnline = Boolean(activeProfile.isOnline);
  const totalUnreadAcrossProfiles = useMemo(
    () =>
      Object.values(threadsByProfileId).reduce(
        (sum, t) => sum + (t.unreadByClient > 0 ? t.unreadByClient : 0),
        0,
      ),
    [threadsByProfileId],
  );

  const adminStatusLabel = isAiTyping
    ? lang === 'bn'
      ? 'লিখছেন...'
      : 'Likche...'
    : isActiveOnline
      ? lang === 'bn'
        ? 'এখন অনলাইনে আছেন'
        : 'Ekhon online ache'
      : lang === 'bn'
        ? 'অফলাইনে আছেন · মেসেজ দিয়ে রাখুন'
        : 'Offline · Message diye rakho';

  return (
    <div
      className={`h-[100dvh] w-full flex flex-col overflow-hidden ${
        romanticMode ? 'bg-[#FFF5F7]' : 'bg-[#F0F2F5]'
      }`}
    >
      {/* Desktop Workspace Top Bar */}
      <header
        className={`hidden md:flex h-14 bg-white border-b px-6 items-center justify-between gap-6 shrink-0 ${
          romanticMode ? 'border-rose-100' : 'border-[#E4E6EB]'
        }`}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <div
            className={`w-8 h-8 rounded-full bg-gradient-to-br flex items-center justify-center text-white font-bold text-sm shadow-xs shrink-0 ${
              romanticMode
                ? 'from-[#E11D48] via-[#DB2777] to-[#7C3AED]'
                : 'from-[#0084FF] via-[#6C5CE7] to-[#D63384]'
            }`}
          >
            {romanticMode ? '♥' : 'M'}
          </div>
          <span
            className={`text-base font-bold tracking-tight whitespace-nowrap shrink-0 font-display ${
              romanticMode ? 'text-[#2D161E]' : 'text-[#050505]'
            }`}
          >
            {settings.pageName}
          </span>
        </div>

        <div
          className={`flex items-center gap-4 text-xs ${
            romanticMode ? 'text-[#6D3B4B]' : 'text-[#65676B]'
          }`}
        >
          <span className="flex items-center gap-1.5 whitespace-nowrap shrink-0">
            <Lock
              className={`w-3.5 h-3.5 ${romanticMode ? 'text-[#E11D48]' : 'text-[#0084FF]'}`}
            />
            {romanticMode
              ? lang === 'bn'
                ? 'একান্ত রোমান্টিক মেসেঞ্জার'
                : 'Ekanto Romantic Messenger'
              : lang === 'bn'
                ? 'একান্ত মেসেঞ্জার চ্যাট'
                : 'Ekanto Messenger Chat'}
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {isAdminPreview && onExitAdminPreview && (
            <button
              type="button"
              onClick={onExitAdminPreview}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-full transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                romanticMode
                  ? 'text-[#BE123C] bg-rose-50 hover:bg-rose-100'
                  : 'text-[#0084FF] bg-[#EBF5FF] hover:bg-[#DCEEFF]'
              }`}
            >
              <Shield className="w-3.5 h-3.5" />
              <span>{lang === 'bn' ? 'অ্যাডমিন প্যানেলে ফিরুন' : 'Admin Panel-e Firun'}</span>
            </button>
          )}
          <PWAInstallButton lang={lang} variant="compact" />
          <button
            type="button"
            onClick={onToggleLang}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#050505] bg-[#F0F2F5] hover:bg-[#E4E6EB] rounded-full transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Globe className="w-3.5 h-3.5 text-[#65676B]" />
            <span>{lang === 'bn' ? 'Banglish' : 'বাংলা'}</span>
          </button>
          <button
            type="button"
            onClick={onSignOut}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#050505] bg-[#F0F2F5] hover:bg-[#E4E6EB] rounded-full transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5 text-[#65676B]" />
            <span>{lang === 'bn' ? 'লগআউট' : 'Log Out'}</span>
          </button>
        </div>
      </header>

      {/* Flagship Messenger Split Container */}
      <div
        className={`flex-1 flex min-h-0 max-w-6xl w-full mx-auto bg-white lg:my-4 lg:rounded-3xl lg:border lg:shadow-sm overflow-hidden ${
          romanticMode ? 'lg:border-rose-100' : 'lg:border-[#E4E6EB]'
        }`}
      >
        {/* Left Messenger Chats Sidebar */}
        <aside
          className={`${
            mobileShowSidebar ? 'flex' : 'hidden'
          } md:flex flex-col min-h-0 w-full md:w-80 border-r bg-white shrink-0 ${
            romanticMode ? 'border-rose-100' : 'border-[#E4E6EB]'
          }`}
        >
          <div
            className={`px-4 pt-4 pb-3 border-b ${
              romanticMode ? 'border-rose-100' : 'border-[#E4E6EB]'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <h1
                className={`text-xl font-bold tracking-tight font-display ${
                  romanticMode ? 'text-[#2D161E]' : 'text-[#050505]'
                }`}
              >
                {lang === 'bn' ? 'চ্যাটস' : 'Chats'}
              </h1>
              <div className="flex items-center gap-2 shrink-0">
                {isAdminPreview && onExitAdminPreview && (
                  <button
                    type="button"
                    onClick={onExitAdminPreview}
                    className={`md:hidden inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold rounded-full cursor-pointer ${
                      romanticMode
                        ? 'text-[#BE123C] bg-rose-50 hover:bg-rose-100'
                        : 'text-[#0084FF] bg-[#EBF5FF] hover:bg-[#DCEEFF]'
                    }`}
                  >
                    <Shield className="w-3 h-3" />
                    <span>{lang === 'bn' ? 'অ্যাডমিন প্যানেল' : 'Admin Panel'}</span>
                  </button>
                )}
                <span
                  className={`text-xs font-medium ${
                    romanticMode ? 'text-[#E11D48]' : 'text-[#65676B]'
                  }`}
                >
                  {romanticMode
                    ? lang === 'bn'
                      ? 'রোমান্টিক'
                      : 'Romantic'
                    : lang === 'bn'
                      ? 'একান্ত'
                      : 'Ekanto'}
                </span>
              </div>
            </div>

            {/* 3-Tab Messenger Navigation */}
            <div
              className={`mt-3 grid grid-cols-3 gap-1 p-1 rounded-xl ${
                romanticMode ? 'bg-[#FDF2F5]' : 'bg-[#F0F2F5]'
              }`}
            >
              <button
                type="button"
                onClick={() => {
                  setActiveTab('all');
                  setMobileShowSidebar(false);
                }}
                className={`px-2 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                  activeTab === 'all'
                    ? romanticMode
                      ? 'bg-white text-[#E11D48] shadow-2xs'
                      : 'bg-white text-[#0084FF] shadow-2xs'
                    : 'text-[#65676B] hover:text-[#050505]'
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
                className={`px-2 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                  activeTab === 'media'
                    ? romanticMode
                      ? 'bg-white text-[#E11D48] shadow-2xs'
                      : 'bg-white text-[#0084FF] shadow-2xs'
                    : 'text-[#65676B] hover:text-[#050505]'
                }`}
              >
                {lang === 'bn' ? `ছবি/ভিডিও (${mediaCount})` : `Chobi/Video (${mediaCount})`}
              </button>
              <button
                type="button"
                onClick={() => {
                  setActiveTab('announcements');
                  setMobileShowSidebar(false);
                }}
                className={`px-2 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                  activeTab === 'announcements'
                    ? romanticMode
                      ? 'bg-white text-[#E11D48] shadow-2xs'
                      : 'bg-white text-[#0084FF] shadow-2xs'
                    : 'text-[#65676B] hover:text-[#050505]'
                }`}
              >
                {lang === 'bn'
                  ? `বার্তা (${broadcasts.length})`
                  : `Barta (${broadcasts.length})`}
              </button>
            </div>
          </div>

          {/* Multi-Girl Messenger Profile Roster */}
          <div className="flex-1 overflow-y-auto p-2 space-y-1">
            {profiles.map((profile) => {
              const pThread = threadsByProfileId[profile.id] ?? null;
              const isSelected = profile.id === activeProfile.id;
              const unreadCount = pThread?.unreadByClient ?? 0;

              return (
                <button
                  key={profile.id}
                  type="button"
                  onClick={() => {
                    setActiveProfileId(profile.id);
                    setActiveTab('all');
                    setMobileShowSidebar(false);
                  }}
                  className={`w-full flex items-center gap-3 p-2.5 rounded-2xl text-left transition-colors cursor-pointer ${
                    isSelected
                      ? romanticMode
                        ? 'bg-[#FDF2F5] ring-1 ring-rose-200/70'
                        : 'bg-[#EBF5FF] ring-1 ring-blue-200/70'
                      : 'hover:bg-[#F0F2F5]'
                  }`}
                >
                  <Avatar
                    src={profile.avatarURL}
                    name={profile.name}
                    size="lg"
                    online={profile.isOnline}
                  />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-[14px] font-semibold text-[#050505] truncate">
                        {profile.name}
                      </p>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {pThread?.lastMessageAt && (
                          <span className="text-[10px] text-[#65676B] tabular-nums">
                            {formatRelativeTime(pThread.lastMessageAt, lang)}
                          </span>
                        )}
                        {unreadCount > 0 && !isSelected && (
                          <span
                            className={`px-1.5 py-0.5 text-[10px] font-bold text-white rounded-full tabular-nums ${
                              romanticMode ? 'bg-[#E11D48]' : 'bg-[#0084FF]'
                            }`}
                          >
                            {unreadCount}
                          </span>
                        )}
                      </div>
                    </div>
                    <p
                      className={`text-[11px] truncate mt-0.5 ${
                        romanticMode ? 'text-[#9F1239]/80' : 'text-[#65676B]'
                      }`}
                    >
                      {profile.tagline}
                    </p>
                    <p className="text-[11px] text-[#65676B] truncate mt-0.5">
                      {isSelected && isAiTyping ? (
                        <span
                          className={`font-medium ${romanticMode ? 'text-[#E11D48]' : 'text-[#0084FF]'}`}
                        >
                          {lang === 'bn' ? 'লিখছেন...' : 'Likche...'}
                        </span>
                      ) : pThread?.lastMessageText ? (
                        pThread.lastMessageText
                      ) : profile.isOnline ? (
                        <span className="text-[#31A24C] font-medium">
                          {lang === 'bn' ? 'এখন অনলাইনে আছেন' : 'Ekhon online ache'}
                        </span>
                      ) : (
                        <span>
                          {lang === 'bn' ? 'অফলাইন · মেসেজ দিন' : 'Offline · Message din'}
                        </span>
                      )}
                    </p>
                  </div>
                </button>
              );
            })}

            {broadcasts.length > 0 && (
              <div className="pt-4 px-2">
                <p className="text-xs font-semibold text-[#65676B] mb-2">
                  {lang === 'bn' ? 'পেজ ঘোষণা' : 'Page Goshona'}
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
                        className="w-full text-left p-2.5 rounded-2xl bg-[#F0F2F5]/65 hover:bg-[#F0F2F5] transition-colors cursor-pointer"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-[#050505] truncate">
                            {b.title}
                          </span>
                          <span className="text-[11px] text-[#65676B] tabular-nums shrink-0">
                            {formatRelativeTime(b.createdAt, lang)}
                          </span>
                        </div>
                        <p className="text-xs text-[#65676B] truncate mt-0.5">{b.text}</p>
                      </button>
                    ))}
                </div>
              </div>
            )}
          </div>

          {/* Client User Profile Footer */}
          <div className="p-3 border-t border-[#E4E6EB] bg-white flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <Avatar src={clientPhotoURL} name={clientDisplayName} size="sm" online={true} />
              <div className="min-w-0">
                <p className="text-xs font-semibold text-[#050505] truncate">
                  {clientDisplayName}
                </p>
                <p className="text-[11px] text-[#65676B] truncate">{clientContactLabel}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setPhotoModalOpen(true)}
              title={lang === 'bn' ? 'প্রোফাইল ছবি পরিবর্তন করুন' : 'Profile chobi change korun'}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold text-[#050505] bg-[#F0F2F5] hover:bg-[#E4E6EB] rounded-full shrink-0 cursor-pointer"
            >
              <Camera className="w-3.5 h-3.5 text-[#0084FF]" />
              <span>{lang === 'bn' ? 'ছবি' : 'Chobi'}</span>
            </button>
          </div>
        </aside>

        {/* Right Messenger Conversation Window */}
        <section
          className={`${
            mobileShowSidebar ? 'hidden' : 'flex'
          } md:flex flex-1 flex-col min-w-0 min-h-0 bg-white`}
        >
          {/* Authentic Messenger Thread Header */}
          <div
            className={`px-3 md:px-5 py-2 md:py-3 border-b flex items-center justify-between gap-2 md:gap-4 bg-white/95 backdrop-blur-md shrink-0 pt-safe shadow-[0_1px_2px_rgba(0,0,0,0.03)] ${
              romanticMode ? 'border-rose-100' : 'border-[#E4E6EB]'
            }`}
          >
            <div className="flex items-center gap-2 md:gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setMobileShowSidebar(true)}
                aria-label={lang === 'bn' ? 'সব আইডি দেখুন' : 'Sob ID dekhun'}
                className={`md:hidden relative min-w-[40px] min-h-[40px] rounded-full flex items-center justify-center cursor-pointer shrink-0 ${
                  romanticMode
                    ? 'text-[#BE123C] bg-rose-50 hover:bg-rose-100'
                    : 'text-[#0084FF] bg-[#EBF5FF] hover:bg-[#DCEEFF]'
                }`}
              >
                <ArrowLeft className="w-5 h-5" />
                {totalUnreadAcrossProfiles > 0 && (
                  <span className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-[#E11D48] ring-2 ring-white" />
                )}
              </button>
              {isAdminPreview && onExitAdminPreview && (
                <button
                  type="button"
                  onClick={onExitAdminPreview}
                  aria-label={lang === 'bn' ? 'অ্যাডমিন প্যানেলে ফিরুন' : 'Admin Panel-e firun'}
                  className="md:hidden inline-flex items-center gap-1 px-2.5 h-9 rounded-full text-[11px] font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 cursor-pointer shrink-0"
                >
                  <Shield className="w-3.5 h-3.5" />
                  <span>{lang === 'bn' ? 'অ্যাডমিন' : 'Admin'}</span>
                </button>
              )}
              <Avatar
                src={activeProfile.avatarURL}
                name={activeProfile.name}
                size="md"
                online={isActiveOnline}
              />
              <div className="min-w-0">
                <h2
                  className={`text-[15px] font-bold truncate leading-tight ${
                    romanticMode ? 'text-[#2D161E]' : 'text-[#050505]'
                  }`}
                >
                  {activeProfile.name}
                </h2>
                <p
                  className={`text-xs truncate leading-tight mt-0.5 ${
                    isAiTyping
                      ? romanticMode
                        ? 'text-[#E11D48] font-medium'
                        : 'text-[#0084FF] font-medium'
                      : isActiveOnline
                        ? 'text-[#31A24C] font-medium'
                        : 'text-[#65676B]'
                  }`}
                >
                  {activeTab === 'media'
                    ? lang === 'bn'
                      ? 'ছবি ও ভিডিও গ্যালারি'
                      : 'Chobi o Video Gallery'
                    : activeTab === 'announcements'
                      ? lang === 'bn'
                        ? 'পেজ ঘোষণা'
                        : 'Page Goshona'
                      : adminStatusLabel}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {/* Desktop Toggle Pics & Videos Section */}
              <button
                type="button"
                onClick={() =>
                  setActiveTab((prev) => (prev === 'media' ? 'all' : 'media'))
                }
                className={`hidden md:inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-full transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  activeTab === 'media'
                    ? romanticMode
                      ? 'bg-[#E11D48] text-white'
                      : 'bg-[#0084FF] text-white'
                    : 'bg-[#F0F2F5] text-[#050505] hover:bg-[#E4E6EB]'
                }`}
              >
                <ImageIcon className="w-3.5 h-3.5" />
                <span>
                  {lang === 'bn' ? `ছবি ও ভিডিও (${mediaCount})` : `Chobi/Video (${mediaCount})`}
                </span>
              </button>

              {/* Mobile PWA Install Button */}
              <div className="md:hidden">
                <PWAInstallButton lang={lang} variant="compact" />
              </div>

              {/* Notification Bell Trigger */}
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
                    lang === 'bn' ? 'নোটিফিকেশন স্ট্যাটাস' : 'Notification status'
                  }
                  title={
                    notifPermission === 'denied'
                      ? lang === 'bn'
                        ? 'ব্রাউজার সেটিংস থেকে নোটিফিকেশন অনুমতি দিন'
                        : 'Browser settings theke notification allow korun'
                      : notifPermission === 'granted'
                        ? lang === 'bn'
                          ? 'নোটিফিকেশন চালু আছে'
                          : 'Notification chalu ache'
                        : lang === 'bn'
                          ? 'নোটিফিকেশন চালু করুন'
                          : 'Notification chalu korun'
                  }
                  className={`min-w-[44px] min-h-[44px] md:min-h-0 md:min-w-0 inline-flex items-center justify-center gap-1.5 md:px-3 md:py-1.5 text-xs font-semibold rounded-full transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    notifPermission === 'granted'
                      ? 'text-[#31A24C] bg-emerald-50 hover:bg-emerald-100'
                      : 'text-[#0084FF] bg-[#EBF5FF] hover:bg-[#DCEEFF]'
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
                        ? 'ব্লক'
                        : 'Block'
                      : notifPermission === 'granted'
                        ? lang === 'bn'
                          ? 'অ্যালার্ট চালু'
                          : 'Alert Chalu'
                        : lang === 'bn'
                          ? 'অ্যালার্ট'
                          : 'Alert'}
                  </span>
                </button>
              )}

              {/* Mobile Profile Pic Button */}
              <button
                type="button"
                onClick={() => setPhotoModalOpen(true)}
                aria-label={lang === 'bn' ? 'প্রোফাইল ছবি পরিবর্তন' : 'Profile chobi poriborton'}
                className={`md:hidden min-w-[44px] min-h-[44px] rounded-full flex items-center justify-center bg-[#F0F2F5] hover:bg-[#E4E6EB] active:scale-95 cursor-pointer ${
                  romanticMode ? 'text-[#E11D48]' : 'text-[#0084FF]'
                }`}
              >
                <Camera className="w-4 h-4" />
              </button>

              {/* Locked Call & Video Call Option */}
              <button
                type="button"
                onClick={() => {
                  setPremiumRequested(false);
                  setCallModalOpen(true);
                }}
                title={
                  lang === 'bn'
                    ? 'কল ও ভিডিও কল (লক করা — প্রিমিয়াম প্রয়োজন)'
                    : 'Call o Video Call (Lock kora — Premium lagbe)'
                }
                aria-label={lang === 'bn' ? 'কল ও ভিডিও কল (লক করা)' : 'Call o Video Call (Locked)'}
                className="min-w-[44px] min-h-[44px] md:min-h-0 md:min-w-0 inline-flex items-center justify-center gap-1 md:px-3 md:py-1.5 text-xs font-medium text-[#65676B] bg-[#F0F2F5] hover:bg-[#E4E6EB] rounded-full transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Phone
                  className={`w-3.5 h-3.5 ${
                    romanticMode ? 'text-[#E11D48]' : 'text-[#0084FF]'
                  }`}
                />
                <Video
                  className={`w-4 h-4 md:w-3.5 md:h-3.5 ${
                    romanticMode ? 'text-[#E11D48]' : 'text-[#0084FF]'
                  }`}
                />
                <Lock className="w-3 h-3 text-[#65676B]" />
                <span className="hidden lg:inline">
                  {lang === 'bn' ? 'কল' : 'Call'}
                </span>
              </button>

              {/* Mobile Language + Sign Out */}
              <button
                type="button"
                onClick={onToggleLang}
                aria-label="Vasha poriborton korun"
                className="md:hidden min-w-[44px] min-h-[44px] px-2 rounded-full flex items-center justify-center text-[11px] font-semibold text-[#050505] bg-[#F0F2F5] hover:bg-[#E4E6EB] cursor-pointer"
              >
                {lang === 'bn' ? 'Banglish' : 'বাংলা'}
              </button>
              <button
                type="button"
                onClick={onSignOut}
                aria-label={lang === 'bn' ? 'লগআউট' : 'Log Out'}
                className="md:hidden min-w-[44px] min-h-[44px] rounded-full flex items-center justify-center text-[#65676B] bg-[#F0F2F5] hover:bg-[#E4E6EB] cursor-pointer"
              >
                <LogOut className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Mobile Compact Segmented Tab Strip */}
          <div
            className={`md:hidden px-3 py-1.5 bg-white border-b grid grid-cols-3 gap-1 shrink-0 ${
              romanticMode ? 'border-rose-100' : 'border-[#E4E6EB]'
            }`}
          >
            <button
              type="button"
              onClick={() => setActiveTab('all')}
              className={`min-h-[34px] px-2 text-xs font-semibold rounded-full transition-colors whitespace-nowrap cursor-pointer ${
                activeTab === 'all'
                  ? romanticMode
                    ? 'bg-rose-50 text-[#BE123C]'
                    : 'bg-[#EBF5FF] text-[#0084FF]'
                  : 'text-[#65676B]'
              }`}
            >
              {lang === 'bn' ? 'মেসেঞ্জার চ্যাট' : 'Messenger Chat'}
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('media')}
              className={`min-h-[34px] px-2 text-xs font-semibold rounded-full transition-colors whitespace-nowrap cursor-pointer ${
                activeTab === 'media'
                  ? romanticMode
                    ? 'bg-rose-50 text-[#BE123C]'
                    : 'bg-[#EBF5FF] text-[#0084FF]'
                  : 'text-[#65676B]'
              }`}
            >
              {lang === 'bn' ? `ছবি/ভিডিও (${mediaCount})` : `Chobi/Video (${mediaCount})`}
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('announcements')}
              className={`min-h-[34px] px-2 text-xs font-semibold rounded-full transition-colors whitespace-nowrap cursor-pointer ${
                activeTab === 'announcements'
                  ? romanticMode
                    ? 'bg-rose-50 text-[#BE123C]'
                    : 'bg-[#EBF5FF] text-[#0084FF]'
                  : 'text-[#65676B]'
              }`}
            >
              {lang === 'bn'
                ? `ঘোষণা (${broadcasts.length})`
                : `Goshona (${broadcasts.length})`}
            </button>
          </div>

          {/* 1-Tap Mobile Notification Opt-In Banner */}
          {!isAdminPreview &&
            !notifDismissed &&
            (notifPermission === 'default' || notifPermission === 'denied') && (
              <div className="px-3 sm:px-6 py-2 bg-[#EBF5FF] border-b border-[#0084FF]/15 flex items-center justify-between gap-2 text-xs shrink-0">
                <div className="flex items-center gap-2 min-w-0 text-[#050505]">
                  {notifPermission === 'denied' ? (
                    <BellOff className="w-4 h-4 text-amber-600 shrink-0" />
                  ) : (
                    <Bell className="w-4 h-4 text-[#0084FF] shrink-0" />
                  )}
                  <span className="truncate sm:whitespace-normal font-medium">
                    {notifPermission === 'denied'
                      ? lang === 'bn'
                        ? 'নোটিফিকেশন বন্ধ করা আছে — মেসেজ অ্যালার্ট পেতে ব্রাউজার সেটিংস থেকে অনুমতি দিন।'
                        : 'Notification bondho ache — message alert pete browser settings theke allow korun.'
                      : lang === 'bn'
                        ? 'মেসেজ আসলেই মোবাইলে সাথে সাথে নোটিফিকেশন পেতে চালু করুন'
                        : 'Message aslei mobile-e sathe sathe notification pete chalu korun'}
                  </span>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {notifPermission === 'default' ? (
                    <button
                      type="button"
                      onClick={() => void handleEnableNotifications()}
                      disabled={enablingNotif}
                      className="min-h-[34px] px-3 py-1 bg-[#0084FF] hover:bg-[#0073E6] text-white font-semibold rounded-full transition-colors whitespace-nowrap cursor-pointer disabled:opacity-60"
                    >
                      {enablingNotif
                        ? lang === 'bn'
                          ? 'চালু হচ্ছে...'
                          : 'Chalu hocche...'
                        : lang === 'bn'
                          ? 'চালু করুন'
                          : 'Chalu Korun'}
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setNotifModalOpen(true)}
                      className="min-h-[34px] px-3 py-1 bg-amber-500 hover:bg-amber-600 text-white font-semibold rounded-full transition-colors whitespace-nowrap cursor-pointer"
                    >
                      {lang === 'bn' ? 'চালু করার নিয়ম' : 'Chalu Korar Niyom'}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setNotifDismissed(true)}
                    aria-label={lang === 'bn' ? 'বন্ধ করুন' : 'Bondho korun'}
                    className="min-w-[34px] min-h-[34px] rounded-full flex items-center justify-center text-[#65676B] hover:bg-white/70 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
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
                <Bell className="w-3.5 h-3.5 text-[#31A24C] shrink-0" />
                <span className="truncate">
                  {activeProfile.name}: {incomingToast}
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

          {activeTab === 'all' && (
            <div
              className={`px-2 py-1 border-b bg-white/95 shrink-0 flex items-center justify-center ${
                romanticMode ? 'border-rose-100/70' : 'border-[#E4E6EB]/70'
              }`}
            >
              <AdsterraBanner
                bannerKey={ADSTERRA_BANNERS.BANNER_320x50.key}
                width={ADSTERRA_BANNERS.BANNER_320x50.width}
                height={ADSTERRA_BANNERS.BANNER_320x50.height}
                title="Sponsored Banner"
                onImpression={onBannerImpression}
              />
            </div>
          )}

          {activeTab === 'media' ? (
            <MediaGalleryPanel
              messages={messages}
              lang={lang}
              onClose={() => setActiveTab('all')}
            />
          ) : (
            <div className="flex-1 min-h-0 overflow-y-auto px-3 sm:px-6 py-4 bg-white">
              {/* Messenger Thread Profile Hero & Quiet Privacy Note */}
              {activeTab === 'all' && (
                <div className="flex flex-col items-center text-center pt-2 pb-4">
                  <Avatar
                    src={activeProfile.avatarURL}
                    name={activeProfile.name}
                    size="xl"
                    online={isActiveOnline}
                  />
                  <h3 className="mt-2.5 text-base font-bold text-[#050505] font-display">
                    {activeProfile.name}
                  </h3>
                  <p className="text-xs text-[#65676B] mt-0.5 max-w-xs">
                    {activeProfile.tagline}
                  </p>
                  {activeProfile.description && (
                    <p className="text-[11px] text-[#8A8D91] mt-1 max-w-sm leading-relaxed">
                      {activeProfile.description}
                    </p>
                  )}
                  <p className="mt-2 text-[11px] text-[#8A8D91] flex items-center gap-1">
                    <Clock className="w-3 h-3 shrink-0" />
                    <span>
                      {lang === 'bn'
                        ? 'গোপনীয়তার জন্য ৬০ মিনিট পর পুরনো মেসেজ মুছে যায় (সর্বশেষ ৪টি থাকে)'
                        : 'Goponiyotar jonno 60 min por purono message muche jay (last 4-ti thake)'}
                    </span>
                  </p>
                </div>
              )}

              {hasMoreMessages && activeTab === 'all' && (
                <div className="flex justify-center pb-3">
                  <button
                    type="button"
                    onClick={() => setMsgLimit((prev) => prev + 60)}
                    className="px-4 py-1.5 text-xs font-semibold text-[#0084FF] bg-[#EBF5FF] hover:bg-[#DCEEFF] rounded-full transition-colors cursor-pointer"
                  >
                    {lang === 'bn' ? 'আগের মেসেজ দেখুন' : 'Ager message dekhun'}
                  </button>
                </div>
              )}

              {/* Default Greeting Bubble if not already saved inside thread */}
              {activeTab === 'all' && !hasSavedGreetingInMessages && (
                <div className="flex items-end gap-2 max-w-[85%] sm:max-w-lg mb-3">
                  <Avatar src={activeProfile.avatarURL} name={activeProfile.name} size="sm" />
                  <div className="space-y-1">
                    <div
                      className={`text-[15px] sm:text-sm leading-relaxed px-4 py-2.5 rounded-[20px] rounded-bl-[6px] ${
                        romanticMode
                          ? 'bg-[#FDF2F5] text-[#2D161E]'
                          : 'bg-[#F0F2F5] text-[#050505]'
                      }`}
                    >
                      {activeGreetingText}
                    </div>
                  </div>
                </div>
              )}

              {loadingChat ? (
                <div className="py-12 text-center text-sm text-[#65676B]">
                  {lang === 'bn' ? 'মেসেজ লোড হচ্ছে...' : 'Message load hocche...'}
                </div>
              ) : timeline.length === 0 && activeTab === 'announcements' ? (
                <div className="py-12 text-center text-sm text-[#65676B]">
                  {lang === 'bn'
                    ? 'এখনো কোনো সাধারণ বার্তা প্রকাশ করা হয়নি।'
                    : 'Ekhono kono barta prokash kora hoyni.'}
                </div>
              ) : (
                <div className="flex flex-col">
                  {timeline.map((item, idx) => {
                    if (item.kind === 'broadcast') {
                      const b = item.data;
                      return (
                        <div key={`b-${b.id}`} className="flex justify-center my-3">
                          <div className="w-full max-w-lg bg-[#F0F2F5]/75 border border-[#E4E6EB] rounded-2xl p-4">
                            <div className="flex items-center justify-between gap-2 text-xs text-[#0084FF] font-semibold mb-1.5">
                              <span className="inline-flex items-center gap-1.5">
                                <Megaphone className="w-3.5 h-3.5 shrink-0" />
                                <span>{getCategoryLabel(b.category, lang)}</span>
                              </span>
                              <span className="text-[#65676B] tabular-nums font-normal">
                                {formatMessageTime(b.createdAt, lang)}
                              </span>
                            </div>
                            <h3 className="text-sm font-bold text-[#050505]">{b.title}</h3>
                            <p className="mt-1 text-sm text-[#050505]/90 leading-relaxed whitespace-pre-wrap">
                              {b.text}
                            </p>
                          </div>
                        </div>
                      );
                    }

                    const m = item.data;
                    const isOwn = m.senderRole === 'client';
                    const prevItem = idx > 0 ? timeline[idx - 1] : null;
                    const nextItem = idx < timeline.length - 1 ? timeline[idx + 1] : null;
                    const prevSameSide = Boolean(
                      prevItem &&
                        prevItem.kind === 'message' &&
                        (prevItem.data.senderRole === 'client') === isOwn &&
                        item.sortMs - prevItem.sortMs < 3 * 60 * 1000,
                    );
                    const nextSameSide = Boolean(
                      nextItem &&
                        nextItem.kind === 'message' &&
                        (nextItem.data.senderRole === 'client') === isOwn &&
                        nextItem.sortMs - item.sortMs < 3 * 60 * 1000,
                    );

                    const ownRadiusClass =
                      prevSameSide && nextSameSide
                        ? 'rounded-[20px] rounded-tr-[6px] rounded-br-[6px]'
                        : prevSameSide
                          ? 'rounded-[20px] rounded-tr-[6px]'
                          : nextSameSide
                            ? 'rounded-[20px] rounded-br-[6px]'
                            : 'rounded-[20px]';

                    const incomingRadiusClass =
                      prevSameSide && nextSameSide
                        ? 'rounded-[20px] rounded-tl-[6px] rounded-bl-[6px]'
                        : prevSameSide
                          ? 'rounded-[20px] rounded-tl-[6px]'
                          : nextSameSide
                            ? 'rounded-[20px] rounded-bl-[6px]'
                            : 'rounded-[20px]';

                    if (isOwn) {
                      const isLastSeen = lastSeenClientMsgId === m.id;
                      const isLastSentPending =
                        lastClientMsgId === m.id && lastClientMsgId !== lastSeenClientMsgId;
                      return (
                        <div key={`m-${m.id}`} className={prevSameSide ? 'mt-0.5' : 'mt-3'}>
                          <SwipeableMessageRow
                            messageId={m.id}
                            isOwn={true}
                            isHighlighted={highlightedMsgId === m.id}
                            onSwipeReply={() => handleSelectReply(m)}
                          >
                            <div className="group flex justify-end items-end gap-1.5">
                              <button
                                type="button"
                                onClick={() => handleSelectReply(m)}
                                  aria-label={lang === 'bn' ? 'রিপ্লাই করুন' : 'Reply korun'}
                                  title={lang === 'bn' ? 'রিপ্লাই করুন' : 'Reply korun'}
                                  className="opacity-70 sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100 w-7 h-7 rounded-full flex items-center justify-center text-[#65676B] hover:text-[#0084FF] hover:bg-[#F0F2F5] transition-all cursor-pointer shrink-0 self-center"
                                >
                                  <Reply className="w-3.5 h-3.5" />
                                </button>

                                <div className="max-w-[78%] sm:max-w-lg flex flex-col items-end">
                                  <div
                                    className={`bg-gradient-to-br text-white px-3.5 py-2 shadow-2xs ${ownRadiusClass} ${
                                      romanticMode
                                        ? 'from-[#E11D48] via-[#DB2777] to-[#7C3AED]'
                                        : 'from-[#0084FF] via-[#4F46E5] to-[#7C3AED]'
                                    }`}
                                  >
                                    <MediaMessageContent
                                      message={m}
                                      isOwn={true}
                                      lang={lang}
                                      onJumpToMessage={handleJumpToMessage}
                                    />
                                  </div>

                                  {(!nextSameSide || isLastSeen || isLastSentPending) && (
                                    <div className="flex items-center gap-1.5 px-1 mt-1">
                                      {!nextSameSide && (
                                        <span className="text-[10px] text-[#8A8D91] tabular-nums">
                                          {formatMessageTime(m.createdAt, lang)}
                                        </span>
                                      )}
                                      {isLastSeen && (
                                        <span
                                          className={`inline-flex items-center gap-1 text-[10px] font-medium ${
                                            romanticMode ? 'text-[#E11D48]' : 'text-[#0084FF]'
                                          }`}
                                          title={lang === 'bn' ? 'দেখেছেন' : 'Dekhechen'}
                                        >
                                          <Avatar
                                            src={activeProfile.avatarURL}
                                            name={activeProfile.name}
                                            size="xs"
                                          />
                                          <span>{lang === 'bn' ? 'দেখেছেন' : 'Dekhechen'}</span>
                                        </span>
                                      )}
                                      {isLastSentPending && (
                                        <span className="inline-flex items-center gap-0.5 text-[10px] text-[#8A8D91]">
                                          <Check className="w-3 h-3 shrink-0" />
                                          <span>{lang === 'bn' ? 'পাঠানো হয়েছে' : 'Pathano hoyeche'}</span>
                                        </span>
                                      )}
                                    </div>
                                  )}
                                </div>
                              </div>
                            </SwipeableMessageRow>
                          </div>
                        );
                      }

                      return (
                        <div key={`m-${m.id}`} className={prevSameSide ? 'mt-0.5' : 'mt-3'}>
                          <SwipeableMessageRow
                            messageId={m.id}
                            isOwn={false}
                            isHighlighted={highlightedMsgId === m.id}
                            onSwipeReply={() => handleSelectReply(m)}
                          >
                            <div className="group flex items-end gap-2 max-w-[85%] sm:max-w-lg">
                              {!nextSameSide ? (
                                <Avatar
                                  src={activeProfile.avatarURL}
                                  name={activeProfile.name}
                                  size="sm"
                                />
                              ) : (
                                <div className="w-8 shrink-0" aria-hidden="true" />
                              )}
                              <div className="flex items-center gap-1.5 min-w-0">
                                <div>
                                  <div
                                    className={`px-3.5 py-2 ${incomingRadiusClass} ${
                                      romanticMode
                                        ? 'bg-[#FDF2F5] text-[#2D161E]'
                                        : 'bg-[#F0F2F5] text-[#050505]'
                                    }`}
                                  >
                                    <MediaMessageContent
                                      message={m}
                                      isOwn={false}
                                      lang={lang}
                                      onJumpToMessage={handleJumpToMessage}
                                    />
                                  </div>
                                  {!nextSameSide && (
                                    <div className="flex items-center gap-2 px-1 mt-1">
                                      <span className="text-[10px] text-[#8A8D91] tabular-nums">
                                        {formatMessageTime(m.createdAt, lang)}
                                      </span>
                                    </div>
                                  )}
                                </div>

                                <button
                                  type="button"
                                  onClick={() => handleSelectReply(m)}
                                  aria-label={lang === 'bn' ? 'রিপ্লাই করুন' : 'Reply korun'}
                                  title={lang === 'bn' ? 'রিপ্লাই করুন' : 'Reply korun'}
                                className={`opacity-70 sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100 w-7 h-7 rounded-full flex items-center justify-center text-[#65676B] transition-all cursor-pointer shrink-0 ${
                                  romanticMode
                                    ? 'hover:text-[#E11D48] hover:bg-rose-50'
                                    : 'hover:text-[#0084FF] hover:bg-[#F0F2F5]'
                                }`}
                              >
                                <Reply className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        </SwipeableMessageRow>
                      </div>
                    );
                  })}
                </div>
              )}

              {activeTab === 'all' && isAiTyping && (
                <div className="flex items-end gap-2 max-w-xs mt-3">
                  <Avatar src={activeProfile.avatarURL} name={activeProfile.name} size="sm" />
                  <div
                    className={`px-4 py-3 rounded-[20px] rounded-bl-[6px] inline-flex items-center gap-1.5 ${
                      romanticMode ? 'bg-[#FDF2F5]' : 'bg-[#F0F2F5]'
                    }`}
                  >
                    <span
                      className={`w-2 h-2 rounded-full animate-bounce [animation-delay:0ms] ${
                        romanticMode ? 'bg-[#E11D48]/60' : 'bg-[#8A8D91]'
                      }`}
                    />
                    <span
                      className={`w-2 h-2 rounded-full animate-bounce [animation-delay:150ms] ${
                        romanticMode ? 'bg-[#E11D48]/60' : 'bg-[#8A8D91]'
                      }`}
                    />
                    <span
                      className={`w-2 h-2 rounded-full animate-bounce [animation-delay:300ms] ${
                        romanticMode ? 'bg-[#E11D48]/60' : 'bg-[#8A8D91]'
                      }`}
                    />
                  </div>
                </div>
              )}

              <div ref={scrollBottomRef} />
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
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#0084FF] text-white hover:bg-[#0073E6] font-medium cursor-pointer transition-colors"
                  >
                    <RefreshCw className="w-3 h-3" />
                    <span>{lang === 'bn' ? 'আবার চেষ্টা করুন' : 'Abar chesta korun'}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setAiErrorNotice(null)}
                  aria-label={lang === 'bn' ? 'বন্ধ করুন' : 'Bondho korun'}
                  className="p-1 rounded-full text-rose-600 hover:bg-rose-100 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}

          {/* Messenger Media + Text Composer */}
          <ChatComposer
            user={user}
            threadId={activeThreadId}
            lang={lang}
            romanticMode={romanticMode}
            replyingTo={replyingTo}
            onCancelReply={() => setReplyingTo(null)}
            placeholder={
              lang === 'bn'
                ? `${activeProfile.name}-কে মেসেজ লিখুন, ভয়েস বা ছবি পাঠান...`
                : `${activeProfile.name}-ke message likhun, voice ba chobi pathan...`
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

      {/* Locked Call & Premium 200 BDT Modal */}
      {callModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          onClick={() => setCallModalOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className={`w-full max-w-sm bg-white rounded-3xl shadow-2xl border overflow-hidden p-5 sm:p-6 space-y-4 ${
              romanticMode ? 'border-rose-200' : 'border-slate-200'
            }`}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div
                  className={`w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 ${
                    romanticMode
                      ? 'bg-rose-50 text-[#E11D48]'
                      : 'bg-blue-50 text-[#0084FF]'
                  }`}
                >
                  <Lock className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-base font-bold text-slate-900 truncate">
                    {lang === 'bn' ? 'অডিও ও ভিডিও কল (লক করা)' : 'Audio o Video Call (Lock kora)'}
                  </h3>
                  <p className="text-xs text-slate-500 truncate">{activeProfile.name}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setCallModalOpen(false)}
                className="w-8 h-8 rounded-full flex items-center justify-center text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div
              className={`rounded-2xl p-4 border text-xs leading-relaxed space-y-2 ${
                romanticMode
                  ? 'bg-[#FFF5F7] border-rose-200/70 text-[#3B1824]'
                  : 'bg-slate-50 border-slate-200 text-slate-700'
              }`}
            >
              <p className="font-semibold text-sm">
                {lang === 'bn'
                  ? `কল অপশন আনলক করতে ${billingSettings.premiumFeeBdt} টাকা দিয়ে প্রিমিয়াম নিতে হবে।`
                  : `Call option unlock korte ${billingSettings.premiumFeeBdt} taka diye Premium nite hobe.`}
              </p>
              <p className="text-slate-600">
                {lang === 'bn'
                  ? 'বর্তমানে কল অপশন লক করা আছে। তবে আপনি একদম ফ্রিতে টেক্সট, ছবি, ভয়েস এবং ভিডিও ক্লিপ পাঠাতে পারবেন।'
                  : 'Bortomane call option lock kora ache. Tobe apni ekdom free-te text, chobi, voice ar video clip pathate parben.'}
              </p>
            </div>

            {premiumRequested && (
              <div className="rounded-2xl bg-amber-50 border border-amber-200 p-3.5 text-xs text-amber-900 font-medium leading-relaxed text-center">
                {billingSettings.comingSoonMessage ||
                  (lang === 'bn'
                    ? 'কিছুদিন পর চালু হবে — অনুগ্রহ করে কিছুদিন অপেক্ষা করুন'
                    : 'Kichudin por chalu hobe — doya kore kichudin opekha korun')}
              </div>
            )}

            <div className="flex items-center gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => setCallModalOpen(false)}
                className="flex-1 min-h-[42px] px-4 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl cursor-pointer"
              >
                {lang === 'bn' ? 'বন্ধ করুন' : 'Bondho Korun'}
              </button>
              <button
                type="button"
                onClick={() => setPremiumRequested(true)}
                className={`flex-1 min-h-[42px] px-4 py-2 text-xs font-semibold text-white rounded-xl cursor-pointer shadow-xs ${
                  romanticMode
                    ? 'bg-gradient-to-r from-[#E11D48] via-[#DB2777] to-[#7C3AED] hover:opacity-95'
                    : 'bg-[#0084FF] hover:bg-[#0073E6]'
                }`}
              >
                {lang === 'bn'
                  ? `প্রিমিয়াম নিন (৳${billingSettings.premiumFeeBdt})`
                  : `Premium Nin (৳${billingSettings.premiumFeeBdt})`}
              </button>
            </div>
          </div>
        </div>
      )}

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
