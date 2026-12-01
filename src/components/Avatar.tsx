import React, { useEffect, useState } from 'react';
import { getInitials } from '../utils/formatters';

interface AvatarProps {
  src?: string;
  name: string;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  online?: boolean;
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<AvatarProps['size']>, string> = {
  xs: 'w-4 h-4 text-[9px]',
  sm: 'w-8 h-8 text-xs',
  md: 'w-10 h-10 text-sm',
  lg: 'w-12 h-12 text-base',
  xl: 'w-16 h-16 text-lg',
};

const ONLINE_DOT_CLASSES: Record<NonNullable<AvatarProps['size']>, string> = {
  xs: 'w-1.5 h-1.5 ring-1',
  sm: 'w-2.5 h-2.5 ring-2',
  md: 'w-3 h-3 ring-2',
  lg: 'w-3.5 h-3.5 ring-2',
  xl: 'w-4 h-4 ring-2',
};

export const Avatar: React.FC<AvatarProps> = ({
  src,
  name,
  size = 'md',
  online = false,
  className = '',
}) => {
  const [imgError, setImgError] = useState(false);

  useEffect(() => {
    setImgError(false);
  }, [src]);

  const showImage = Boolean(src && !imgError);
  const isExternal = Boolean(src && src.startsWith('http'));

  return (
    <div className={`relative shrink-0 inline-flex ${SIZE_CLASSES[size]} ${className}`}>
      <div className="w-full h-full rounded-full overflow-hidden bg-[#E4E6EB] text-[#050505] font-semibold flex items-center justify-center select-none ring-1 ring-black/5">
        {showImage ? (
          <img
            src={src}
            alt={name}
            decoding="async"
            referrerPolicy={isExternal ? 'no-referrer' : undefined}
            onError={() => setImgError(true)}
            className="w-full h-full object-cover"
          />
        ) : (
          <span>{getInitials(name)}</span>
        )}
      </div>
      {online && (
        <span
          aria-hidden="true"
          className={`absolute bottom-0 right-0 rounded-full bg-[#31A24C] ring-white ${ONLINE_DOT_CLASSES[size]}`}
        />
      )}
    </div>
  );
};
