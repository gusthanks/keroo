import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { Header } from '../components/layout';
import { I18nProvider } from '../i18n';

const read = (file: string) => readFileSync(resolve(process.cwd(), file), 'utf8');

describe('Top of the installed app on the iPhone', () => {
  it('starts below the clock instead of drawing under it', () => {
    const page = new DOMParser().parseFromString(read('index.html'), 'text/html');
    const style = page.querySelector('meta[name="apple-mobile-web-app-status-bar-style"]');
    expect(style?.getAttribute('content')).toBe('default');
  });

  it('keeps the header opaque, so iOS paints the clock area with its colour', () => {
    render(
      <I18nProvider initialLanguage="pt-BR">
        <Header title="Gastos" />
      </I18nProvider>
    );
    const header = screen.getByTestId('app-header');
    expect(header).toHaveClass('bg-surface-card', 'sticky', 'top-0');
    expect(header.className).not.toMatch(/backdrop-|bg-surface-card\//);
  });

  it('draws the black strip behind the clock only where iOS always shows a white clock', () => {
    const css = read('src/index.css');
    const strip = css.indexOf('html:not(.dark) body::before');
    expect(css.lastIndexOf('@supports not (anchor-name', strip)).toBeGreaterThan(-1);
    expect(css.split('html:not(.dark) body::before')).toHaveLength(2);
  });
});
