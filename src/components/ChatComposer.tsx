import React, { useEffect, useRef, useState } from 'react';
import { User } from 'firebase/auth';
import {
  Clock,
  ExternalLink,
  FileAudio,
  Film,
  FolderOpen,
  Image as ImageIcon,
  Link2,
  Mic,
  PlayCircle,
  RefreshCw,
  Reply,
  Send,
  ShieldAlert,
  Sparkles,
  Square,
  Volume2,
  X,
} from 'lucide-react';
import { FIELD_LIMITS, Language, MessageType, ReplyTarget } from '../types';
import { formatLinkDomain, isSafeHttpsLink } from '../utils/linkRotation';
import {
  convertVoiceToGoogleFemaleVoice,
  detectMediaKindFromMagicBytes,
  encodePcmFloat32ToWavBlob,
  generateGoogleFemaleVoiceFromText,
  inferMediaMimeType,
  isSafeMediaUrl,
  probeVideoPlayableMetadata,
  uploadAudioWithFallback,
  uploadChatPhotoWithFallback,
  uploadChatVideoWithFallback,
} from '../utils/media';
import { VideoPlayerModal } from './VideoPlayerModal';

export interface SponsoredGateProps {
  active: boolean;
  linkUrl: string;
  messagesSentInCycle: number;
  messagesBeforeLink: number;
  minStaySeconds?: number;
  onLinkVisited: () => Promise<void> | void;
}

interface ChatComposerProps {
  user: User;
  threadId: string;
  lang: Language;
  placeholder: string;
  romanticMode?: boolean;
  enableFemaleVoiceOption?: boolean;
  replyingTo?: ReplyTarget | null;
  onCancelReply?: () => void;
  sponsoredGate?: SponsoredGateProps;
  onSendPayload: (payload: {
    messageType: MessageType;
    text: string;
    mediaUrl?: string;
    mediaMimeType?: string;
    replyTo?: ReplyTarget | null;
  }) => Promise<void>;
}

const AUDIO_MIME_CANDIDATES = [
  'audio/webm;codecs=opus',
  'audio/webm',
  'audio/mp4',
  'audio/ogg;codecs=opus',
  'audio/ogg',
];

function isBackendUnavailableError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  return (
    err.message.includes('BACKEND_HTML_RESPONSE') ||
    err.message.includes('Failed to fetch') ||
    err.message.includes('Load failed') ||
    err.message.includes('NetworkError')
  );
}

function mergeFloat32Chunks(chunks: Float32Array[], totalLength: number): Float32Array {
  const out = new Float32Array(totalLength);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}

function downsampleTo16kHz(samples: Float32Array, inputSampleRate: number): Float32Array {
  const targetRate = 16000;
  if (inputSampleRate <= targetRate) return samples;
  const ratio = inputSampleRate / targetRate;
  const newLength = Math.max(1, Math.floor(samples.length / ratio));
  const result = new Float32Array(newLength);
  for (let i = 0; i < newLength; i += 1) {
    result[i] = samples[Math.min(samples.length - 1, Math.floor(i * ratio))];
  }
  return result;
}

