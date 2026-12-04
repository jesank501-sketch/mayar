import React, { useEffect, useState } from 'react';
import { Download, Film, Image as ImageIcon, ImageOff, RefreshCw, Trash2, X } from 'lucide-react';
import { ChatMessage, Language } from '../types';
import { formatRelativeTime } from '../utils/formatters';
import { getMediaDownloadInfo, isSafeMediaUrl } from '../utils/media';
import { InlineChatVideo } from './VideoPlayerModal';

const GalleryPhotoThumb: React.FC<{ url: string; alt: string; lang: Language }> = ({
  url,
  alt,
  lang,
}) => {
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState(false);
  const [retry, setRetry] = useState(0);
  const isExternal = url.startsWith('https://');
  const displayUrl =
    retry > 0 && !url.startsWith('data:')
      ? `${url}${url.includes('?') ? '&' : '?'}retry=${retry}`
      : url;

  useEffect(() => {
    setLoaded(false);
    setError(false);
    setRetry(0);
  }, [url]);

  if (error) {
    return (
      <div className="w-full h-full flex flex-col items-center justify-center gap-2 text-slate-300 p-4 text-xs">
        <ImageOff className="w-6 h-6 text-slate-400" />
        <span>{lang === 'bn' ? 'ছবি লোড হয়নি' : 'Chobi load hoyni'}</span>
        <button
          type="button"
          onClick={() => {
            setError(false);
            setLoaded(false);
            setRetry((prev) => prev + 1);
          }}
          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-white/10 hover:bg-white/20 text-white cursor-pointer"
        >
          <RefreshCw className="w-3 h-3" />
          <span>{lang === 'bn' ? 'আবার চেষ্টা করুন' : 'Abar try korun'}</span>
        </button>
      </div>
    );
  }

  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      className="relative w-full h-full block"
    >
      {!loaded && (
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-slate-800 animate-pulse"
        />
      )}
      <img
        src={displayUrl}
        alt={alt}
        loading="lazy"
        decoding="async"
        referrerPolicy={isExternal ? 'no-referrer' : undefined}
        onLoad={() => {
          setLoaded(true);
          setError(false);
        }}
        onError={() => {
          setLoaded(false);
          setError(true);
        }}
        className={`w-full h-full object-cover transition-opacity duration-200 ${
          loaded ? 'opacity-100' : 'opacity-0'
        }`}
      />
    </a>
  );
};

interface MediaGalleryPanelProps {
  messages: ChatMessage[];
  lang: Language;
  onClose?: () => void;
  onDeleteMessage?: (message: ChatMessage) => Promise<void> | void;
}

