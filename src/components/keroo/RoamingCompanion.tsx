/**
 * The mascot that floats over the app on wide screens: it can be dragged, docks to the
 * nearest side edge and changes pose when clicked. Settings can turn it off
 * (`user_settings.roamingPetEnabled`); the caller then simply does not render it.
 */

import React, { useState, useEffect, useRef, useCallback } from 'react';
import type { SupportedLocale } from '../../types';
import type { KerooMood, KerooPose } from '../../core/kerooMood';
import { KerooMascot } from './KerooMascot';
import { translate } from '../../i18n';

export interface RoamingCompanionProps {
  mood?: KerooMood;
  locale?: SupportedLocale;
}

const POSE_FOR_MOOD: Record<KerooMood, KerooPose> = {
  thriving: 'peace_dab',
  sweating: 'waterfall_tears',
  sleepy: 'sleeping_bubble',
  alert: 'curious_head_tilt',
  calm: 'default_sitting',
};

/** Room kept free below the pet: on phones the bottom navigation bar lives there. */
const bottomReserve = () => (window.innerWidth < 768 ? 200 : 100);

export const RoamingCompanion: React.FC<RoamingCompanionProps> = ({ mood = 'calm', locale = 'en-US' }) => {
  const [currentPose, setCurrentPose] = useState<KerooPose>(POSE_FOR_MOOD[mood]);
  const [isDragging, setIsDragging] = useState<boolean>(false);
  const [isPageVisible, setIsPageVisible] = useState(() => typeof document === 'undefined' || !document.hidden);
  const dragMovedRef = useRef(false);

  // Position state (bottom-right dock by default)
  const [position, setPosition] = useState<{ x: number; y: number }>({
    x: typeof window !== 'undefined' ? window.innerWidth - 130 : 500,
    y: typeof window !== 'undefined' ? window.innerHeight - Math.max(150, bottomReserve()) : 500,
  });

  const dragStartRef = useRef<{ startX: number; startY: number; petX: number; petY: number }>({
    startX: 0,
    startY: 0,
    petX: 0,
    petY: 0,
  });

  // Synchronize pose when external mood changes
  useEffect(() => {
    setCurrentPose(POSE_FOR_MOOD[mood]);
  }, [mood]);

  // Adjust position on window resize to keep within bounds
  useEffect(() => {
    const handleResize = () => {
      setPosition((prev) => {
        const maxX = Math.max(20, window.innerWidth - 110);
        const maxY = Math.max(20, window.innerHeight - Math.max(110, bottomReserve()));
        return {
          x: Math.min(Math.max(20, prev.x), maxX),
          y: Math.min(Math.max(20, prev.y), maxY),
        };
      });
    };

    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  // Performance isolation: listen to visibilitychange
  useEffect(() => {
    const handleVisibilityChange = () => {
      setIsPageVisible(!document.hidden);
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => document.removeEventListener('visibilitychange', handleVisibilityChange);
  }, []);

  // Drag interaction
  const handleMouseDown = useCallback((e: React.MouseEvent) => {
    // Only drag with left mouse button
    if (e.button !== 0) return;
    dragMovedRef.current = false;
    setIsDragging(true);
    dragStartRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      petX: position.x,
      petY: position.y,
    };
  }, [position]);

  const handleTouchStart = useCallback((e: React.TouchEvent) => {
    if (e.touches.length === 1) {
      dragMovedRef.current = false;
      setIsDragging(true);
      dragStartRef.current = {
        startX: e.touches[0].clientX,
        startY: e.touches[0].clientY,
        petX: position.x,
        petY: position.y,
      };
    }
  }, [position]);

  useEffect(() => {
    if (!isDragging) return;

    const handleMouseMove = (e: MouseEvent) => {
      const dx = e.clientX - dragStartRef.current.startX;
      const dy = e.clientY - dragStartRef.current.startY;
      if (Math.hypot(dx, dy) > 5) dragMovedRef.current = true;
      const newX = dragStartRef.current.petX + dx;
      const newY = dragStartRef.current.petY + dy;

      setPosition({
        x: Math.min(Math.max(10, newX), window.innerWidth - 100),
        y: Math.min(Math.max(10, newY), window.innerHeight - bottomReserve()),
      });
    };

    const handleTouchMove = (e: TouchEvent) => {
      if (e.touches.length === 1) {
        const dx = e.touches[0].clientX - dragStartRef.current.startX;
        const dy = e.touches[0].clientY - dragStartRef.current.startY;
        if (Math.hypot(dx, dy) > 5) dragMovedRef.current = true;
        const newX = dragStartRef.current.petX + dx;
        const newY = dragStartRef.current.petY + dy;

        setPosition({
          x: Math.min(Math.max(10, newX), window.innerWidth - 100),
          y: Math.min(Math.max(10, newY), window.innerHeight - bottomReserve()),
        });
      }
    };

    const handleMouseUp = () => {
      setIsDragging(false);
      // Spring docking to nearest edge or card border
      setPosition((prev) => {
        const screenW = window.innerWidth;
        const screenH = window.innerHeight;
        // Snap to right edge if in right half, else left edge
        const snapX = prev.x > screenW / 2 ? screenW - 120 : 24;
        const clampedY = Math.min(Math.max(60, prev.y), screenH - Math.max(120, bottomReserve()));
        return { x: snapX, y: clampedY };
      });
    };

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
    window.addEventListener('touchmove', handleTouchMove);
    window.addEventListener('touchend', handleMouseUp);

    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
      window.removeEventListener('touchmove', handleTouchMove);
      window.removeEventListener('touchend', handleMouseUp);
    };
  }, [isDragging]);

  // Click mascot to cycle funny poses or trigger cheeky tongue
  const handlePetClick = () => {
    if (isDragging || dragMovedRef.current) {
      dragMovedRef.current = false;
      return;
    }

    const funnyPoses: KerooPose[] = [
      'cheeky_tongue',
      'peace_dab',
      'toast_face',
      'sipping_drink',
      'coin_swallowing',
      'sleeping_bubble',
      'default_sitting',
    ];

    const nextIndex = (funnyPoses.indexOf(currentPose) + 1) % funnyPoses.length;
    setCurrentPose(funnyPoses[nextIndex]);
  };

  return (
    <aside
      aria-label={translate(locale, 'pet.roaming_aria')}
      data-testid="roaming-companion-layer"
      className={`fixed z-50 group select-none pointer-events-auto transition-transform ${
        isDragging ? 'cursor-grabbing duration-0' : 'cursor-grab duration-300'
      }`}
      style={{
        left: `${position.x}px`,
        top: `${position.y}px`,
        transform: 'translate3d(0, 0, 0)',
      }}
    >
      {/* The draggable mascot */}
      <div
        onMouseDown={handleMouseDown}
        onTouchStart={handleTouchStart}
        onClick={handlePetClick}
        role="button"
        tabIndex={0}
        aria-label={translate(locale, 'pet.play')}
        onKeyDown={(event) => {
          if (event.target !== event.currentTarget) return;
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            handlePetClick();
          }
        }}
        className="relative p-1 rounded-xl touch-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand"
        data-testid="roaming-pet-avatar"
      >
        <KerooMascot
          pose={currentPose}
          size={84}
          animated={!isDragging && isPageVisible}
        />
      </div>

        {/* Hover drag hint pill */}
        <div className="absolute -bottom-2 left-1/2 -translate-x-1/2 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity flex items-center gap-1 px-2 py-0.5 rounded-full bg-neutral-900/80 text-white text-[10px] whitespace-nowrap shadow-sm">
          <span>{translate(locale, 'pet.drag_me')}</span>
        </div>
    </aside>
  );
};
