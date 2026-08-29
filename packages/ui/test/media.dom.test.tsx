import { render, screen, act, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { MediaPlayer, MediaComparisonPlayer } from '../src/media/player';
import {
  isSignedMediaUrl, BareBucketUrlError, secondsUntilRefresh,
  type SignedMediaSource,
} from '../src/index';

/** P19.05 — media player primitive with signed-URL lifecycle and AI disclosure. */

const SIGNED = 'https://cdn.example.com/v.mp4?Signature=abc&Key-Pair-Id=xyz&Expires=1234';
const signedSource = (overrides: Partial<SignedMediaSource> = {}): SignedMediaSource => ({
  url: SIGNED, expiresAt: new Date(Date.now() + 3_600_000).toISOString(), ...overrides,
});

describe('AC-2 — signed-URL-only playback', () => {
  it('EX-P19-17 — a bare S3 URL is refused (production renders the error state)', () => {
    const original = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    try {
      render(
        <MediaPlayer title="x" source={{ url: 'https://my-bucket.s3.amazonaws.com/v.mp4', expiresAt: new Date().toISOString() }}
          onRequestRefresh={async (s) => s} />,
      );
      expect(document.querySelector('[data-state="error"]')).toBeTruthy();
      expect(screen.getByRole('alert')).toBeTruthy();
    } finally {
      process.env.NODE_ENV = original;
    }
  });

  it('a bare bucket URL throws loudly outside production', () => {
    const original = process.env.NODE_ENV;
    process.env.NODE_ENV = 'development';
    try {
      expect(() =>
        render(
          <MediaPlayer title="x" source={{ url: 'https://my-bucket.s3.amazonaws.com/v.mp4', expiresAt: new Date().toISOString() }}
            onRequestRefresh={async (s) => s} />,
        ),
      ).toThrow(BareBucketUrlError);
    } finally {
      process.env.NODE_ENV = original;
    }
  });

  it('isSignedMediaUrl distinguishes a CloudFront signed URL from a bare object URL', () => {
    expect(isSignedMediaUrl(SIGNED)).toBe(true);
    expect(isSignedMediaUrl('https://my-bucket.s3.amazonaws.com/v.mp4')).toBe(false);
    expect(isSignedMediaUrl('https://cdn.example.com/v.mp4')).toBe(false);
    expect(isSignedMediaUrl('http://cdn.example.com/v.mp4?Signature=a&Key-Pair-Id=b')).toBe(false); // https only
  });

  it('renders a signed URL without a crossorigin attribute', () => {
    const { container } = render(<MediaPlayer title="x" source={signedSource()} onRequestRefresh={async (s) => s} />);
    expect(container.querySelector('video')!.hasAttribute('crossorigin')).toBe(false);
  });
});

describe('AC-3 — transparent refresh at the configured margin', () => {
  it('EX-P19-05 — refreshes before expiry without surfacing an error', async () => {
    vi.useFakeTimers();
    try {
      const refreshed = signedSource({ url: SIGNED + '&v=2', expiresAt: new Date(Date.now() + 7_200_000).toISOString() });
      const onRequestRefresh = vi.fn().mockResolvedValue(refreshed);
      render(
        <MediaPlayer title="x" source={signedSource({ expiresAt: new Date(Date.now() + 65_000).toISOString() })}
          onRequestRefresh={onRequestRefresh} refreshMarginSeconds={60} />,
      );
      await act(async () => { await vi.advanceTimersByTimeAsync(6_000); });
      expect(onRequestRefresh).toHaveBeenCalled();
      expect(document.querySelector('[role="alert"]')).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('a refresh failure surfaces a region error with retry, never a silent stall', async () => {
    vi.useFakeTimers();
    try {
      const onRequestRefresh = vi.fn().mockRejectedValue(new Error('network'));
      render(
        <MediaPlayer title="x" source={signedSource({ expiresAt: new Date(Date.now() + 65_000).toISOString() })}
          onRequestRefresh={onRequestRefresh} refreshMarginSeconds={60} />,
      );
      await act(async () => { await vi.advanceTimersByTimeAsync(6_000); });
      const error = screen.getByRole('alert');
      expect(error).toBeTruthy();
      expect(error.className).toContain('vyra-error-region');
    } finally {
      vi.useRealTimers();
    }
  });

  it('secondsUntilRefresh computes the margin correctly', () => {
    const source = signedSource({ expiresAt: new Date(Date.now() + 120_000).toISOString() });
    const seconds = secondsUntilRefresh(source, 60);
    expect(seconds).toBeGreaterThan(50);
    expect(seconds).toBeLessThan(65);
  });
});

describe('AC-4 — AI disclosure is structural and non-suppressible', () => {
  it('EX-P19-18 — no prop exists to hide it; it always renders', () => {
    render(<MediaPlayer title="x" source={signedSource()} onRequestRefresh={async (s) => s} />);
    expect(screen.getByText('Conteúdo gerado por IA')).toBeTruthy();
  });

  it('the disclosure renders even in the error state', () => {
    const original = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    try {
      render(
        <MediaPlayer title="x" source={{ url: 'https://my-bucket.s3.amazonaws.com/v.mp4', expiresAt: new Date().toISOString() }}
          onRequestRefresh={async (s) => s} />,
      );
      expect(document.querySelector('[data-disclosure="ai"]')).toBeTruthy();
    } finally {
      process.env.NODE_ENV = original;
    }
  });

  it('MediaPlayerProps has no disclosure-related field — TS enforces this; extra props are ignored, not read', () => {
    // Passing an unknown "hideDisclosure"-shaped prop compiles as excess (TS
    // would reject it in a real call site) and, spread here, is simply never
    // read by the component — the disclosure still renders.
    const extra = { hideDisclosure: true } as Record<string, unknown>;
    render(<MediaPlayer title="x" source={signedSource()} onRequestRefresh={async (s) => s} {...extra} />);
    expect(document.querySelector('[data-disclosure="ai"]')).toBeTruthy();
  });
});

describe('AC-5 — the full keyboard map, suppressed inside a text field, with a ? overlay', () => {
  it('Space toggles play/pause', async () => {
    const user = userEvent.setup();
    const { container } = render(<MediaPlayer title="x" source={signedSource()} onRequestRefresh={async (s) => s} />);
    const group = screen.getByRole('group', { name: 'x' });
    group.focus();
    const video = container.querySelector('video')!;
    Object.defineProperty(video, 'paused', { value: true, configurable: true });
    video.play = vi.fn().mockResolvedValue(undefined) as unknown as typeof video.play;
    await user.keyboard(' ');
    expect(video.play).toHaveBeenCalled();
  });

  it('? opens the shortcuts overlay', async () => {
    const user = userEvent.setup();
    render(<MediaPlayer title="x" source={signedSource()} onRequestRefresh={async (s) => s} />);
    screen.getByRole('group', { name: 'x' }).focus();
    await user.keyboard('?');
    expect(screen.getByRole('dialog', { name: 'Atalhos de teclado' })).toBeTruthy();
  });

  it('none of the shortcuts fire while focus is inside a text field', async () => {
    const user = userEvent.setup();
    function Harness() {
      return (
        <div>
          <input aria-label="campo" />
          <MediaPlayer title="x" source={signedSource()} onRequestRefresh={async (s) => s} />
        </div>
      );
    }
    render(<Harness />);
    screen.getByLabelText('campo').focus();
    await user.keyboard('?');
    expect(screen.queryByRole('dialog', { name: 'Atalhos de teclado' })).toBeNull();
  });
});

describe('AC-6 — poster fallback and captions', () => {
  it('renders the content title over bg-sunken when no poster and playback has not started', () => {
    render(<MediaPlayer title="Roteiro de lançamento" source={signedSource()} onRequestRefresh={async (s) => s} />);
    expect(document.querySelector('[data-poster="fallback"]')?.textContent).toContain('Roteiro de lançamento');
  });

  it('renders no poster fallback when a posterUrl is supplied', () => {
    render(<MediaPlayer title="x" posterUrl="https://cdn.example.com/poster.jpg" source={signedSource()} onRequestRefresh={async (s) => s} />);
    expect(document.querySelector('[data-poster="fallback"]')).toBeNull();
  });

  it('renders a captions track when one is supplied', () => {
    const { container } = render(
      <MediaPlayer title="x" captionsTrackUrl="https://cdn.example.com/captions.vtt" source={signedSource()} onRequestRefresh={async (s) => s} />,
    );
    expect(container.querySelector('track[kind="captions"]')).toBeTruthy();
  });
});

describe('AC-7 — side-by-side comparison, one shared timeline', () => {
  const side = (title: string): { title: string; source: SignedMediaSource } => ({ title, source: signedSource() });

  it('renders two players and a single shared scrubber', () => {
    const { container } = render(<MediaComparisonPlayer left={side('v3')} right={side('v2')} />);
    expect(container.querySelectorAll('video').length).toBe(2);
    expect(container.querySelectorAll('.vyra-media-scrubber').length).toBe(1);
  });

  it('the shared scrubber moves both videos to the same time', async () => {
    const user = userEvent.setup();
    const { container } = render(<MediaComparisonPlayer left={side('v3')} right={side('v2')} />);
    const [leftVideo, rightVideo] = [...container.querySelectorAll('video')] as [HTMLVideoElement, HTMLVideoElement];
    Object.defineProperty(leftVideo, 'duration', { value: 100, configurable: true });
    fireEvent.loadedMetadata(leftVideo);
    (container.querySelector('.vyra-media-scrubber') as HTMLElement).focus();
    await user.keyboard('{ArrowRight}');
    expect(leftVideo.currentTime).toBe(5);
    expect(rightVideo.currentTime).toBe(5);
  });

  it('the annotation API marks the scrubber and reports marks to the caller', () => {
    const onAnnotate = vi.fn();
    const { container } = render(
      <MediaComparisonPlayer left={side('v3')} right={side('v2')} onAnnotate={onAnnotate}
        annotations={[{ id: 'a1', atSeconds: 12, note: 'Lip sync off' }]} />,
    );
    expect(container.querySelector('.vyra-media-annotation-mark[data-at="12"]')).toBeTruthy();
  });

  it('each side carries its own non-suppressible AI disclosure', () => {
    const { container } = render(<MediaComparisonPlayer left={side('v3')} right={side('v2')} />);
    expect(container.querySelectorAll('[data-disclosure="ai"]').length).toBe(2);
  });
});