export const MediaGalleryPanel: React.FC<MediaGalleryPanelProps> = ({
  messages,
  lang,
  onClose,
  onDeleteMessage,
}) => {
  const [confirmMsgId, setConfirmMsgId] = useState<string | null>(null);
  const [deletingMsgId, setDeletingMsgId] = useState<string | null>(null);

  const mediaItems = messages.filter(
    (m) =>
      (m.messageType === 'image' || m.messageType === 'video') &&
      isSafeMediaUrl(m.mediaUrl),
  );

  return (
    <div className="flex-1 overflow-y-auto p-4 sm:p-6 bg-slate-50/40">
      <div className="max-w-3xl mx-auto space-y-4">
        <div className="flex items-center justify-between gap-4">
          <div>
            <h3 className="text-sm font-bold text-slate-900">
              {lang === 'bn'
                ? 'শেয়ার করা ছবি ও ভিডিও'
                : 'Share kora Chobi o Video'}
            </h3>
            <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
              {mediaItems.length}{' '}
              {lang === 'bn' ? 'টি ছবি ও ভিডিও' : 'ti chobi o video'}
            </p>
          </div>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-slate-600 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
              <span>{lang === 'bn' ? 'চ্যাটে ফিরুন' : 'Chat-e firun'}</span>
            </button>
          )}
        </div>

        {mediaItems.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center space-y-2">
            <div className="w-11 h-11 rounded-2xl bg-blue-50 text-blue-600 flex items-center justify-center mx-auto gap-0.5">
              <ImageIcon className="w-4 h-4" />
              <Film className="w-4 h-4" />
            </div>
            <p className="text-sm font-semibold text-slate-800">
              {lang === 'bn'
                ? 'এখনো কোনো ছবি বা ভিডিও শেয়ার করা হয়নি'
                : 'Ekhono kono chobi ba video share hoyni'}
            </p>
            <p className="text-xs text-slate-500">
              {lang === 'bn'
                ? 'চ্যাটের নিচের ছবি/ভিডিও বাটন ব্যবহার করে পাঠালে সেগুলো একসাথে এই সেকশনে জমা থাকবে।'
                : 'Chat-er chobi/video button diye pathale segulo ekhane eksathe joma thakbe.'}
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {mediaItems
              .slice()
              .reverse()
              .map((m) => (
                  <div
                    key={m.id}
                    className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-xs flex flex-col"
                  >
                    <div className="bg-slate-950/95 aspect-video flex items-center justify-center overflow-hidden">
                      {m.messageType === 'image' ? (
                        <GalleryPhotoThumb
                          url={m.mediaUrl}
                          alt={m.text || 'Shared photo'}
                          lang={lang}
                        />
                      ) : (
                        <InlineChatVideo
                          url={m.mediaUrl}
                          lang={lang}
                          caption={m.text}
                          variant="gallery"
                        />
                      )}
                    </div>

                    <div className="px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs text-slate-600">
                      <span className="font-medium text-slate-800 truncate">
                        {m.text ||
                          (m.messageType === 'image'
                            ? lang === 'bn'
                              ? 'ছবি'
                              : 'Chobi'
                            : lang === 'bn'
                              ? 'ভিডিও'
                              : 'Video')}
                      </span>
                      <div className="flex items-center gap-2 shrink-0">
                        {m.messageType === 'image' && (() => {
                          const dl = getMediaDownloadInfo(m.mediaUrl, 'image');
                          return (
                            <a
                              href={dl.href}
                              download={dl.filename}
                              target={dl.isExternal ? '_blank' : undefined}
                              rel={dl.isExternal ? 'noopener noreferrer' : undefined}
                              aria-label={lang === 'bn' ? 'ডাউনলোড করুন' : 'Download korun'}
                              title={lang === 'bn' ? 'ডাউনলোড করুন' : 'Download korun'}
                              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-md cursor-pointer"
                            >
                              <Download className="w-3 h-3 shrink-0" />
                              <span>{lang === 'bn' ? 'ডাউনলোড' : 'Download'}</span>
                            </a>
                          );
                        })()}
                        <span className="text-[11px] text-slate-400 tabular-nums">
                          {formatRelativeTime(m.createdAt, lang)}
                        </span>
                        {onDeleteMessage && (
                          confirmMsgId === m.id ? (
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                disabled={deletingMsgId === m.id}
                                onClick={async () => {
                                  setDeletingMsgId(m.id);
                                  try {
                                    await onDeleteMessage(m);
                                    setConfirmMsgId(null);
                                  } finally {
                                    setDeletingMsgId(null);
                                  }
                                }}
                                className="px-2 py-0.5 text-[11px] font-semibold text-white bg-red-600 hover:bg-red-700 rounded cursor-pointer disabled:opacity-50"
                              >
                                {lang === 'bn' ? 'মুছুন' : 'Muchun'}
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmMsgId(null)}
                                className="px-1.5 py-0.5 text-[11px] text-slate-500 hover:text-slate-800 cursor-pointer"
                              >
                                {lang === 'bn' ? 'না' : 'Na'}
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmMsgId(m.id)}
                              aria-label={lang === 'bn' ? 'মিডিয়া মুছুন' : 'Media muchun'}
                              className="p-1 text-slate-400 hover:text-red-600 rounded cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )
                        )}
                      </div>
                    </div>
                  </div>
                ))}
          </div>
        )}
      </div>
    </div>
  );
};

