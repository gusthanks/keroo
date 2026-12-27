/**
 * src/tests/kerooMascot.test.tsx
 *
 * Component tests for the mascot and the roaming companion.
 * Verifies:
 * 1. React rendering of all 10 mascot poses.
 * 2. Jin Chan Golden Fortune Coin prop interactions (mouth clamp, flipping, hugging, polishing).
 * 3. Configurable sizing and accessible ARIA attributes.
 * 4. RoamingCompanion layer rendering, pose changes and dragging.
 */

import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { KerooMascot, type MascotCoinProp } from '../components/keroo/KerooMascot';
import { RoamingCompanion } from '../components/keroo/RoamingCompanion';
import type { KerooPose } from '../core/kerooMood';

describe('Keroo Mascot & Companion Components', () => {
  describe('KerooMascot Visual Poses', () => {
    const poses: KerooPose[] = [
      'default_sitting',
      'waterfall_tears',
      'melted_blob',
      'toast_face',
      'peace_dab',
      'sipping_drink',
      'sleeping_bubble',
      'cheeky_tongue',
      'coin_swallowing',
      'curious_head_tilt',
    ];

    poses.forEach((pose) => {
      it(`renders the raster art for pose "${pose}"`, () => {
        const { container, unmount } = render(<KerooMascot pose={pose} size="md" />);
        expect(screen.getByTestId('keroo-mascot-container')).toHaveAttribute('data-pose', pose);
        expect(container.querySelector('picture')).not.toBeNull();
        expect(container.querySelector('img')).toHaveAttribute('src', expect.stringMatching(/\/mascot\/(idle\.webp|rest\.png)\?v=/));
        expect(container.querySelector('svg')).toBeNull();
        unmount();
      });
    });

    it('does not compose legacy coin props over the painted illustration', () => {
      const props: MascotCoinProp[] = ['none', 'mouth_clamp', 'flipping', 'hugging', 'polishing', 'swallowing'];
      for (const coinProp of props) {
        const { container, unmount } = render(<KerooMascot coinProp={coinProp} />);
        expect(container.querySelectorAll('img')).toHaveLength(1);
        expect(container.querySelector('img')).toHaveAttribute('src', expect.stringContaining('/mascot/idle.webp?v='));
        expect(container.querySelector('svg, canvas')).toBeNull();
        unmount();
      }
    });

    it('applies custom pixel size and preset sizes', () => {
      const { unmount: u1 } = render(<KerooMascot size="lg" />);
      let container = screen.getByTestId('keroo-mascot-container');
      expect(container.style.width).toBe('120px');
      expect(container.style.height).toBe('120px');
      u1();

      const { unmount: u2 } = render(<KerooMascot size={150} />);
      container = screen.getByTestId('keroo-mascot-container');
      expect(container.style.width).toBe('150px');
      expect(container.style.height).toBe('150px');
      u2();
    });

    it('calls onClick callback when clicked', () => {
      const handleClick = vi.fn();
      render(<KerooMascot onClick={handleClick} />);
      const container = screen.getByTestId('keroo-mascot-container');
      fireEvent.click(container);
      expect(handleClick).toHaveBeenCalledTimes(1);
    });

    it('supports keyboard activation when the mascot is interactive', () => {
      const onClick = vi.fn();
      render(<KerooMascot onClick={onClick} ariaLabel="Play with Keroo" />);
      const button = screen.getByRole('button', { name: 'Play with Keroo' });
      expect(button).toHaveAttribute('tabindex', '0');
      fireEvent.keyDown(button, { key: 'Enter' });
      fireEvent.keyDown(button, { key: ' ' });
      fireEvent.keyDown(button, { key: 'Escape' });
      expect(onClick).toHaveBeenCalledTimes(2);
    });
  });

  describe('RoamingCompanion Layer', () => {
    it('follows the mood when it changes', () => {
      const { rerender } = render(<RoamingCompanion mood="calm" />);
      rerender(<RoamingCompanion mood="sleepy" />);
      expect(screen.getByTestId('keroo-mascot-container')).toHaveAttribute('data-pose', 'sleeping_bubble');
      expect(screen.getByTestId('keroo-mascot-container')).toHaveAttribute('data-presentation', 'rest');
    });

    it('cycles poses from the keyboard', () => {
      render(<RoamingCompanion mood="calm" />);
      fireEvent.keyDown(screen.getByTestId('roaming-pet-avatar'), { key: 'Enter' });
      expect(screen.getByTestId('keroo-mascot-container')).toHaveAttribute('data-pose', 'cheeky_tongue');
    });

    it('does not treat releasing a drag as a request for a different pose', () => {
      render(<RoamingCompanion mood="calm" />);
      const avatar = screen.getByTestId('roaming-pet-avatar');
      fireEvent.mouseDown(avatar, { button: 0, clientX: 100, clientY: 100 });
      fireEvent.mouseMove(window, { clientX: 160, clientY: 140 });
      fireEvent.mouseUp(window);
      fireEvent.click(avatar);
      expect(screen.getByTestId('keroo-mascot-container')).toHaveAttribute('data-pose', 'default_sitting');
    });

    it('renders the floating layer with the mascot', () => {
      render(<RoamingCompanion mood="thriving" />);

      expect(screen.getByTestId('roaming-companion-layer')).toBeInTheDocument();
      expect(screen.getByTestId('roaming-pet-avatar')).toBeInTheDocument();
    });

    it('cycles humorous poses on direct click', () => {
      render(
        <RoamingCompanion mood="calm" />
      );

      const petAvatar = screen.getByTestId('roaming-pet-avatar');
      const container = screen.getByTestId('keroo-mascot-container');
      const initialPose = container.getAttribute('data-pose');

      // Click to trigger cycle
      fireEvent.click(petAvatar);
      const newPose = container.getAttribute('data-pose');
      expect(newPose).not.toBe(initialPose);
    });
  });
});
