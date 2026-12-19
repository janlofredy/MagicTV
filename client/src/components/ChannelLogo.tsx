import React, { useState, useEffect } from 'react';
import { Channel } from '../types';

export interface ChannelLogoProps {
  channel: Pick<Channel, 'id' | 'number' | 'name' | 'logoUrl' | 'callSign' | 'accentColor'>;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<ChannelLogoProps['size']>, string> = {
  xs: 'w-6 h-6 rounded-md text-[10px]',
  sm: 'w-9 h-9 rounded-lg text-xs',
  md: 'w-12 h-12 rounded-xl text-sm',
  lg: 'w-16 h-16 rounded-2xl text-base',
};

function resolveLogoSrc(channel: ChannelLogoProps['channel']): string {
  const url = channel.logoUrl?.trim();
  if (
    url &&
    (url.startsWith('http://') ||
      url.startsWith('https://') ||
      url.startsWith('/api/') ||
      url.startsWith('data:image/'))
  ) {
    return url;
  }
  return `/api/channels/${channel.id}/logo`;
}

export const ChannelLogo: React.FC<ChannelLogoProps> = ({
  channel,
  size = 'md',
  className = '',
}) => {
  const src = resolveLogoSrc(channel);
  const [imgError, setImgError] = useState(false);

  useEffect(() => {
    setImgError(false);
  }, [src]);

  const sizeClass = SIZE_CLASSES[size];
  const accent = channel.accentColor || '#06b6d4';

  if (imgError) {
    const label = (channel.callSign?.trim() || String(channel.number)).slice(0, 5).toUpperCase();
    return (
      <div
        className={`${sizeClass} shrink-0 flex items-center justify-center font-black tracking-tight bg-slate-900 border select-none ${className}`}
        style={{ borderColor: `${accent}88`, color: accent }}
        title={channel.name}
      >
        {label}
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={`${channel.name} logo`}
      onError={() => setImgError(true)}
      className={`${sizeClass} shrink-0 object-cover bg-slate-950 border border-slate-800 shadow-sm ${className}`}
    />
  );
};
