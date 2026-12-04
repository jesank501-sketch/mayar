import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Download,
  ExternalLink,
  Film,
  Loader2,
  Maximize2,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  Send,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { Language } from '../types';
import {
  extractYouTubeEmbedUrl,
  getMediaDownloadInfo,
  resolvePlayableMediaUrl,
} from '../utils/media';

function formatVideoTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const total = Math.floor(sec);
  const hrs = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const rem = total % 60;
  if (hrs > 0) {
    return `${hrs}:${mins.toString().padStart(2, '0')}:${rem.toString().padStart(2, '0')}`;
  }
  return `${mins}:${rem.toString().padStart(2, '0')}`;
}

export function useResolvedMediaUrl(rawUrl: string): {
  resolvedUrl: string;
  loading: boolean;
  progress: number;
  error: string | null;
} {
  const isFsMedia = rawUrl.startsWith('/fs-media/');
  const [resolvedUrl, setResolvedUrl] = useState<string>(isFsMedia ? '' : rawUrl);
  const [loading, setLoading] = useState<boolean>(isFsMedia);
  const [progress, setProgress] = useState<number>(isFsMedia ? 5 : 100);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!rawUrl.startsWith('/fs-media/')) {
      setResolvedUrl(rawUrl);
      setLoading(false);
      setProgress(100);
      setError(null);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setProgress(5);
    setError(null);

    resolvePlayableMediaUrl(rawUrl, (pct) => {
      if (!cancelled) setProgress(pct);
    })
      .then((playable) => {
        if (!cancelled) {
          setResolvedUrl(playable);
          setLoading(false);
          setProgress(100);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setLoading(false);
          setError(
            err instanceof Error
              ? err.message
              : 'ভিডিওটি লোড করা যায়নি।',
          );
        }
      });

    return () => {
      cancelled = true;
    };
  }, [rawUrl]);

  return { resolvedUrl, loading, progress, error };
}

interface VideoPlayerModalProps {
  open: boolean;
  onClose: () => void;
  srcUrl: string;
  title?: string;
  subtitle?: string;
  lang?: Language;
  /** Optional send flow: when provided, user can watch and then tap Send directly from player */
  sendLabel?: string;
  caption?: string;
  onCaptionChange?: (val: string) => void;
  onConfirmSend?: () => void;
  onPickAnotherFile?: () => void;
}

const SPEED_OPTIONS = [0.75, 1, 1.25, 1.5, 2] as const;

