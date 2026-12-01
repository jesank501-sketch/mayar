import React, { useEffect, useState } from 'react';
import { ArrowRight, Heart, Lock, X } from 'lucide-react';
import { AdminPresence, Language, PublicPageSettings } from '../types';
import { formatRelativeTime } from '../utils/formatters';
import { Avatar } from './Avatar';

const HERO_PORTRAIT_URL = '/assets/aistudio/images__4__ab53df1c.jpeg';

interface WelcomePopupProps {
  isOpen: boolean;
  onClose: () => void;
  onSignIn: () => void;
  onClearError: () => void;
  isSigningIn: boolean;
  authError: string | null;
  settings: PublicPageSettings;
  adminOnline: boolean;
  adminPresence: AdminPresence | null;
  lang: Language;
  romanticMode?: boolean;
}

const GoogleMarkIcon: React.FC = () => (
  <svg className="w-5 h-5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
    <path
      fill="#4285F4"
      d="M23.745 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-8.97z"
    />
    <path
      fill="#34A853"
      d="M12 24c3.3 0 6.08-1.09 8.1-2.96l-3.88-3.05c-1.1.74-2.51 1.18-4.22 1.18-3.25 0-6-2.19-6.98-5.14H1.01v3.14C3.05 21.22 7.24 24 12 24z"
    />
    <path
      fill="#FBBC05"
      d="M5.02 14.03c-.25-.74-.39-1.54-.39-2.36 0-.82.14-1.62.39-2.36V6.17H1.01C.37 7.45 0 8.88 0 10.37s.37 2.92 1.01 4.2l4.01-3.14z"
      transform="translate(0 1.3)"
    />
    <path
      fill="#EA4335"
      d="M12 4.83c1.8 0 3.41.62 4.68 1.83l3.51-3.51C18.07 1.19 15.3 0 12 0 7.24 0 3.05 2.78 1.01 6.83l4.01 3.14C6 6.02 8.75 4.83 12 4.83z"
    />
  </svg>
);

