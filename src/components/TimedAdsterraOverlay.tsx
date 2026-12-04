import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ExternalLink, X } from 'lucide-react';
import { Language } from '../types';
import { ADSTERRA_BANNERS, AdsterraBanner } from './AdsterraAds';

const SMARTLINK_URL = 'https://asiaso.org/4/fee2f45e309524484dcb22cd0ee4113e';

const MAX_INTERVAL_MINUTES = 4;

// Repeating continuous stay intervals: 1m -> 2m -> 3m -> 4m -> reset back to 1m
function getDelayMsForStep(step: number): number {
  const minutes = ((Math.max(1, step) - 1) % MAX_INTERVAL_MINUTES) + 1;
  return minutes * 60_000;
}

interface TimedAdsterraOverlayProps {
  enabled: boolean;
  lang: Language;
  romanticMode?: boolean;
  onPopupShown?: () => void;
  onOfferClick?: () => void;
}

export const TimedAdsterraOverlay: React.FC<TimedAdsterraOverlayProps> = ({
  enabled,
  lang,
  romanticMode = true,
  onPopupShown,
  onOfferClick,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [step, setStep] = useState(1);
  const [isPageVisible, setIsPageVisible] = useState(() =>
    typeof document === 'undefined' ? true : document.visibilityState !== 'hidden',
  );
  const timerRef = useRef<number | null>(null);

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  // Reset completely to 1 minute whenever the user leaves/hides the site or feature disables
  useEffect(() => {
    if (!enabled) {
      clearTimer();
      setIsOpen(false);
      setStep(1);
      return;
    }

    const resetOnLeave = () => {
      clearTimer();
      setIsOpen(false);
      setStep(1);
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        setIsPageVisible(false);
        resetOnLeave();
      } else if (document.visibilityState === 'visible') {
        setIsPageVisible(true);
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('pagehide', resetOnLeave);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('pagehide', resetOnLeave);
    };
  }, [enabled, clearTimer]);

  // Schedule next interval (1m -> 2m -> 3m -> 4m -> 1m) while user remains continuously visible
  useEffect(() => {
    if (!enabled || isOpen || !isPageVisible) {
      clearTimer();
      return;
    }

    clearTimer();
    const waitMs = getDelayMsForStep(step);
    timerRef.current = window.setTimeout(() => {
      if (typeof document === 'undefined' || document.visibilityState === 'visible') {
        setIsOpen(true);
        onPopupShown?.();
      }
    }, waitMs);

    return () => clearTimer();
  }, [enabled, isOpen, isPageVisible, step, clearTimer, onPopupShown]);

  const handleClose = () => {
    setIsOpen(false);
    setStep((prev) => (prev >= MAX_INTERVAL_MINUTES ? 1 : prev + 1));
  };

  if (!enabled || !isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-[2px] animate-in fade-in duration-150"
      role="dialog"
      aria-modal="true"
      aria-label={lang === 'bn' ? 'স্পন্সরড বিজ্ঞাপন' : 'Sponsored biggyapon'}
      onClick={handleClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`relative w-full max-w-[348px] bg-white rounded-3xl shadow-2xl border overflow-hidden ${
          romanticMode ? 'border-rose-200' : 'border-slate-200'
        }`}
      >
        {/* Top bar with prominent instant X close button (never triggers redirect) */}
        <div
          className={`flex items-center justify-between px-4 py-2.5 border-b ${
            romanticMode ? 'bg-[#FFF5F7] border-rose-100' : 'bg-slate-50 border-slate-200'
          }`}
        >
          <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            {lang === 'bn' ? 'স্পন্সরড' : 'Sponsored'}
          </span>
          <button
            type="button"
            onClick={handleClose}
            aria-label={lang === 'bn' ? 'বিজ্ঞাপন বন্ধ করুন' : 'Biggyapon bondho korun'}
            className="min-w-[38px] min-h-[38px] -mr-1.5 rounded-full flex items-center justify-center text-slate-600 hover:text-slate-950 hover:bg-slate-200/70 active:scale-95 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Isolated Adsterra 300x250 Ad (only redirects if user manually clicks inside ad) */}
        <div className="p-4 flex flex-col items-center justify-center gap-3 bg-white">
          <AdsterraBanner
            bannerKey={ADSTERRA_BANNERS.BANNER_300x250.key}
            width={ADSTERRA_BANNERS.BANNER_300x250.width}
            height={ADSTERRA_BANNERS.BANNER_300x250.height}
            title="Sponsored Pop Banner"
          />

          <div className="w-full flex items-center justify-between gap-2 pt-1">
            <button
              type="button"
              onClick={handleClose}
              className="flex-1 min-h-[40px] px-3 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl transition-colors cursor-pointer"
            >
              {lang === 'bn' ? 'কেটে দিন (✕)' : 'Kete din (✕)'}
            </button>
            <a
              href={SMARTLINK_URL}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => onOfferClick?.()}
              className={`flex-1 min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-white rounded-xl transition-opacity hover:opacity-95 ${
                romanticMode
                  ? 'bg-gradient-to-r from-[#E11D48] via-[#DB2777] to-[#7C3AED]'
                  : 'bg-[#0084FF]'
              }`}
            >
              <span>{lang === 'bn' ? 'বিস্তারিত দেখুন' : 'Bistarito dekhun'}</span>
              <ExternalLink className="w-3.5 h-3.5 shrink-0" />
            </a>
          </div>
        </div>
      </div>
    </div>
  );
};