export const VideoPlayerModal: React.FC<VideoPlayerModalProps> = ({
  open,
  onClose,
  srcUrl,
  title,
  subtitle,
  lang = 'bn',
  sendLabel,
  caption,
  onCaptionChange,
  onConfirmSend,
  onPickAnotherFile,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const { resolvedUrl, loading, progress, error: resolveError } = useResolvedMediaUrl(
    open ? srcUrl : '',
  );
  const ytEmbed = srcUrl ? extractYouTubeEmbedUrl(srcUrl) : null;

  const [isPlaying, setIsPlaying] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [speedIndex, setSpeedIndex] = useState(1);
  const [playbackError, setPlaybackError] = useState(false);

  useEffect(() => {
    setIsPlaying(false);
    setCurrentTime(0);
    setDuration(0);
    setPlaybackError(false);
    setSpeedIndex(1);
  }, [srcUrl, open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const togglePlay = () => {
    const el = videoRef.current;
    if (!el) return;
    if (el.paused) {
      void el.play().catch(() => {});
    } else {
      el.pause();
    }
  };

  const skipBy = (delta: number) => {
    const el = videoRef.current;
    if (!el) return;
    const maxTime = Number.isFinite(el.duration) ? el.duration : duration;
    el.currentTime = Math.max(0, Math.min(maxTime || 0, el.currentTime + delta));
  };

  const toggleMute = () => {
    const el = videoRef.current;
    if (!el) return;
    el.muted = !el.muted;
    setIsMuted(el.muted);
  };

  const cycleSpeed = () => {
    const nextIdx = (speedIndex + 1) % SPEED_OPTIONS.length;
    setSpeedIndex(nextIdx);
    if (videoRef.current) {
      videoRef.current.playbackRate = SPEED_OPTIONS[nextIdx];
    }
  };

  const requestFullscreen = () => {
    const target = videoRef.current || containerRef.current;
    if (!target) return;
    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => {});
    } else if (target.requestFullscreen) {
      void target.requestFullscreen().catch(() => {});
    }
  };

  const dl = srcUrl.startsWith('/fs-media/')
    ? {
        href: resolvedUrl || '#',
        filename: 'BartaConnect-video.mp4',
        isExternal: false,
      }
    : getMediaDownloadInfo(srcUrl, 'video');

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/90 backdrop-blur-xs flex items-center justify-center p-2 sm:p-5"
      onClick={onClose}
    >
      <div
        ref={containerRef}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-3xl bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden shadow-2xl flex flex-col max-h-[94dvh]"
      >
        {/* Top Bar */}
        <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-slate-800 bg-slate-950/60 shrink-0">
          <div className="min-w-0 flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-blue-600/20 text-blue-400 flex items-center justify-center shrink-0">
              <Film className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-semibold text-white truncate">
                {title || (lang === 'bn' ? 'ভিডিও প্লেয়ার' : 'Video Player')}
              </h3>
              {subtitle && (
                <p className="text-[11px] text-slate-400 truncate">{subtitle}</p>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {onPickAnotherFile && (
              <button
                type="button"
                onClick={onPickAnotherFile}
                className="min-h-[36px] px-3 rounded-lg text-xs font-medium text-slate-200 bg-slate-800 hover:bg-slate-700 cursor-pointer"
              >
                {lang === 'bn' ? 'অন্য ভিডিও বাছুন' : 'Onno video bachun'}
              </button>
            )}
            {!ytEmbed && !srcUrl.startsWith('blob:') && resolvedUrl && (
              <a
                href={dl.href}
                download={dl.filename}
                target={dl.isExternal ? '_blank' : undefined}
                rel={dl.isExternal ? 'noopener noreferrer' : undefined}
                className="min-h-[36px] inline-flex items-center gap-1.5 px-3 rounded-lg text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">
                  {lang === 'bn' ? 'ডাউনলোড' : 'Download'}
                </span>
              </a>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label={lang === 'bn' ? 'প্লেয়ার বন্ধ করুন' : 'Player bondho korun'}
              className="min-w-[36px] min-h-[36px] rounded-lg flex items-center justify-center text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Main Stage */}
        <div className="relative bg-black flex-1 min-h-[240px] max-h-[60dvh] flex items-center justify-center overflow-hidden">
          {ytEmbed ? (
            <iframe
              src={ytEmbed}
              title={title || 'Video player'}
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
              allowFullScreen
              className="w-full h-full min-h-[280px] aspect-video border-0"
            />
          ) : loading ? (
            <div className="flex flex-col items-center gap-2.5 text-slate-200 p-6 text-center">
              <Loader2 className="w-7 h-7 animate-spin text-blue-400" />
              <p className="text-xs font-medium">
                {lang === 'bn'
                  ? `ভিডিও লোড হচ্ছে... ${progress}%`
                  : `Video load hochhe... ${progress}%`}
              </p>
            </div>
          ) : resolveError || playbackError || !resolvedUrl ? (
            <div className="flex flex-col items-center gap-3 text-slate-300 p-6 text-center max-w-sm">
              <AlertCircle className="w-8 h-8 text-amber-400" />
              <p className="text-xs leading-relaxed">
                {resolveError ||
                  (lang === 'bn'
                    ? 'এই ফরম্যাটের ভিডিও সরাসরি ব্রাউজারে প্লে হচ্ছে না। নিচের বাটনে ক্লিক করে ভিডিওটি ফোনে ডাউনলোড করে দেখুন।'
                    : 'Ei format-er video browser-e direct play hochhe na. Nicher button theke download kore dekhun.')}
              </p>
              {resolvedUrl && !srcUrl.startsWith('blob:') && (
                <a
                  href={dl.href}
                  download={dl.filename}
                  target={dl.isExternal ? '_blank' : undefined}
                  rel={dl.isExternal ? 'noopener noreferrer' : undefined}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold"
                >
                  <Download className="w-4 h-4" />
                  <span>{lang === 'bn' ? 'ভিডিও ডাউনলোড করুন' : 'Video Download Korun'}</span>
                </a>
              )}
            </div>
          ) : (
            <video
              ref={videoRef}
              src={resolvedUrl}
              playsInline
              preload="metadata"
              onClick={togglePlay}
              onLoadedMetadata={(e) => {
                const d = e.currentTarget.duration;
                if (Number.isFinite(d) && d > 0) setDuration(d);
              }}
              onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
              onPlay={() => setIsPlaying(true)}
              onPause={() => setIsPlaying(false)}
              onEnded={() => setIsPlaying(false)}
              onError={() => setPlaybackError(true)}
              className="w-full h-full max-h-[60dvh] object-contain cursor-pointer"
            />
          )}

          {!ytEmbed && !loading && !resolveError && !playbackError && resolvedUrl && !isPlaying && (
            <button
              type="button"
              onClick={togglePlay}
              aria-label={lang === 'bn' ? 'ভিডিও চালান' : 'Video chalan'}
              className="absolute inset-0 m-auto w-14 h-14 rounded-full bg-blue-600/90 hover:bg-blue-500 text-white flex items-center justify-center shadow-lg transition-transform active:scale-95 cursor-pointer"
            >
              <Play className="w-6 h-6 fill-current ml-0.5" />
            </button>
          )}
        </div>

        {/* Custom Interactive Controls Bar */}
        {!ytEmbed && !loading && !resolveError && !playbackError && resolvedUrl && (
          <div className="px-4 py-3 bg-slate-950 border-t border-slate-800 space-y-2.5 shrink-0">
            <div className="flex items-center gap-2.5">
              <span className="text-[11px] font-mono-tabular text-slate-300 shrink-0 w-12">
                {formatVideoTime(currentTime)}
              </span>
              <input
                type="range"
                min={0}
                max={duration || 1}
                step={0.1}
                value={Math.min(currentTime, duration || 1)}
                onChange={(e) => {
                  const next = Number(e.target.value);
                  if (videoRef.current) videoRef.current.currentTime = next;
                  setCurrentTime(next);
                }}
                aria-label="Seek video"
                className="flex-1 accent-blue-500 cursor-pointer h-1.5"
              />
              <span className="text-[11px] font-mono-tabular text-slate-400 shrink-0 w-12 text-right">
                {formatVideoTime(duration)}
              </span>
            </div>

            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => skipBy(-10)}
                  aria-label="Rewind 10 seconds"
                  className="min-h-[36px] px-2.5 rounded-lg text-xs font-medium text-slate-200 hover:bg-slate-800 inline-flex items-center gap-1 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>10s</span>
                </button>

                <button
                  type="button"
                  onClick={togglePlay}
                  aria-label={isPlaying ? 'Pause' : 'Play'}
                  className="min-h-[38px] min-w-[38px] px-3.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white inline-flex items-center justify-center gap-1.5 text-xs font-semibold cursor-pointer"
                >
                  {isPlaying ? (
                    <Pause className="w-4 h-4 fill-current" />
                  ) : (
                    <Play className="w-4 h-4 fill-current" />
                  )}
                  <span>{isPlaying ? (lang === 'bn' ? 'বিরতি' : 'Pause') : (lang === 'bn' ? 'চালান' : 'Play')}</span>
                </button>

                <button
                  type="button"
                  onClick={() => skipBy(10)}
                  aria-label="Forward 10 seconds"
                  className="min-h-[36px] px-2.5 rounded-lg text-xs font-medium text-slate-200 hover:bg-slate-800 inline-flex items-center gap-1 cursor-pointer"
                >
                  <span>10s</span>
                  <RotateCw className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={cycleSpeed}
                  className="min-h-[36px] px-2.5 rounded-lg text-xs font-mono-tabular font-semibold text-slate-200 bg-slate-800 hover:bg-slate-700 cursor-pointer"
                >
                  {SPEED_OPTIONS[speedIndex]}x
                </button>
                <button
                  type="button"
                  onClick={toggleMute}
                  aria-label={isMuted ? 'Unmute' : 'Mute'}
                  className="min-h-[36px] min-w-[36px] rounded-lg flex items-center justify-center text-slate-200 hover:bg-slate-800 cursor-pointer"
                >
                  {isMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
                </button>
                <button
                  type="button"
                  onClick={requestFullscreen}
                  aria-label="Fullscreen"
                  className="min-h-[36px] min-w-[36px] rounded-lg flex items-center justify-center text-slate-200 hover:bg-slate-800 cursor-pointer"
                >
                  <Maximize2 className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Optional Pre-Send Caption + Confirm Footer */}
        {onConfirmSend && (
          <div className="px-4 py-3 bg-slate-900 border-t border-slate-800 flex flex-col sm:flex-row items-stretch sm:items-center gap-2 shrink-0">
            {onCaptionChange && (
              <input
                type="text"
                value={caption ?? ''}
                onChange={(e) => onCaptionChange(e.target.value)}
                placeholder={
                  lang === 'bn'
                    ? 'ভিডিওর সাথে কিছু লিখতে পারেন (ঐচ্ছিক)...'
                    : 'Videor sathe kichu likhte paren (optional)...'
                }
                className="flex-1 min-h-[42px] px-3 rounded-xl bg-slate-800 border border-slate-700 text-sm text-white placeholder:text-slate-400 focus:outline-none focus:border-blue-500"
              />
            )}
            <div className="flex items-center gap-2 shrink-0 justify-end">
              <button
                type="button"
                onClick={onClose}
                className="min-h-[42px] px-4 rounded-xl text-xs font-medium text-slate-300 bg-slate-800 hover:bg-slate-700 cursor-pointer"
              >
                {lang === 'bn' ? 'বাতিল' : 'Batil'}
              </button>
              <button
                type="button"
                onClick={onConfirmSend}
                className="min-h-[42px] inline-flex items-center justify-center gap-1.5 px-5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs sm:text-sm font-semibold cursor-pointer"
              >
                <Send className="w-4 h-4" />
                <span>
                  {sendLabel || (lang === 'bn' ? 'ভিডিও পাঠান' : 'Video Pathan')}
                </span>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

interface InlineChatVideoProps {
  url: string;
  isOwn?: boolean;
  lang?: Language;
  caption?: string;
  variant?: 'bubble' | 'gallery';
}

export const InlineChatVideo: React.FC<InlineChatVideoProps> = ({
  url,
  isOwn = false,
  lang = 'bn',
  caption,
  variant = 'bubble',
}) => {
  const ytEmbed = extractYouTubeEmbedUrl(url);
  const { resolvedUrl, loading, progress, error } = useResolvedMediaUrl(
    ytEmbed ? '' : url,
  );
  const [playerOpen, setPlayerOpen] = useState(false);

  const dl = url.startsWith('/fs-media/')
    ? {
        href: resolvedUrl || '#',
        filename: 'BartaConnect-video.mp4',
        isExternal: false,
      }
    : getMediaDownloadInfo(url, 'video');

  return (
    <>
      <div
        className={
          variant === 'gallery'
            ? 'w-full h-full flex flex-col bg-slate-950'
            : 'overflow-hidden rounded-xl bg-slate-950/95 w-full max-w-[260px] sm:max-w-[320px]'
        }
      >
        {ytEmbed ? (
          <div className="w-full aspect-video">
            <iframe
              src={ytEmbed}
              title={caption || 'Shared video'}
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
              allowFullScreen
              className="w-full h-full border-0"
            />
          </div>
        ) : loading ? (
          <div className="w-full aspect-video flex flex-col items-center justify-center gap-2 text-slate-200 px-4">
            <Loader2 className="w-5 h-5 animate-spin text-blue-400" />
            <span className="text-[11px] font-medium">
              {lang === 'bn'
                ? `ভিডিও লোড হচ্ছে... ${progress}%`
                : `Video load hochhe... ${progress}%`}
            </span>
          </div>
        ) : error || !resolvedUrl ? (
          <div className="w-full aspect-video flex flex-col items-center justify-center gap-1.5 text-amber-300 px-4 text-center">
            <AlertCircle className="w-5 h-5" />
            <span className="text-[11px]">{error || 'Video pawa jayni'}</span>
          </div>
        ) : (
          <video
            controls
            playsInline
            preload="metadata"
            src={resolvedUrl}
            data-no-swipe="true"
            className={
              variant === 'gallery'
                ? 'w-full flex-1 object-contain bg-black'
                : 'w-full max-h-64 rounded-t-xl bg-slate-950'
            }
          />
        )}

        <div
          className={`flex items-center justify-between gap-2 px-3 py-1.5 text-[11px] ${
            variant === 'gallery'
              ? 'bg-slate-900 text-slate-200 border-t border-slate-800'
              : isOwn
                ? 'bg-blue-700/80 text-blue-50'
                : 'bg-slate-900 text-slate-200 border-t border-slate-800'
          }`}
        >
          <button
            type="button"
            data-no-swipe="true"
            onClick={() => setPlayerOpen(true)}
            className="inline-flex items-center gap-1 font-semibold hover:underline cursor-pointer"
          >
            <Play className="w-3 h-3 fill-current shrink-0" />
            <span>{lang === 'bn' ? 'প্লেয়ারে দেখুন' : 'Player-e dekhun'}</span>
          </button>

          {!ytEmbed && resolvedUrl && (
            <a
              href={dl.href}
              download={dl.filename}
              target={dl.isExternal ? '_blank' : undefined}
              rel={dl.isExternal ? 'noopener noreferrer' : undefined}
              data-no-swipe="true"
              className="inline-flex items-center gap-1 font-semibold hover:underline cursor-pointer"
            >
              <Download className="w-3 h-3 shrink-0" />
              <span>{lang === 'bn' ? 'ডাউনলোড' : 'Download'}</span>
            </a>
          )}

          {ytEmbed && (
            <a
              href={url}
              target="_blank"
              rel="noopener noreferrer"
              data-no-swipe="true"
              aria-label="Open on YouTube"
              className="inline-flex items-center gap-1 opacity-85 hover:opacity-100"
            >
              <ExternalLink className="w-3 h-3 shrink-0" />
            </a>
          )}
        </div>
      </div>

      <VideoPlayerModal
        open={playerOpen}
        onClose={() => setPlayerOpen(false)}
        srcUrl={url}
        title={caption || (lang === 'bn' ? 'ভিডিও প্লেয়ার' : 'Video Player')}
        lang={lang}
      />
    </>
  );
};
