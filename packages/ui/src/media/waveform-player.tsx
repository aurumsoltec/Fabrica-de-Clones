'use client';

import { useCallback, useRef, useState, type KeyboardEvent } from 'react';
import { translate } from '../i18n/strings';
import { BareBucketUrlError, isSignedMediaUrl, type SignedMediaSource } from './signed-url';
import { ErrorState } from '../states/states';

/**
 * Compact waveform player — §24.6 (P19.06 AC-1, AC-2).
 *
 * The peak array is supplied as data (`OQ-P19-01`: computed during ingestion,
 * `P11.07`). This component performs no client-side audio decoding — it never
 * touches `AudioContext.decodeAudioData` or an `AnalyserNode`; the `<audio>`
 * element exists only to play the signed URL, not to derive the waveform.
 */

export const WAVEFORM_HEIGHT_PX = 32;

const isTextFieldFocused = (): boolean => {
  const el = document.activeElement;
  return el?.tagName === 'INPUT' || el?.tagName === 'TEXTAREA' || (el as HTMLElement | null)?.isContentEditable === true;
};

export interface WaveformPlayerProps {
  source: SignedMediaSource;
  /** Precomputed, normalised 0..1 amplitude per bar. Never derived in the browser. */
  peaks: readonly number[];
  title: string;
}

export function WaveformPlayer({ source, peaks, title }: WaveformPlayerProps) {
  const audioRef = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);

  const togglePlay = useCallback(() => {
    const a = audioRef.current;
    if (!a) return;
    if (a.paused) void a.play(); else a.pause();
  }, []);

  const seekBy = useCallback((deltaSeconds: number) => {
    const a = audioRef.current;
    if (!a) return;
    a.currentTime = Math.max(0, Math.min(a.duration || Infinity, a.currentTime + deltaSeconds));
  }, []);

  // §24.3 minus the video-only keys (frame step, fullscreen, captions).
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (isTextFieldFocused()) return;
    const a = audioRef.current;
    const key = event.key;
    if (key === ' ' || key.toLowerCase() === 'k') { event.preventDefault(); togglePlay(); return; }
    if (key === 'ArrowLeft') { event.preventDefault(); seekBy(-5); return; }
    if (key === 'ArrowRight') { event.preventDefault(); seekBy(5); return; }
    if (key.toLowerCase() === 'j') { event.preventDefault(); seekBy(-10); return; }
    if (key.toLowerCase() === 'l') { event.preventDefault(); seekBy(10); return; }
    if (key === 'ArrowUp') { event.preventDefault(); if (a) a.volume = Math.min(1, a.volume + 0.1); return; }
    if (key === 'ArrowDown') { event.preventDefault(); if (a) a.volume = Math.max(0, a.volume - 0.1); return; }
    if (key.toLowerCase() === 'm') { event.preventDefault(); if (a) a.muted = !a.muted; return; }
    if (/^[0-9]$/.test(key) && a && Number.isFinite(a.duration)) {
      event.preventDefault();
      a.currentTime = (Number(key) / 10) * a.duration;
    }
  };

  if (!isSignedMediaUrl(source.url)) {
    const isDev = typeof process !== 'undefined' && process.env?.NODE_ENV !== 'production';
    if (isDev) throw new BareBucketUrlError(source.url);
    return <ErrorState scope="region" code="validation_failed" />;
  }

  const playedRatio = duration > 0 ? currentTime / duration : 0;
  const playedBars = Math.round(peaks.length * playedRatio);

  return (
    <div className="vyra-waveform-player" role="group" aria-label={title} tabIndex={0} onKeyDown={onKeyDown}>
      <audio
        ref={audioRef} src={source.url}
        onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)}
        onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
        onLoadedMetadata={(e) => setDuration(e.currentTarget.duration)}
      />
      <button type="button" onClick={togglePlay} aria-label={playing ? translate('waveform.pause') : translate('waveform.play')}>
        {playing ? '⏸' : '▶'}
      </button>
      <div className="vyra-waveform-bars" data-height={WAVEFORM_HEIGHT_PX} aria-hidden="true">
        {peaks.map((amplitude, index) => (
          <span
            key={index}
            className="vyra-waveform-bar"
            data-played={index < playedBars || undefined}
            style={{ height: `${Math.round(amplitude * 100)}%` }}
          />
        ))}
      </div>
    </div>
  );
}