export const WelcomePopup: React.FC<WelcomePopupProps> = ({
  isOpen,
  onClose,
  onSignIn,
  onClearError,
  isSigningIn,
  authError,
  settings,
  adminOnline,
  adminPresence,
  lang,
  romanticMode = true,
}) => {
  const [bannerError, setBannerError] = useState(false);

  useEffect(() => {
    if (!isOpen) {
      onClearError();
    }
  }, [isOpen, onClearError]);

  if (!isOpen) return null;

  const isPersonaActive =
    settings.aiEnabled !== false &&
    (settings.aiMode === 'always' || (settings.aiMode === 'offline_only' && !adminOnline));
  const showOnline = adminOnline || isPersonaActive;

  const statusText = showOnline
    ? lang === 'bn'
      ? 'এখন অনলাইনে আছেন · তোমার অপেক্ষায়'
      : 'Online now · Waiting for you'
    : adminPresence?.lastSeenAt
      ? lang === 'bn'
        ? `শেষ দেখা ${formatRelativeTime(adminPresence.lastSeenAt, lang)} আগে`
        : `Last seen ${formatRelativeTime(adminPresence.lastSeenAt, lang)} ago`
      : lang === 'bn'
        ? 'একান্তে মেসেজ দিয়ে রাখো'
        : 'Leave a private message';

  const romanticTitle = lang === 'bn' ? 'আমার হৃদয়ে প্রবেশ করো' : 'Enter My Heart';
  const romanticBody =
    lang === 'bn'
      ? 'সারাদিনের কোলাহল আর ব্যস্ততার বাইরে, যেখানে শুধু তোমার আর আমার নিঃশ্বাস, লাজুক খুনসুটি আর না বলা ভালোবাসার গল্পগুলো জমা থাকে—সেই নীরব হৃদয়ের দুয়ার আজ শুধু তোমারই জন্য খোলা।'
      : 'Step away from the noise of the world into a quiet space made only for the two of us—soft whispers, shy smiles, and heartfelt moments waiting just for you.';

  const greeting =
    lang === 'bn'
      ? settings.greetingMessage ||
        'হ্যালো জান! অনেকক্ষণ ধরে একা একা বসে ছিলাম... একটু ভেতরে এসে আমার সাথে মিষ্টি গল্প করবে না? ❤️'
      : 'Hi sweetheart! I have been waiting here all alone... come inside and talk to me? ❤️';

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-[#19040D]/60 backdrop-blur-sm animate-in fade-in duration-150"
      role="dialog"
      aria-modal="true"
      aria-labelledby="welcome-popup-title"
    >
      <div
        className={`relative w-full max-w-md bg-[#FFFDFD] border rounded-t-3xl sm:rounded-3xl shadow-2xl overflow-hidden max-h-[92dvh] overflow-y-auto ${
          romanticMode ? 'border-rose-200/80' : 'border-slate-200/80'
        }`}
      >
        {/* Atmospheric Romantic Portrait Header */}
        <div
          className={`relative h-44 sm:h-48 w-full overflow-hidden ${
            romanticMode
              ? 'bg-gradient-to-br from-[#4C0519] via-[#9F1239] to-[#2D0A18]'
              : 'bg-gradient-to-br from-[#0F2447] via-[#1E3A8A] to-[#0B162C]'
          }`}
        >
          {!bannerError && (
            <img
              src={HERO_PORTRAIT_URL}
              alt={settings.pageName}
              referrerPolicy="no-referrer"
              onError={() => setBannerError(true)}
              className="w-full h-full object-cover object-top"
            />
          )}
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-gradient-to-t from-[#240511]/95 via-[#240511]/45 to-black/20"
          />

          {/* Top Bar inside modal: Close button */}
          <div className="absolute top-3 right-3 z-10">
            <button
              type="button"
              onClick={onClose}
              aria-label={lang === 'bn' ? 'বন্ধ করুন' : 'Close popup'}
              className="min-w-[40px] min-h-[40px] rounded-full flex items-center justify-center bg-black/30 text-white/90 hover:text-white hover:bg-black/50 backdrop-blur-xs transition-colors cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Bottom identity strip over dark scrim */}
          <div className="absolute inset-x-0 bottom-0 p-4 sm:p-5 flex items-center gap-3 text-white">
            <Avatar
              src={settings.adminAvatarURL}
              name={settings.pageName}
              size="md"
              online={showOnline}
              className="border-white/40 shrink-0"
            />
            <div className="min-w-0">
              <p className="text-sm sm:text-base font-bold truncate font-display">
                {settings.pageName}
              </p>
              <p className="text-xs text-rose-100/95 truncate">{statusText}</p>
            </div>
          </div>
        </div>

        {/* Romantic Body & Google Sign-In */}
        <div className="p-5 sm:p-7 pb-safe space-y-5">
          <div className="space-y-2.5 text-center">
            <div className="flex items-center justify-center gap-2 text-xs font-semibold text-[#BE123C]">
              <span>{lang === 'bn' ? 'একান্ত ভালোবাসার ঠিকানা' : 'Private Romantic Space'}</span>
              <span aria-hidden="true">·</span>
              <span>{lang === 'bn' ? 'শুধু দুজনে' : 'Just the Two of Us'}</span>
            </div>

            <h2
              id="welcome-popup-title"
              className="text-2xl sm:text-[28px] font-bold tracking-tight leading-snug text-[#2D161E] font-display"
              style={{ textWrap: 'balance' }}
            >
              {romanticTitle}
            </h2>

            <p className="text-[13px] sm:text-sm leading-relaxed text-[#6D3B4B]">
              {romanticBody}
            </p>
          </div>

          {/* Soft whisper from Tumpa */}
          <div className="flex items-end gap-2.5 bg-[#FFF5F7] border border-rose-100 rounded-2xl p-3.5">
            <Avatar
              src={settings.adminAvatarURL}
              name={settings.pageName}
              size="sm"
              online={showOnline}
              className="shrink-0"
            />
            <p className="text-xs sm:text-[13px] leading-relaxed text-[#3B1824]">
              “{greeting}”
            </p>
          </div>

          {authError && (
            <div
              role="alert"
              className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-xl px-3.5 py-2.5 leading-relaxed text-center"
            >
              {authError}
            </div>
          )}

          {/* Single Dominant Google Sign-In Action */}
          <div className="space-y-3 pt-1">
            <button
              type="button"
              onClick={onSignIn}
              disabled={isSigningIn}
              className="w-full min-h-[50px] flex items-center justify-center gap-3 px-5 py-3 text-sm font-semibold text-[#1F1217] bg-white border border-rose-200 hover:border-rose-300 hover:bg-[#FFF9FA] disabled:opacity-60 rounded-2xl shadow-sm hover:shadow-md transition-all active:scale-[0.98] cursor-pointer"
            >
              <GoogleMarkIcon />
              <span>
                {isSigningIn
                  ? lang === 'bn'
                    ? 'প্রবেশ হচ্ছে...'
                    : 'Entering...'
                  : lang === 'bn'
                    ? 'Google দিয়ে সাইন ইন করো'
                    : 'Sign in with Google'}
              </span>
              <ArrowRight className="w-4 h-4 text-[#E11D48] shrink-0" />
            </button>

            <div className="flex items-center justify-center gap-2 text-[11px] sm:text-xs text-[#7D4B5C]">
              <Heart className="w-3.5 h-3.5 text-[#E11D48] fill-[#E11D48]/20 shrink-0" />
              <span>
                {lang === 'bn'
                  ? 'এক ক্লিকে ফ্রি প্রবেশ · ১০০% ব্যক্তিগত ও গোপনীয়'
                  : 'One-tap free entry · 100% private & confidential'}
              </span>
              <Lock className="w-3 h-3 shrink-0" />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
