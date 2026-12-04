import React, { useEffect, useMemo, useRef } from 'react';

export const ADSTERRA_BANNERS = {
  BANNER_320x50: {
    key: 'f49de444b8c4e176ced87b409cc5f861',
    width: 320,
    height: 50,
  },
  BANNER_300x250: {
    key: 'c313c5bb5191db267be41cc1c72d9f1c',
    width: 300,
    height: 250,
  },
  BANNER_728x90: {
    key: 'd8eb5ea591584e9098629e72e6a6a4f9',
    width: 728,
    height: 90,
  },
} as const;

interface AdsterraBannerProps {
  bannerKey: string;
  width: number;
  height: number;
  title?: string;
  className?: string;
  onImpression?: () => void;
}

const SAFE_KEY_PATTERN = /^[a-zA-Z0-9_-]+$/;

export const AdsterraBanner: React.FC<AdsterraBannerProps> = ({
  bannerKey,
  width,
  height,
  title = 'Sponsored Banner',
  className = '',
  onImpression,
}) => {
  const safeKey = SAFE_KEY_PATTERN.test(bannerKey) ? bannerKey : '';
  const reportedRef = useRef(false);

  useEffect(() => {
    if (!safeKey || reportedRef.current) return;
    reportedRef.current = true;
    onImpression?.();
  }, [safeKey, onImpression]);

  const srcDoc = useMemo(() => {
    if (!safeKey) return '';
    return `<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <style>
      html, body {
        margin: 0;
        padding: 0;
        width: 100%;
        height: 100%;
        overflow: hidden;
        background: transparent;
        display: flex;
        align-items: center;
        justify-content: center;
      }
    </style>
  </head>
  <body>
    <script>
      atOptions = {
        'key' : '${safeKey}',
        'format' : 'iframe',
        'height' : ${Number(height)},
        'width' : ${Number(width)},
        'params' : {}
      };
    </script>
    <script data-cfasync="false" src="https://brijmohan.org/22/${safeKey}"></script>
  </body>
</html>`;
  }, [safeKey, width, height]);

  if (!safeKey) return null;

  return (
    <div
      className={`max-w-full overflow-hidden flex items-center justify-center ${className}`}
      style={{ minHeight: `${height}px` }}
    >
      <iframe
        title={title}
        srcDoc={srcDoc}
        width={width}
        height={height}
        loading="lazy"
        scrolling="no"
        sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox allow-same-origin allow-top-navigation-by-user-activation"
        style={{
          width: `${width}px`,
          maxWidth: '100%',
          height: `${height}px`,
          border: 0,
          overflow: 'hidden',
          display: 'block',
        }}
      />
    </div>
  );
};

const NATIVE_CONTAINER_ID = 'container-c509e55b7915d19fca3f643fb77c8c7e';
const NATIVE_SCRIPT_SRC =
  'https://brijmohan.org/21/c509e55b7915d19fca3f643fb77c8c7e';

interface AdsterraNativeBannerProps {
  className?: string;
}

export const AdsterraNativeBanner: React.FC<AdsterraNativeBannerProps> = ({
  className = '',
}) => {
  const hostRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    if (host.dataset.adMounted === 'true') return;
    host.dataset.adMounted = 'true';

    const script = document.createElement('script');
    script.async = true;
    script.setAttribute('fetchpriority', 'high');
    script.setAttribute('data-cfasync', 'false');
    script.src = NATIVE_SCRIPT_SRC;
    host.appendChild(script);
  }, []);

  return (
    <div ref={hostRef} className={`w-full max-w-full overflow-hidden ${className}`}>
      <div id={NATIVE_CONTAINER_ID} />
    </div>
  );
};
