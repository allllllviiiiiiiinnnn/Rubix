import { useEffect, useRef, useState } from 'react';
import {
  getAvatarCacheKey,
  renderAvatarThumbnail,
  renderItemThumbnail,
} from '../../rubix/thumbnailRenderer';
import type { AvatarConfig, RubixItem } from '../../rubix/types';

interface Avatar2DProps {
  avatar: AvatarConfig;
  variant: 'headshot' | 'full';
  className?: string;
}

/**
 * Displays a real WebGL 3D rendered PNG snapshot of the player's actual R6 avatar rig.
 */
export function Avatar2D({ avatar, variant, className = '' }: Avatar2DProps) {
  const key = getAvatarCacheKey(avatar, variant);
  const [src, setSrc] = useState<string | null>(() => renderAvatarThumbnail(avatar, variant));
  const [failed, setFailed] = useState(false);
  const hasRenderedOnce = useRef(src !== null);

  useEffect(() => {
    const delay = hasRenderedOnce.current ? 60 : 0;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      if (cancelled) return;
      const next = renderAvatarThumbnail(avatar, variant);
      if (next) {
        hasRenderedOnce.current = true;
        setSrc(next);
        setFailed(false);
      } else {
        setFailed(true);
      }
    }, delay);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [key]);

  if (!src) {
    return (
      <div
        role="img"
        aria-label={variant === 'headshot' ? 'Avatar headshot' : '2D avatar preview'}
        className={`flex items-center justify-center bg-[#eaeef2] text-[11px] font-medium text-[#69727a] ${className}`}
      >
        {failed ? 'No preview' : ''}
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={variant === 'headshot' ? 'Avatar headshot' : 'Avatar snapshot'}
      draggable={false}
      className={`block bg-[#eaeef2] select-none ${
        variant === 'headshot' ? 'object-cover' : 'object-contain'
      } ${className}`}
    />
  );
}

interface ItemThumbProps {
  item: RubixItem;
  className?: string;
}

/**
 * Displays a real WebGL 3D rendered PNG snapshot of the actual catalog item mesh.
 */
export function ItemThumbnail({ item, className = '' }: ItemThumbProps) {
  const [src, setSrc] = useState<string | null>(() => renderItemThumbnail(item));
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const next = renderItemThumbnail(item);
    if (next) {
      setSrc(next);
      setFailed(false);
    } else {
      setFailed(true);
    }
  }, [item.id]);

  if (!src) {
    return (
      <div
        role="img"
        aria-label={item.name}
        className={`flex items-center justify-center bg-[#eff2f4] text-[10px] font-medium text-[#69727a] ${className}`}
      >
        {failed ? 'No preview' : ''}
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={item.name}
      draggable={false}
      className={`block bg-[#eff2f4] object-contain select-none ${className}`}
    />
  );
}