export const ChatComposer: React.FC<ChatComposerProps> = ({
  user,
  threadId,
  lang,
  placeholder,
  romanticMode = true,
  enableFemaleVoiceOption = false,
  replyingTo = null,
  onCancelReply,
  sponsoredGate,
  onSendPayload,
}) => {
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [uploadingLabel, setUploadingLabel] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [femaleVoiceEnabled, setFemaleVoiceEnabled] = useState(enableFemaleVoiceOption);

  // Instant Mic Permission Popup Modal
  const [micPermPopupOpen, setMicPermPopupOpen] = useState(false);
  const [micPermReason, setMicPermReason] = useState<'denied' | 'unsupported' | 'unavailable'>(
    'denied',
  );

  // Unified Pic/Video/Audio link popover
  const [showLinkInput, setShowLinkInput] = useState(false);
  const [linkUrl, setLinkUrl] = useState('');
  const [linkType, setLinkType] = useState<'image' | 'video' | 'audio'>('video');

  // Pre-send Watch & Send Video Player state
  const [pendingVideoPreview, setPendingVideoPreview] = useState<{
    file: File;
    mimeType: string;
    objectUrl: string;
    subtitle: string;
  } | null>(null);

  // Strict 20-second Sponsored Link Stay Tracker
  const [visitState, setVisitState] = useState<{
    active: boolean;
    accumulatedAwayMs: number;
    liveTotalMs: number;
    returnedEarly: boolean;
    completing: boolean;
  }>({
    active: false,
    accumulatedAwayMs: 0,
    liveTotalMs: 0,
    returnedEarly: false,
    completing: false,
  });
  const awayStartedAtRef = useRef<number | null>(null);
  const completingGateRef = useRef(false);
  const sponsoredGateRef = useRef(sponsoredGate);
  useEffect(() => {
    sponsoredGateRef.current = sponsoredGate;
  }, [sponsoredGate]);

  // Voice Recorder state (MediaRecorder + PCM AudioContext fallback)
  const [isRecording, setIsRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const pcmRecorderRef = useRef<{
    stop: (cancel: boolean) => Promise<void>;
  } | null>(null);
  const recordTimerRef = useRef<number | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const cancelledRecordRef = useRef(false);

  const picVideoInputRef = useRef<HTMLInputElement | null>(null);
  const videoInputRef = useRef<HTMLInputElement | null>(null);
  const fileManagerInputRef = useRef<HTMLInputElement | null>(null);
  const audioInputRef = useRef<HTMLInputElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    if (replyingTo) {
      window.setTimeout(() => {
        textareaRef.current?.focus();
      }, 40);
    }
  }, [replyingTo]);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(128, Math.max(44, el.scrollHeight))}px`;
  }, [draft, placeholder, isRecording]);

  useEffect(() => {
    return () => {
      if (recordTimerRef.current) window.clearInterval(recordTimerRef.current);
      streamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  useEffect(() => {
    const activeUrl = pendingVideoPreview?.objectUrl;
    return () => {
      if (activeUrl) {
        URL.revokeObjectURL(activeUrl);
      }
    };
  }, [pendingVideoPreview?.objectUrl]);

  const isGateBlocking = Boolean(
    sponsoredGate?.active && sponsoredGate.linkUrl && isSafeHttpsLink(sponsoredGate.linkUrl),
  );
  const minStaySeconds = Math.max(0, sponsoredGate?.minStaySeconds ?? 20);
  const targetAwayMs = minStaySeconds * 1000;
  const gateStorageKey = `bartaconnect_gate_${user.uid}`;

  useEffect(() => {
    completingGateRef.current = false;
    awayStartedAtRef.current = null;
    if (!isGateBlocking || !sponsoredGate?.linkUrl) {
      setVisitState({
        active: false,
        accumulatedAwayMs: 0,
        liveTotalMs: 0,
        returnedEarly: false,
        completing: false,
      });
      return;
    }

    let restoredMs = 0;
    try {
      const raw = window.localStorage.getItem(gateStorageKey);
      if (raw) {
        const parsed = JSON.parse(raw) as { linkUrl?: string; awayMs?: number };
        if (parsed.linkUrl === sponsoredGate.linkUrl && typeof parsed.awayMs === 'number') {
          restoredMs = Math.max(0, Math.min(targetAwayMs, parsed.awayMs));
        }
      }
    } catch {
      restoredMs = 0;
    }

    setVisitState({
      active: restoredMs > 0,
      accumulatedAwayMs: restoredMs,
      liveTotalMs: restoredMs,
      returnedEarly: restoredMs > 0 && restoredMs < targetAwayMs,
      completing: false,
    });
  }, [isGateBlocking, sponsoredGate?.linkUrl, gateStorageKey, targetAwayMs]);

  useEffect(() => {
    if (!isGateBlocking || !visitState.active || !sponsoredGate?.linkUrl) return;
    const activeUrl = sponsoredGate.linkUrl;

    const persistProgress = (awayMs: number) => {
      try {
        window.localStorage.setItem(
          gateStorageKey,
          JSON.stringify({ linkUrl: activeUrl, awayMs }),
        );
      } catch {
        // Ignore storage quota issues
      }
    };

    const completeStep = async () => {
      if (completingGateRef.current) return;
      completingGateRef.current = true;
      awayStartedAtRef.current = null;
      setVisitState((prev) => ({
        ...prev,
        liveTotalMs: targetAwayMs,
        accumulatedAwayMs: targetAwayMs,
        returnedEarly: false,
        completing: true,
      }));
      try {
        window.localStorage.removeItem(gateStorageKey);
      } catch {
        // Ignore
      }
      try {
        await sponsoredGateRef.current?.onLinkVisited();
      } catch (err) {
        console.error('Complete link step failed:', err);
        completingGateRef.current = false;
        setVisitState((prev) => ({ ...prev, completing: false }));
      }
    };

    const syncClock = (userJustReturned: boolean) => {
      if (completingGateRef.current) return;
      const isAway = document.visibilityState === 'hidden' || !document.hasFocus();
      const now = Date.now();

      setVisitState((prev) => {
        if (!prev.active || completingGateRef.current) return prev;

        if (isAway) {
          if (awayStartedAtRef.current === null) {
            awayStartedAtRef.current = now;
          }
          const sessionElapsed = now - awayStartedAtRef.current;
          const total = prev.accumulatedAwayMs + sessionElapsed;
          if (total >= targetAwayMs) {
            void completeStep();
            return {
              ...prev,
              liveTotalMs: targetAwayMs,
              returnedEarly: false,
            };
          }
          persistProgress(total);
          return {
            ...prev,
            liveTotalMs: total,
            returnedEarly: false,
          };
        }

        if (awayStartedAtRef.current !== null) {
          const sessionElapsed = now - awayStartedAtRef.current;
          awayStartedAtRef.current = null;
          const total = prev.accumulatedAwayMs + sessionElapsed;
          if (total >= targetAwayMs) {
            void completeStep();
            return {
              ...prev,
              accumulatedAwayMs: targetAwayMs,
              liveTotalMs: targetAwayMs,
              returnedEarly: false,
            };
          }
          persistProgress(total);
          return {
            ...prev,
            accumulatedAwayMs: total,
            liveTotalMs: total,
            returnedEarly: true,
          };
        }

        if (userJustReturned && prev.accumulatedAwayMs < targetAwayMs) {
          return {
            ...prev,
            returnedEarly: true,
          };
        }
        return prev;
      });
    };

    const handleVisibilityOrBlur = () => {
      const isAway = document.visibilityState === 'hidden' || !document.hasFocus();
      syncClock(!isAway);
    };

    const intervalId = window.setInterval(() => {
      syncClock(false);
    }, 500);

    document.addEventListener('visibilitychange', handleVisibilityOrBlur);
    window.addEventListener('blur', handleVisibilityOrBlur);
    window.addEventListener('focus', handleVisibilityOrBlur);

    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', handleVisibilityOrBlur);
      window.removeEventListener('blur', handleVisibilityOrBlur);
      window.removeEventListener('focus', handleVisibilityOrBlur);
    };
  }, [isGateBlocking, visitState.active, sponsoredGate?.linkUrl, gateStorageKey, targetAwayMs]);

  const staySecondsDone = Math.min(minStaySeconds, Math.floor(visitState.liveTotalMs / 1000));
  const staySecondsRemaining = Math.max(0, minStaySeconds - staySecondsDone);

  const gateBlockedMessage =
    lang === 'bn'
      ? `পরবর্তী মেসেজ পাঠাতে ডানের "লিংক ওপেন করুন" বাটনে ক্লিক করে লিংকটিতে অন্তত ${minStaySeconds} সেকেন্ড থাকুন।`
      : `Poroborti message pathate "Link Open Korun" button-e click kore link-e ontoto ${minStaySeconds} second thakun.`;

  const handleOpenSponsoredLinkClick = () => {
    setErrorMsg(null);
    if (minStaySeconds <= 0) {
      if (!completingGateRef.current) {
        completingGateRef.current = true;
        void sponsoredGate?.onLinkVisited();
      }
      return;
    }
    awayStartedAtRef.current = Date.now();
    setVisitState((prev) => ({
      ...prev,
      active: true,
      returnedEarly: false,
    }));
  };

  const dispatchWithReply = async (payload: {
    messageType: MessageType;
    text: string;
    mediaUrl?: string;
    mediaMimeType?: string;
  }) => {
    await onSendPayload({
      ...payload,
      replyTo: replyingTo,
    });
    if (replyingTo) {
      onCancelReply?.();
    }
  };

  const dispatchAudioBlob = async (blob: Blob, rawMime: string, caption: string) => {
    if (enableFemaleVoiceOption && femaleVoiceEnabled) {
      setUploadingLabel(
        lang === 'bn'
          ? 'একক নারী কণ্ঠে রূপান্তর হচ্ছে...'
          : 'Ekok nari konthe rupantor hochhe...',
      );
      try {
        const converted = await convertVoiceToGoogleFemaleVoice({
          file: blob,
          mimeType: rawMime,
          threadId,
          user,
          voiceName: 'Kore',
        });
        await dispatchWithReply({
          messageType: 'audio',
          text: caption,
          mediaUrl: converted.url,
          mediaMimeType: converted.mimeType,
        });
        return;
      } catch {
        // Always fall back cleanly to sending the recorded/selected audio directly
      }
    }

    setUploadingLabel(lang === 'bn' ? 'ভয়েস পাঠানো হচ্ছে...' : 'Voice pathano hochhe...');
    const uploaded = await uploadAudioWithFallback({
      file: blob,
      mimeType: rawMime,
      threadId,
      user,
    });
    await dispatchWithReply({
      messageType: 'audio',
      text: caption,
      mediaUrl: uploaded.url,
      mediaMimeType: uploaded.mimeType,
    });
  };

  const handleSendText = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (isGateBlocking) {
      setErrorMsg(gateBlockedMessage);
      return;
    }
    const trimmed = draft.trim();
    if (!trimmed || sending || uploadingLabel) return;

    setSending(true);
    setErrorMsg(null);
    try {
      await dispatchWithReply({
        messageType: 'text',
        text: trimmed,
      });
      setDraft('');
    } catch (err) {
      console.error('Send text failed:', err);
      const errDetail = err instanceof Error && err.message ? err.message : '';
      setErrorMsg(
        errDetail && !errDetail.includes('<')
          ? errDetail
          : lang === 'bn'
            ? 'মেসেজ পাঠানো যায়নি। অনুগ্রহ করে আবার চেষ্টা করুন।'
            : 'Message pathano jayni. Abar try korun.',
      );
    } finally {
      setSending(false);
    }
  };

  const sendSelectedMediaFile = async (
    file: File,
    kind: 'image' | 'video',
    resolvedMime: string,
  ) => {
    const isVideo = kind === 'video';
    const maxBytes = isVideo ? 200 * 1024 * 1024 : 15 * 1024 * 1024;
    if (file.size > maxBytes) {
      setErrorMsg(
        lang === 'bn'
          ? isVideo
            ? 'ভিডিও ফাইল সর্বোচ্চ ২০০ মেগাবাইট হতে পারবে।'
            : 'ছবি ফাইল সর্বোচ্চ ১৫ মেগাবাইট হতে পারবে।'
          : isVideo
            ? 'Video file sorbochho 200 MB hote parbe.'
            : 'Chobi file sorbochho 15 MB hote parbe.',
      );
      return;
    }

    setErrorMsg(null);
    setUploadingLabel(
      lang === 'bn'
        ? isVideo
          ? 'ভিডিও আপলোড হচ্ছে...'
          : 'ছবি প্রস্তুত করে পাঠানো হচ্ছে...'
        : isVideo
          ? 'Video upload hochhe...'
          : 'Chobi prostut kore pathano hochhe...',
    );

    try {
      if (!isVideo) {
        const uploaded = await uploadChatPhotoWithFallback({
          file,
          threadId,
          user,
        });
        await dispatchWithReply({
          messageType: 'image',
          text: draft.trim(),
          mediaUrl: uploaded.url,
          mediaMimeType: uploaded.mimeType,
        });
        setDraft('');
      } else {
        const uploaded = await uploadChatVideoWithFallback({
          file,
          mimeType: resolvedMime || 'video/mp4',
          threadId,
          user,
          onProgress: (pct) => {
            setUploadingLabel(
              lang === 'bn'
                ? `ভিডিও আপলোড হচ্ছে... ${pct}%`
                : `Video upload hochhe... ${pct}%`,
            );
          },
        });
        await dispatchWithReply({
          messageType: 'video',
          text: draft.trim(),
          mediaUrl: uploaded.url,
          mediaMimeType: uploaded.mimeType,
        });
        setDraft('');
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : lang === 'bn'
            ? 'ফাইল আপলোড ব্যর্থ হয়েছে।'
            : 'File upload byartho hoyeche.',
      );
    } finally {
      setUploadingLabel(null);
    }
  };

  const openVideoInPlayerBeforeSend = (file: File, resolvedMime: string) => {
    if (file.size > 200 * 1024 * 1024) {
      setErrorMsg(
        lang === 'bn'
          ? 'ভিডিও ফাইল সর্বোচ্চ ২০০ মেগাবাইট হতে পারবে।'
          : 'Video file sorbochho 200 MB hote parbe.',
      );
      return;
    }
    const sizeMb = (file.size / (1024 * 1024)).toFixed(1);
    const objectUrl = URL.createObjectURL(file);
    setErrorMsg(null);
    setPendingVideoPreview({
      file,
      mimeType: resolvedMime || 'video/mp4',
      objectUrl,
      subtitle: `${file.name || 'Video'} · ${sizeMb} MB`,
    });
  };

  const handlePicOrVideoSelected = async (
    e: React.ChangeEvent<HTMLInputElement>,
    forcedKind?: 'image' | 'video',
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (isGateBlocking) {
      setErrorMsg(gateBlockedMessage);
      return;
    }

    const mime = inferMediaMimeType(file, forcedKind);
    const isVideo = forcedKind === 'video' || mime.startsWith('video/');
    const isImage = !isVideo && (forcedKind === 'image' || mime.startsWith('image/') || !mime);

    if (!isImage && !isVideo) {
      setErrorMsg(
        lang === 'bn'
          ? 'দয়া করে সঠিক ছবি (JPG/PNG/WebP) বা ভিডিও (MP4/WebM/MOV) ফাইল নির্বাচন করুন।'
          : 'Doya kore sothik chobi (JPG/PNG/WebP) ba video (MP4/WebM/MOV) file bachun.',
      );
      return;
    }

    if (isVideo) {
      openVideoInPlayerBeforeSend(file, mime || 'video/mp4');
      return;
    }

    await sendSelectedMediaFile(file, 'image', mime);
  };

  const handleFileManagerSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (isGateBlocking) {
      setErrorMsg(gateBlockedMessage);
      return;
    }

    const inferredMime = inferMediaMimeType(file);
    let detectedKind: 'video' | 'image' | 'audio' | null = inferredMime.startsWith('video/')
      ? 'video'
      : inferredMime.startsWith('image/')
        ? 'image'
        : inferredMime.startsWith('audio/')
          ? 'audio'
          : null;

    if (!detectedKind) {
      detectedKind = await detectMediaKindFromMagicBytes(file);
    }
    if (!detectedKind && (await probeVideoPlayableMetadata(file))) {
      detectedKind = 'video';
    }

    if (detectedKind === 'video') {
      openVideoInPlayerBeforeSend(
        file,
        inferredMime.startsWith('video/') ? inferredMime : 'video/mp4',
      );
      return;
    }

    if (detectedKind === 'image') {
      await sendSelectedMediaFile(file, 'image', inferredMime || 'image/jpeg');
      return;
    }

    if (detectedKind === 'audio') {
      if (file.size > 15 * 1024 * 1024) {
        setErrorMsg(
          lang === 'bn'
            ? 'অডিও ফাইল সর্বোচ্চ ১৫ মেগাবাইট হতে পারবে।'
            : 'Audio file sorbochho 15 MB hote parbe.',
        );
        return;
      }
      setErrorMsg(null);
      try {
        await dispatchAudioBlob(file, inferredMime || 'audio/mpeg', draft.trim());
        setDraft('');
      } catch (err) {
        setErrorMsg(
          err instanceof Error
            ? err.message
            : lang === 'bn'
              ? 'অডিও পাঠানো ব্যর্থ হয়েছে।'
              : 'Audio pathano byartho hoyeche.',
        );
      } finally {
        setUploadingLabel(null);
      }
      return;
    }

    setErrorMsg(
      lang === 'bn'
        ? 'নির্বাচিত ফাইলটি ভিডিও, ছবি বা অডিও ফরম্যাটের নয়। অনুগ্রহ করে ডাউনলোড করা ভিডিও, ছবি বা অডিও ফাইল দিন।'
        : 'Nirbachito file-ti video, chobi ba audio format-er noy.',
    );
  };

  const handleAudioFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (isGateBlocking) {
      setErrorMsg(gateBlockedMessage);
      return;
    }

    const mime = inferMediaMimeType(file) || 'audio/mpeg';
    if (!mime.startsWith('audio/')) {
      setErrorMsg(
        lang === 'bn'
          ? 'দয়া করে একটি অডিও ফাইল (MP3/WAV/M4A/OGG) নির্বাচন করুন।'
          : 'Doya kore ekti audio file (MP3/WAV/M4A/OGG) bachun.',
      );
      return;
    }

    if (file.size > 15 * 1024 * 1024) {
      setErrorMsg(
        lang === 'bn'
          ? 'অডিও ফাইল সর্বোচ্চ ১৫ মেগাবাইট হতে পারবে।'
          : 'Audio file sorbochho 15 MB hote parbe.',
      );
      return;
    }

    setErrorMsg(null);
    try {
      await dispatchAudioBlob(file, mime, draft.trim());
      setDraft('');
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : lang === 'bn'
            ? 'অডিও পাঠানো ব্যর্থ হয়েছে।'
            : 'Audio pathano byartho hoyeche.',
      );
    } finally {
      setUploadingLabel(null);
    }
  };

  const startPcmFallbackRecorder = (stream: MediaStream) => {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) {
      throw new Error('Audio recording unavailable');
    }

    const ctx = new AudioCtx();
    const source = ctx.createMediaStreamSource(stream);
    const processor = ctx.createScriptProcessor(4096, 1, 1);
    const chunks: Float32Array[] = [];
    let totalSamples = 0;

    processor.onaudioprocess = (ev) => {
      const channel = ev.inputBuffer.getChannelData(0);
      chunks.push(new Float32Array(channel));
      totalSamples += channel.length;
    };

    source.connect(processor);
    processor.connect(ctx.destination);

    pcmRecorderRef.current = {
      stop: async (cancel: boolean) => {
        try {
          processor.disconnect();
          source.disconnect();
        } catch {
          // Ignore
        }
        stream.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
        if (recordTimerRef.current) {
          window.clearInterval(recordTimerRef.current);
          recordTimerRef.current = null;
        }
        const inputRate = ctx.sampleRate || 44100;
        void ctx.close().catch(() => {});
        pcmRecorderRef.current = null;
        setIsRecording(false);
        setRecordSeconds(0);

        if (cancel || totalSamples < 1000) {
          if (!cancel) {
            setErrorMsg(
              lang === 'bn'
                ? 'ভয়েস রেকর্ড খুব ছোট বা খালি ছিল। অন্তত ১-২ সেকেন্ড কথা বলে পাঠান।'
                : 'Voice record khub choto ba khali chilo. Ontoto 1-2 second kotha bole pathan.',
            );
          }
          return;
        }

        const merged = mergeFloat32Chunks(chunks, totalSamples);
        const downsampled = downsampleTo16kHz(merged, inputRate);
        const wavBlob = encodePcmFloat32ToWavBlob(downsampled, Math.min(inputRate, 16000));

        try {
          await dispatchAudioBlob(wavBlob, 'audio/wav', '');
        } catch (err) {
          setErrorMsg(
            err instanceof Error
              ? err.message
              : lang === 'bn'
                ? 'ভয়েস মেসেজ পাঠানো যায়নি।'
                : 'Voice message pathano jayni.',
          );
        } finally {
          setUploadingLabel(null);
        }
      },
    };
  };

  const startVoiceRecording = async () => {
    if (isGateBlocking) {
      setErrorMsg(gateBlockedMessage);
      return;
    }
    if (isRecording || sending || uploadingLabel) return;
    setErrorMsg(null);

    if (!navigator.mediaDevices?.getUserMedia) {
      setMicPermReason('unsupported');
      setMicPermPopupOpen(true);
      return;
    }

    // Proactively surface clear permission popup immediately if mic permission is already denied
    try {
      if (navigator.permissions?.query) {
        const perm = await navigator.permissions.query({
          name: 'microphone' as PermissionName,
        });
        if (perm.state === 'denied') {
          setMicPermReason('denied');
          setMicPermPopupOpen(true);
          return;
        }
      }
    } catch {
      // Safari / some WebViews throw for permissions.query('microphone'); proceed directly to getUserMedia
    }

    let stream: MediaStream;
    try {
      // Calling getUserMedia triggers browser's native permission popup immediately when in 'prompt' state
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (err) {
      const errName = (err as { name?: string })?.name ?? '';
      if (errName === 'NotFoundError' || errName === 'DevicesNotFoundError') {
        setMicPermReason('unavailable');
      } else {
        setMicPermReason('denied');
      }
      setMicPermPopupOpen(true);
      return;
    }

    setMicPermPopupOpen(false);
    streamRef.current = stream;
    cancelledRecordRef.current = false;

    if (typeof MediaRecorder === 'undefined') {
      try {
        startPcmFallbackRecorder(stream);
        setIsRecording(true);
        setRecordSeconds(0);
        recordTimerRef.current = window.setInterval(() => {
          setRecordSeconds((prev) => prev + 1);
        }, 1000);
      } catch {
        stream.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
        setMicPermReason('unsupported');
        setMicPermPopupOpen(true);
      }
      return;
    }

    try {
      const localChunks: Blob[] = [];
      const preferredMime =
        AUDIO_MIME_CANDIDATES.find((candidate) => MediaRecorder.isTypeSupported(candidate)) || '';

      let recorder: MediaRecorder;
      try {
        recorder = new MediaRecorder(stream, {
          ...(preferredMime ? { mimeType: preferredMime } : {}),
          audioBitsPerSecond: 24000,
        });
      } catch {
        recorder = preferredMime
          ? new MediaRecorder(stream, { mimeType: preferredMime })
          : new MediaRecorder(stream);
      }

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          localChunks.push(ev.data);
        }
      };

      recorder.onstop = () => {
        void (async () => {
          await new Promise((r) => window.setTimeout(r, 60));
          stream.getTracks().forEach((t) => t.stop());
          streamRef.current = null;
          mediaRecorderRef.current = null;
          if (recordTimerRef.current) {
            window.clearInterval(recordTimerRef.current);
            recordTimerRef.current = null;
          }
          setIsRecording(false);
          setRecordSeconds(0);

          if (cancelledRecordRef.current) return;

          const rawMime = recorder.mimeType || preferredMime || 'audio/webm';
          const finalBlob = new Blob(localChunks, { type: rawMime });

          if (localChunks.length === 0 || finalBlob.size < 120) {
            setErrorMsg(
              lang === 'bn'
                ? 'ভয়েস রেকর্ড খুব ছোট বা খালি ছিল। অনুগ্রহ করে অন্তত ১-২ সেকেন্ড কথা বলে পাঠান।'
                : 'Voice record khub choto ba khali chilo. Ontoto 1-2 second kotha bole pathan.',
            );
            return;
          }

          try {
            await dispatchAudioBlob(finalBlob, rawMime, '');
          } catch (err) {
            setErrorMsg(
              err instanceof Error
                ? err.message
                : lang === 'bn'
                  ? 'ভয়েস মেসেজ পাঠানো যায়নি।'
                  : 'Voice message pathano jayni.',
            );
          } finally {
            setUploadingLabel(null);
          }
        })();
      };

      mediaRecorderRef.current = recorder;
      try {
        recorder.start(500);
      } catch {
        recorder.start();
      }
      setIsRecording(true);
      setRecordSeconds(0);
      recordTimerRef.current = window.setInterval(() => {
        setRecordSeconds((prev) => prev + 1);
      }, 1000);
    } catch {
      // Fall back transparently to Web Audio PCM WAV recorder if MediaRecorder failed to initialize
      try {
        startPcmFallbackRecorder(stream);
        setIsRecording(true);
        setRecordSeconds(0);
        recordTimerRef.current = window.setInterval(() => {
          setRecordSeconds((prev) => prev + 1);
        }, 1000);
      } catch {
        stream.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
        setMicPermReason('unsupported');
        setMicPermPopupOpen(true);
      }
    }
  };

  const stopVoiceRecording = (cancel: boolean) => {
    cancelledRecordRef.current = cancel;
    if (pcmRecorderRef.current) {
      void pcmRecorderRef.current.stop(cancel);
      return;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
  };

  const handleSendLink = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isGateBlocking) {
      setErrorMsg(gateBlockedMessage);
      return;
    }
    const cleaned = linkUrl.trim();
    if (!cleaned.startsWith('https://') || !isSafeMediaUrl(cleaned)) {
      setErrorMsg(
        lang === 'bn'
          ? 'সঠিক https:// ছবি, ভিডিও বা অডিও লিংক দিন।'
          : 'Sothik https:// chobi, video ba audio link din.',
      );
      return;
    }

    setSending(true);
    setErrorMsg(null);
    try {
      await dispatchWithReply({
        messageType: linkType,
        text: draft.trim(),
        mediaUrl: cleaned,
        mediaMimeType:
          linkType === 'image'
            ? 'image/jpeg'
            : linkType === 'video'
              ? 'video/mp4'
              : 'audio/mpeg',
      });
      setLinkUrl('');
      setShowLinkInput(false);
      setDraft('');
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : lang === 'bn'
            ? 'মিডিয়া লিংক পাঠানো যায়নি। আবার চেষ্টা করুন।'
            : 'Media link pathano jayni. Abar try korun.',
      );
    } finally {
      setSending(false);
    }
  };

  const formatDuration = (sec: number) => {
    const mins = Math.floor(sec / 60);
    const rem = sec % 60;
    return `${mins}:${rem.toString().padStart(2, '0')}`;
  };

  const handleSendTextAsFemaleVoice = async () => {
    const trimmed = draft.trim();
    if (!trimmed || sending || uploadingLabel) return;
    if (trimmed.length > 1000) {
      setErrorMsg(
        lang === 'bn'
          ? 'ভয়েসে রূপান্তরের জন্য লেখা সর্বোচ্চ ১০০০ অক্ষরের মধ্যে রাখুন।'
          : 'Voice-e rupantorer jonno lekha sorbochho 1000 okkhorer moddhe rakhun.',
      );
      return;
    }

    setErrorMsg(null);
    setUploadingLabel(
      lang === 'bn' ? 'একক নারী কণ্ঠ তৈরি হচ্ছে...' : 'Ekok nari kontho toiri hochhe...',
    );
    try {
      const generated = await generateGoogleFemaleVoiceFromText({
        text: trimmed,
        threadId,
        user,
        voiceName: 'Kore',
      });
      await dispatchWithReply({
        messageType: 'audio',
        text: '',
        mediaUrl: generated.url,
        mediaMimeType: generated.mimeType,
      });
      setDraft('');
    } catch (err) {
      if (isBackendUnavailableError(err)) {
        setErrorMsg(
          lang === 'bn'
            ? 'টেক্সট-টু-নারী-কণ্ঠ AI ফিচারটি শুধু ফুল-স্ট্যাক সার্ভারে চলে। সাধারণ টেক্সট অথবা "ভয়েস" বাটন দিয়ে সরাসরি ভয়েস পাঠান।'
            : 'Ei voice feature server-e chole. Sadharon text ba "Voice" button diye sorasori voice pathan.',
        );
      } else {
        setErrorMsg(
          err instanceof Error
            ? err.message
            : lang === 'bn'
              ? 'নারী কণ্ঠ তৈরি করা যায়নি।'
              : 'Nari kontho toiri kora jayni.',
        );
      }
    } finally {
      setUploadingLabel(null);
    }
  };

  return (
    <>
      <div
        className={`px-2.5 pt-1.5 pb-safe sm:px-4 sm:py-2.5 border-t bg-white shrink-0 space-y-1.5 relative z-20 ${
          romanticMode ? 'border-rose-100' : 'border-[#E4E6EB]'
        }`}
      >
        {errorMsg && (
          <div className="flex items-center justify-between gap-2 text-xs text-red-700 bg-red-50 border border-red-200 rounded-2xl px-3.5 py-2">
            <span className="leading-snug">{errorMsg}</span>
            <button
              type="button"
              onClick={() => setErrorMsg(null)}
              className="min-w-[36px] min-h-[36px] flex items-center justify-center text-red-500 hover:text-red-700 cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {uploadingLabel && (
          <div
            className={`text-xs font-medium rounded-2xl px-3.5 py-2 ${
              romanticMode ? 'text-[#BE123C] bg-rose-50' : 'text-[#0084FF] bg-[#EBF5FF]'
            }`}
          >
            {uploadingLabel}
          </div>
        )}

        {replyingTo && (
          <div
            className={`flex items-center justify-between gap-2.5 pl-3.5 pr-2 py-2 rounded-2xl ${
              romanticMode ? 'bg-[#FDF2F5]' : 'bg-[#F0F2F5]'
            }`}
          >
            <div className="min-w-0 flex-1">
              <p
                className={`flex items-center gap-1.5 text-[11px] font-semibold truncate ${
                  romanticMode ? 'text-[#E11D48]' : 'text-[#0084FF]'
                }`}
              >
                <Reply className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">
                  {lang === 'bn'
                    ? `${replyingTo.senderName}-এর মেসেজে রিপ্লাই`
                    : `${replyingTo.senderName}-er message-e reply`}
                </span>
              </p>
              <p className="text-xs text-[#65676B] truncate mt-0.5">
                {replyingTo.text.trim()
                  ? replyingTo.text
                  : replyingTo.messageType === 'image'
                    ? lang === 'bn'
                      ? '📷 ছবি'
                      : '📷 Chobi'
                    : replyingTo.messageType === 'video'
                      ? lang === 'bn'
                        ? '🎬 ভিডিও'
                        : '🎬 Video'
                      : lang === 'bn'
                        ? '🎤 ভয়েস মেসেজ'
                        : '🎤 Voice message'}
              </p>
            </div>
            <button
              type="button"
              onClick={onCancelReply}
              aria-label={lang === 'bn' ? 'রিপ্লাই বাতিল করুন' : 'Reply batil korun'}
              className="min-w-[36px] min-h-[36px] rounded-full flex items-center justify-center text-[#65676B] hover:text-[#050505] hover:bg-white/80 cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Strict 20-Second Stay Sponsored Link Gate Banner */}
        {isGateBlocking && sponsoredGate && (
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-amber-950 bg-amber-50 border border-amber-200 rounded-2xl px-3.5 py-2">
            <div className="flex items-center gap-2 min-w-0">
              {visitState.active ? (
                <Clock className="w-4 h-4 text-amber-700 shrink-0" />
              ) : (
                <ExternalLink className="w-3.5 h-3.5 text-amber-700 shrink-0" />
              )}
              <span className="leading-snug font-medium">
                {visitState.completing
                  ? lang === 'bn'
                    ? '২০ সেকেন্ড সম্পন্ন! চ্যাট আনলক হচ্ছে...'
                    : '20 second somponno! Chat unlock hochhe...'
                  : visitState.returnedEarly
                    ? lang === 'bn'
                      ? `লিংকে অন্তত ${minStaySeconds} সেকেন্ড থাকতে হবে — হয়েছে ${staySecondsDone}/${minStaySeconds} সেকেন্ড। বাকি ${staySecondsRemaining} সেকেন্ড থাকতে আবার লিংক ওপেন করুন।`
                      : `Link-e ontoto ${minStaySeconds}s thakte hobe — hoyeche ${staySecondsDone}/${minStaySeconds}s. Baki ${staySecondsRemaining}s thakte abar link open korun.`
                    : visitState.active
                      ? lang === 'bn'
                        ? `লিংকে থাকুন: ${staySecondsDone}/${minStaySeconds} সেকেন্ড সম্পন্ন (${staySecondsRemaining} সেকেন্ড বাকি)`
                        : `Link-e thakun: ${staySecondsDone}/${minStaySeconds}s somponno (${staySecondsRemaining}s baki)`
                      : lang === 'bn'
                        ? `${sponsoredGate.messagesSentInCycle}/${sponsoredGate.messagesBeforeLink} মেসেজ হয়েছে — নিচের "লিংক ওপেন করুন" বাটনে ক্লিক করে লিংকে অন্তত ${minStaySeconds} সেকেন্ড থাকুন।`
                        : `${sponsoredGate.messagesSentInCycle}/${sponsoredGate.messagesBeforeLink} message hoyeche — "Link Open Korun" button-e click kore ontoto ${minStaySeconds}s thakun.`}
              </span>
            </div>
            <span className="text-[11px] font-mono text-amber-800 bg-white/90 border border-amber-200 px-2 py-0.5 rounded-lg truncate max-w-[180px]">
              {visitState.active && minStaySeconds > 0
                ? `${staySecondsDone}/${minStaySeconds}s`
                : formatLinkDomain(sponsoredGate.linkUrl)}
            </span>
          </div>
        )}

        {/* Messenger Action Row (Hidden Scrollbar) */}
        {!isRecording && (
          <div className="flex items-center justify-between gap-2 overflow-x-auto no-scrollbar">
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => picVideoInputRef.current?.click()}
                disabled={Boolean(uploadingLabel)}
                title={lang === 'bn' ? 'ছবি পাঠান' : 'Chobi Pathan'}
                aria-label={lang === 'bn' ? 'ছবি পাঠান' : 'Chobi Pathan'}
                className={`min-h-[36px] px-2.5 rounded-full inline-flex items-center justify-center gap-1.5 text-xs font-medium active:scale-95 transition-colors cursor-pointer shrink-0 ${
                  romanticMode
                    ? 'text-[#2D161E] bg-[#FDF2F5] hover:bg-rose-100/80'
                    : 'text-[#050505] bg-[#F0F2F5] hover:bg-[#E4E6EB]'
                }`}
              >
                <ImageIcon
                  className={`w-4 h-4 shrink-0 ${romanticMode ? 'text-[#E11D48]' : 'text-[#0084FF]'}`}
                />
                <span>{lang === 'bn' ? 'ছবি' : 'Chobi'}</span>
              </button>

              <button
                type="button"
                onClick={() => videoInputRef.current?.click()}
                disabled={Boolean(uploadingLabel)}
                title={
                  lang === 'bn'
                    ? 'গ্যালারি থেকে ভিডিও পাঠান (২০০ মেগাবাইট পর্যন্ত)'
                    : 'Gallery theke video pathan (200 MB porjonto)'
                }
                aria-label={lang === 'bn' ? 'ভিডিও পাঠান' : 'Video Pathan'}
                className={`min-h-[36px] px-2.5 rounded-full inline-flex items-center justify-center gap-1.5 text-xs font-medium active:scale-95 transition-colors cursor-pointer shrink-0 ${
                  romanticMode
                    ? 'text-[#2D161E] bg-[#FDF2F5] hover:bg-rose-100/80'
                    : 'text-[#050505] bg-[#F0F2F5] hover:bg-[#E4E6EB]'
                }`}
              >
                <Film
                  className={`w-4 h-4 shrink-0 ${romanticMode ? 'text-[#E11D48]' : 'text-[#0084FF]'}`}
                />
                <span>{lang === 'bn' ? 'ভিডিও' : 'Video'}</span>
              </button>

              <button
                type="button"
                onClick={() => fileManagerInputRef.current?.click()}
                disabled={Boolean(uploadingLabel)}
                title={
                  lang === 'bn'
                    ? 'ফোনের ফাইল ম্যানেজার বা Downloads থেকে ডাউনলোড করা রিয়েল ভিডিও দেখুন ও পাঠান'
                    : 'Phone File Manager ba Downloads theke video pathan'
                }
                aria-label={
                  lang === 'bn'
                    ? 'ফাইল থেকে ডাউনলোড করা ভিডিও পাঠান'
                    : 'File theke video pathan'
                }
                className={`min-h-[36px] px-2.5 rounded-full inline-flex items-center justify-center gap-1.5 text-xs font-medium active:scale-95 transition-colors cursor-pointer shrink-0 ${
                  romanticMode
                    ? 'text-[#2D161E] bg-[#FDF2F5] hover:bg-rose-100/80'
                    : 'text-[#050505] bg-[#F0F2F5] hover:bg-[#E4E6EB]'
                }`}
              >
                <FolderOpen
                  className={`w-4 h-4 shrink-0 ${romanticMode ? 'text-[#E11D48]' : 'text-[#0084FF]'}`}
                />
                <span>{lang === 'bn' ? 'ফাইল' : 'File'}</span>
              </button>

              <button
                type="button"
                onClick={() => fileManagerInputRef.current?.click()}
                disabled={Boolean(uploadingLabel)}
                title={
                  lang === 'bn'
                    ? 'বিল্ট-ইন ভিডিও প্লেয়ার দিয়ে ফোনের ভিডিও দেখুন ও সরাসরি পাঠান'
                    : 'Video player diye video dekhe pathan'
                }
                aria-label={
                  lang === 'bn'
                    ? 'ভিডিও প্লেয়ার চালু করুন'
                    : 'Video Player chalu korun'
                }
                className={`min-h-[36px] px-2.5 rounded-full inline-flex items-center justify-center gap-1.5 text-xs font-semibold active:scale-95 transition-colors cursor-pointer shrink-0 ${
                  romanticMode
                    ? 'text-[#BE123C] bg-rose-50 hover:bg-rose-100'
                    : 'text-[#0084FF] bg-[#EBF5FF] hover:bg-[#DCEEFF]'
                }`}
              >
                <PlayCircle
                  className={`w-4 h-4 shrink-0 ${romanticMode ? 'text-[#E11D48]' : 'text-[#0084FF]'}`}
                />
                <span>{lang === 'bn' ? 'প্লেয়ার' : 'Player'}</span>
              </button>

              <button
                type="button"
                onClick={() => void startVoiceRecording()}
                disabled={Boolean(uploadingLabel)}
                title={lang === 'bn' ? 'ভয়েস রেকর্ড করে পাঠান' : 'Voice record kore pathan'}
                aria-label={lang === 'bn' ? 'ভয়েস রেকর্ড করুন' : 'Voice record korun'}
                className={`min-h-[36px] px-2.5 rounded-full inline-flex items-center justify-center gap-1.5 text-xs font-medium active:scale-95 transition-colors cursor-pointer shrink-0 ${
                  romanticMode
                    ? 'text-[#2D161E] bg-[#FDF2F5] hover:bg-rose-100/80'
                    : 'text-[#050505] bg-[#F0F2F5] hover:bg-[#E4E6EB]'
                }`}
              >
                <Mic
                  className={`w-4 h-4 shrink-0 ${romanticMode ? 'text-[#E11D48]' : 'text-[#0084FF]'}`}
                />
                <span>{lang === 'bn' ? 'ভয়েস' : 'Voice'}</span>
              </button>

              <button
                type="button"
                onClick={() => audioInputRef.current?.click()}
                disabled={Boolean(uploadingLabel)}
                title={lang === 'bn' ? 'অডিও ফাইল পাঠান' : 'Audio file pathan'}
                aria-label={lang === 'bn' ? 'অডিও ফাইল পাঠান' : 'Audio file pathan'}
                className={`min-h-[36px] px-2.5 rounded-full inline-flex items-center justify-center gap-1.5 text-xs font-medium active:scale-95 transition-colors cursor-pointer shrink-0 ${
                  romanticMode
                    ? 'text-[#2D161E] bg-[#FDF2F5] hover:bg-rose-100/80'
                    : 'text-[#050505] bg-[#F0F2F5] hover:bg-[#E4E6EB]'
                }`}
              >
                <FileAudio
                  className={`w-4 h-4 shrink-0 ${romanticMode ? 'text-[#8E5668]' : 'text-[#65676B]'}`}
                />
                <span>{lang === 'bn' ? 'অডিও' : 'Audio'}</span>
              </button>

              <button
                type="button"
                onClick={() => setShowLinkInput((prev) => !prev)}
                disabled={Boolean(uploadingLabel)}
                title={lang === 'bn' ? 'মিডিয়া লিংক শেয়ার করুন' : 'Media link share korun'}
                aria-label={lang === 'bn' ? 'মিডিয়া লিংক শেয়ার করুন' : 'Media link share korun'}
                className={`min-h-[36px] px-2.5 rounded-full inline-flex items-center justify-center gap-1.5 text-xs font-medium transition-colors cursor-pointer shrink-0 ${
                  showLinkInput
                    ? romanticMode
                      ? 'bg-rose-50 text-[#BE123C]'
                      : 'bg-[#EBF5FF] text-[#0084FF]'
                    : romanticMode
                      ? 'bg-[#FDF2F5] text-[#2D161E] hover:bg-rose-100/80'
                      : 'bg-[#F0F2F5] text-[#050505] hover:bg-[#E4E6EB]'
                }`}
              >
                <Link2 className="w-4 h-4 shrink-0" />
                <span>{lang === 'bn' ? 'লিংক' : 'Link'}</span>
              </button>
            </div>

            {enableFemaleVoiceOption && (
              <button
                type="button"
                onClick={() => setFemaleVoiceEnabled((prev) => !prev)}
                className={`min-h-[36px] inline-flex items-center gap-1.5 px-3 rounded-full text-xs font-medium transition-colors cursor-pointer shrink-0 ${
                  femaleVoiceEnabled
                    ? romanticMode
                      ? 'bg-rose-50 text-[#BE123C]'
                      : 'bg-[#EBF5FF] text-[#0084FF]'
                    : 'bg-[#F0F2F5] text-[#65676B]'
                }`}
              >
                <Sparkles className="w-3.5 h-3.5 shrink-0" />
                <span className="whitespace-nowrap">
                  {femaleVoiceEnabled
                    ? lang === 'bn'
                      ? 'নারী কণ্ঠ: চালু'
                      : 'Nari Kontho: ON'
                    : lang === 'bn'
                      ? 'নারী কণ্ঠ: বন্ধ'
                      : 'Nari Kontho: OFF'}
                </span>
              </button>
            )}
          </div>
        )}

        {showLinkInput && (
          <form
            onSubmit={handleSendLink}
            className={`flex flex-wrap items-center gap-2 p-2.5 rounded-2xl ${
              romanticMode ? 'bg-[#FDF2F5]' : 'bg-[#F0F2F5]'
            }`}
          >
            <div className="flex items-center gap-1 bg-white rounded-xl p-0.5 shrink-0">
              <button
                type="button"
                onClick={() => setLinkType('image')}
                className={`min-h-[36px] px-2.5 py-1 text-xs font-medium rounded-lg cursor-pointer ${
                  linkType === 'image'
                    ? romanticMode
                      ? 'bg-[#E11D48] text-white'
                      : 'bg-[#0084FF] text-white'
                    : 'text-[#65676B]'
                }`}
              >
                {lang === 'bn' ? 'ছবি' : 'Chobi'}
              </button>
              <button
                type="button"
                onClick={() => setLinkType('video')}
                className={`min-h-[36px] px-2.5 py-1 text-xs font-medium rounded-lg cursor-pointer ${
                  linkType === 'video'
                    ? romanticMode
                      ? 'bg-[#E11D48] text-white'
                      : 'bg-[#0084FF] text-white'
                    : 'text-[#65676B]'
                }`}
              >
                {lang === 'bn' ? 'ভিডিও' : 'Video'}
              </button>
              <button
                type="button"
                onClick={() => setLinkType('audio')}
                className={`min-h-[36px] px-2.5 py-1 text-xs font-medium rounded-lg cursor-pointer ${
                  linkType === 'audio'
                    ? romanticMode
                      ? 'bg-[#E11D48] text-white'
                      : 'bg-[#0084FF] text-white'
                    : 'text-[#65676B]'
                }`}
              >
                {lang === 'bn' ? 'অডিও' : 'Audio'}
              </button>
            </div>

            <input
              type="url"
              required
              value={linkUrl}
              onChange={(e) => setLinkUrl(e.target.value)}
              placeholder="https://..."
              className={`flex-1 min-w-[160px] min-h-[40px] px-3 py-1.5 text-base sm:text-xs bg-white border border-[#E4E6EB] rounded-xl focus:outline-none ${
                romanticMode ? 'focus:border-[#E11D48]' : 'focus:border-[#0084FF]'
              }`}
            />

            <button
              type="submit"
              disabled={sending}
              className={`min-h-[40px] px-3.5 py-1.5 text-xs font-semibold text-white rounded-xl cursor-pointer shrink-0 ${
                romanticMode
                  ? 'bg-gradient-to-r from-[#E11D48] to-[#DB2777] hover:opacity-95'
                  : 'bg-[#0084FF] hover:bg-[#0073E6]'
              }`}
            >
              {lang === 'bn' ? 'শেয়ার' : 'Share'}
            </button>
            <button
              type="button"
              onClick={() => setShowLinkInput(false)}
              className="min-w-[40px] min-h-[40px] flex items-center justify-center text-[#65676B] hover:text-[#050505] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </form>
        )}

        {/* Dedicated Photo & Video File Pickers */}
        <input
          ref={picVideoInputRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => void handlePicOrVideoSelected(e, 'image')}
        />
        <input
          ref={videoInputRef}
          type="file"
          accept="video/*,.mp4,.mov,.webm,.m4v,.3gp,.mkv,.avi,.flv,.wmv,.ts"
          className="hidden"
          onChange={(e) => void handlePicOrVideoSelected(e, 'video')}
        />
        <input
          ref={fileManagerInputRef}
          type="file"
          className="hidden"
          onChange={(e) => void handleFileManagerSelected(e)}
        />
        <input
          ref={audioInputRef}
          type="file"
          accept="audio/*"
          className="hidden"
          onChange={(e) => void handleAudioFileSelected(e)}
        />

        {isRecording ? (
          <div className="flex items-center justify-between gap-2 px-3.5 py-2 bg-red-50 border border-red-200 rounded-2xl">
            <div className="flex items-center gap-2 text-xs sm:text-sm font-medium text-red-700 min-w-0">
              <Mic className="w-4 h-4 shrink-0" />
              <span className="truncate">
                {lang === 'bn'
                  ? enableFemaleVoiceOption && femaleVoiceEnabled
                    ? 'নারী কণ্ঠে রেকর্ড'
                    : 'ভয়েস রেকর্ড চলছে'
                  : 'Voice record cholche'}{' '}
                · <span className="font-mono-tabular">{formatDuration(recordSeconds)}</span>
              </span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => stopVoiceRecording(true)}
                className="min-h-[44px] px-3 py-2 text-xs font-medium text-[#050505] bg-white border border-slate-200 hover:bg-slate-50 rounded-full cursor-pointer"
              >
                {lang === 'bn' ? 'বাতিল' : 'Batil'}
              </button>
              <button
                type="button"
                onClick={() => stopVoiceRecording(false)}
                className="min-h-[44px] inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-red-600 hover:bg-red-700 rounded-full cursor-pointer"
              >
                <Square className="w-3.5 h-3.5 fill-current" />
                <span>{lang === 'bn' ? 'পাঠান' : 'Pathan'}</span>
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSendText} className="flex items-end gap-2">
            <div className="flex-1 min-w-0 relative">
              <textarea
                ref={textareaRef}
                rows={1}
                value={draft}
                onChange={(e) =>
                  setDraft(e.target.value.slice(0, FIELD_LIMITS.MESSAGE_TEXT_MAX))
                }
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    void handleSendText();
                  }
                }}
                placeholder={placeholder}
                className={`w-full min-h-[44px] max-h-32 resize-none overflow-y-auto rounded-[22px] border border-transparent px-4 py-2.5 text-base sm:text-sm leading-snug focus:bg-white focus:outline-none focus:ring-2 ${
                  romanticMode
                    ? 'bg-[#FDF2F5] text-[#2D161E] placeholder:text-[#8E5668] focus:border-[#E11D48]/40 focus:ring-[#E11D48]/15'
                    : 'bg-[#F0F2F5] text-[#050505] placeholder:text-[#65676B] focus:border-[#0084FF]/40 focus:ring-[#0084FF]/15'
                }`}
              />
            </div>

            {enableFemaleVoiceOption && femaleVoiceEnabled && draft.trim() && (
              <button
                type="button"
                onClick={() => void handleSendTextAsFemaleVoice()}
                disabled={sending || Boolean(uploadingLabel)}
                title={
                  lang === 'bn'
                    ? 'লেখাটি একক নারী কণ্ঠে ভয়েস মেসেজ হিসেবে পাঠান'
                    : 'Lekhati nari konthe voice hishebe pathan'
                }
                aria-label={
                  lang === 'bn' ? 'নারী কণ্ঠে পাঠান' : 'Nari konthe pathan'
                }
                className={`min-h-[44px] min-w-[44px] px-3 inline-flex items-center justify-center gap-1.5 rounded-full text-xs font-semibold transition-colors shrink-0 cursor-pointer ${
                  romanticMode
                    ? 'bg-rose-50 hover:bg-rose-100 text-[#BE123C]'
                    : 'bg-[#EBF5FF] hover:bg-[#DCEEFF] text-[#0084FF]'
                }`}
              >
                <Volume2 className="w-4 h-4" />
                <span className="hidden lg:inline">
                  {lang === 'bn' ? 'ভয়েসে পাঠান' : 'Voice Pathan'}
                </span>
              </button>
            )}

            {isGateBlocking && sponsoredGate ? (
              <a
                href={sponsoredGate.linkUrl}
                target="_blank"
                rel="noopener noreferrer"
                onClick={handleOpenSponsoredLinkClick}
                aria-label={
                  lang === 'bn' ? 'স্পন্সরড লিংক ওপেন করুন' : 'Sponsored Link Open Korun'
                }
                className="min-h-[44px] px-4 inline-flex items-center justify-center gap-1.5 sm:gap-2 rounded-full bg-amber-500 hover:bg-amber-600 text-white text-xs sm:text-sm font-semibold transition-colors shrink-0 cursor-pointer shadow-xs active:scale-95"
              >
                <ExternalLink className="w-4 h-4 shrink-0" />
                <span className="whitespace-nowrap">
                  {visitState.active && staySecondsRemaining > 0
                    ? lang === 'bn'
                      ? `লিংক ওপেন (${staySecondsRemaining}সে)`
                      : `Link Open (${staySecondsRemaining}s)`
                    : lang === 'bn'
                      ? 'লিংক ওপেন করুন'
                      : 'Link Open Korun'}
                </span>
              </a>
            ) : (
              <button
                type="submit"
                disabled={!draft.trim() || sending || Boolean(uploadingLabel)}
                aria-label={lang === 'bn' ? 'পাঠান' : 'Pathan'}
                className={`min-h-[44px] min-w-[44px] px-3.5 sm:px-4 inline-flex items-center justify-center gap-1.5 rounded-full text-white text-sm font-semibold transition-all shrink-0 cursor-pointer active:scale-95 disabled:bg-[#E4E6EB] disabled:text-[#BCC0C4] disabled:from-transparent disabled:via-transparent disabled:to-transparent ${
                  romanticMode
                    ? 'bg-gradient-to-r from-[#E11D48] via-[#DB2777] to-[#7C3AED] hover:opacity-95'
                    : 'bg-[#0084FF] hover:bg-[#0073E6]'
                }`}
              >
                <Send className="w-4 h-4" />
                <span className="hidden sm:inline">{lang === 'bn' ? 'পাঠান' : 'Pathan'}</span>
              </button>
            )}
          </form>
        )}
      </div>

      {/* Instant Microphone Permission Popup Modal */}
      {micPermPopupOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[2px] flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-white rounded-2xl border border-slate-200 shadow-xl p-5 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
                  <ShieldAlert className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900">
                    {lang === 'bn'
                      ? 'মাইক্রোফোন অনুমতি প্রয়োজন'
                      : 'Microphone Onuboti Proyojon'}
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {micPermReason === 'unavailable'
                      ? lang === 'bn'
                        ? 'ডিভাইসে মাইক্রোফোন খুঁজে পাওয়া যায়নি'
                        : 'Device-e microphone pawa jayni'
                      : micPermReason === 'unsupported'
                        ? lang === 'bn'
                          ? 'এই ব্রাউজারে লাইভ রেকর্ডার অনুমোদিত নয়'
                          : 'Ei browser-e live recorder support kore na'
                        : lang === 'bn'
                          ? 'ভয়েস মেসেজ পাঠাতে মাইক্রোফোন চালু করুন'
                          : 'Voice message pathate microphone chalu korun'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setMicPermPopupOpen(false)}
                aria-label="Bondho korun"
                className="min-w-[36px] min-h-[36px] rounded-lg flex items-center justify-center text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-700 space-y-1.5 leading-relaxed">
              {micPermReason === 'unavailable' ? (
                <p>
                  {lang === 'bn'
                    ? 'আপনার ফোনের মাইক্রোফোন চালু আছে কিনা দেখুন অথবা সরাসরি নিচের "অডিও ফাইল আপলোড করুন" বাটনে ক্লিক করে যেকোনো অডিও পাঠান।'
                    : 'Phone-er microphone chalu ache kina dekhun athoba nicher button theke audio file pathan.'}
                </p>
              ) : (
                <>
                  <p className="font-semibold text-slate-800">
                    {lang === 'bn'
                      ? 'অনুমতি দেওয়ার সহজ নিয়ম:'
                      : 'Permission dewar sohoj niyom:'}
                  </p>
                  <p>
                    {lang === 'bn'
                      ? '১. ব্রাউজারের উপরে থাকা তালা (Lock) বা সেটিংস আইকনে ক্লিক করুন।'
                      : '1. Browser-er upore Lock ba Settings icon-e click korun.'}
                  </p>
                  <p>
                    {lang === 'bn'
                      ? '২. Microphone অপশনটি "Allow" করে দিয়ে নিচের "আবার চেষ্টা করুন" বাটনে ক্লিক করুন।'
                      : '2. Microphone "Allow" kore nicher "Abar Mic Try Korun" button-e click korun.'}
                  </p>
                </>
              )}
            </div>

            <div className="flex flex-col sm:flex-row gap-2">
              <button
                type="button"
                onClick={() => {
                  setMicPermPopupOpen(false);
                  void startVoiceRecording();
                }}
                className="flex-1 min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs sm:text-sm font-semibold cursor-pointer"
              >
                <RefreshCw className="w-4 h-4" />
                <span>{lang === 'bn' ? 'আবার মাইক চেষ্টা করুন' : 'Abar Mic Try Korun'}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setMicPermPopupOpen(false);
                  audioInputRef.current?.click();
                }}
                className="flex-1 min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs sm:text-sm font-medium cursor-pointer"
              >
                <FileAudio className="w-4 h-4" />
                <span>{lang === 'bn' ? 'অডিও ফাইল পাঠান' : 'Audio File Pathan'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
      <VideoPlayerModal
        open={Boolean(pendingVideoPreview)}
        onClose={() => setPendingVideoPreview(null)}
        srcUrl={pendingVideoPreview?.objectUrl ?? ''}
        title={lang === 'bn' ? 'ভিডিও প্লেয়ার ও প্রিভিউ' : 'Video Player o Preview'}
        subtitle={pendingVideoPreview?.subtitle}
        lang={lang}
        caption={draft}
        onCaptionChange={(val) => setDraft(val.slice(0, FIELD_LIMITS.MESSAGE_TEXT_MAX))}
        sendLabel={lang === 'bn' ? 'ভিডিও পাঠান' : 'Video Pathan'}
        onPickAnotherFile={() => fileManagerInputRef.current?.click()}
        onConfirmSend={() => {
          if (!pendingVideoPreview) return;
          const staged = pendingVideoPreview;
          setPendingVideoPreview(null);
          void sendSelectedMediaFile(staged.file, 'video', staged.mimeType);
        }}
      />
    </>
  );
};
