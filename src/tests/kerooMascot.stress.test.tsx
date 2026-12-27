/**
 * src/tests/kerooMascot.stress.test.tsx
 *
 * Every pose, coin prop and size of the mascot renders one painted image, with static
 * fallbacks for reduced motion, hidden pages and failed animations, and no React warnings.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { KerooMascot, type MascotCoinProp } from '../components/keroo/KerooMascot';
import type { KerooPose } from '../core/kerooMood';

describe('Keroo mascot rendering stress tests', () => {
  // Console spy to verify zero React / SVG rendering warnings
  let consoleErrorSpy: ReturnType<typeof vi.spyOn>;
  let consoleWarnSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    consoleWarnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    consoleErrorSpy.mockRestore();
    consoleWarnSpy.mockRestore();
  });

  // ==========================================================================
  // 1. Mascot SVG Geometry, All 10 Poses, Coin Props & Attribute Integrity
  // ==========================================================================
  describe('1. Raster art, motion fallback and legacy input safety', () => {
    const poses: KerooPose[] = [
      'default_sitting', 'waterfall_tears', 'melted_blob', 'toast_face', 'peace_dab',
      'sipping_drink', 'sleeping_bubble', 'cheeky_tongue', 'coin_swallowing', 'curious_head_tilt',
    ];
    poses.forEach((pose) => {
      it(`renders a static raster fallback for "${pose}" without warnings`, () => {
        const { container } = render(<KerooMascot pose={pose} animated={false} />);
        expect(screen.getByTestId('keroo-mascot-container')).toHaveAttribute('role', 'img');
        expect(container.querySelector('img')).toHaveAttribute('src', expect.stringMatching(/\/mascot\/(idle|rest)\.png\?v=/));
        expect(container.querySelector('svg')).toBeNull();
        expect(container.querySelector('source')).toBeNull();
        expect(consoleErrorSpy).not.toHaveBeenCalled();
        expect(consoleWarnSpy).not.toHaveBeenCalled();
      });
    });

    it('provides a real PNG source for prefers-reduced-motion', () => {
      const { container } = render(<KerooMascot />);
      expect(container.querySelector('source')).toHaveAttribute('media', '(prefers-reduced-motion: reduce)');
      expect(container.querySelector('source')).toHaveAttribute('srcset', expect.stringContaining('/mascot/idle.png?v='));
      expect(container.querySelector('img')).toHaveAttribute('src', expect.stringContaining('/mascot/idle.webp?v='));
    });

    it('keeps every pose/coin combination to one coherent painted character', () => {
      const props: MascotCoinProp[] = ['none', 'mouth_clamp', 'flipping', 'hugging', 'polishing', 'swallowing'];
      for (const pose of poses) for (const coinProp of props) {
        const { container, unmount } = render(<KerooMascot pose={pose} coinProp={coinProp} />);
        expect(container.querySelectorAll('img')).toHaveLength(1);
        expect(container.querySelectorAll('svg, canvas')).toHaveLength(0);
        expect(consoleErrorSpy).not.toHaveBeenCalled();
        expect(consoleWarnSpy).not.toHaveBeenCalled();
        unmount();
      }
    });

    it('switches to a static PNG when the document is hidden', () => {
      const visibility = vi.spyOn(document, 'hidden', 'get');
      const { container } = render(<KerooMascot />);
      act(() => { visibility.mockReturnValue(true); document.dispatchEvent(new Event('visibilitychange')); });
      expect(container.querySelector('img')).toHaveAttribute('src', expect.stringContaining('/mascot/idle.png?v='));
      act(() => { visibility.mockReturnValue(false); document.dispatchEvent(new Event('visibilitychange')); });
      expect(container.querySelector('img')).toHaveAttribute('src', expect.stringContaining('/mascot/idle.webp?v='));
      visibility.mockRestore();
    });

    it('falls back to the static frame if the animation cannot load', () => {
      const { container } = render(<KerooMascot />);
      fireEvent.error(container.querySelector('img')!);
      expect(container.querySelector('img')).toHaveAttribute('src', expect.stringContaining('/mascot/idle.png?v='));
    });

    it('uses native density candidates for tiny portraits instead of shrinking the whole scene', () => {
      const { container } = render(<KerooMascot size={24} />);
      expect(container.querySelector('img')).toHaveAttribute('src', expect.stringContaining('/icons/portrait-'));
      expect(container.querySelector('img')).toHaveAttribute('srcset', expect.stringContaining('64w'));
      expect(container.querySelector('img')).toHaveAttribute('sizes', '24px');
      expect(container.querySelector('source')).toBeNull();
    });

    it('verifies size preset mapping and custom pixel sizes', () => {
      const presets: Array<{ size: 'xs' | 'sm' | 'md' | 'lg' | 'xl'; expectedPx: string }> = [
        { size: 'xs', expectedPx: '32px' },
        { size: 'sm', expectedPx: '48px' },
        { size: 'md', expectedPx: '80px' },
        { size: 'lg', expectedPx: '120px' },
        { size: 'xl', expectedPx: '180px' },
      ];

      presets.forEach(({ size, expectedPx }) => {
        const { unmount } = render(<KerooMascot size={size} />);
        const el = screen.getByTestId('keroo-mascot-container');
        expect(el.style.width).toBe(expectedPx);
        expect(el.style.height).toBe(expectedPx);
        unmount();
      });

      // Custom numeric size
      const { unmount: uCustom } = render(<KerooMascot size={240} />);
      const customEl = screen.getByTestId('keroo-mascot-container');
      expect(customEl.style.width).toBe('240px');
      expect(customEl.style.height).toBe('240px');
      uCustom();
    });
  });
});
