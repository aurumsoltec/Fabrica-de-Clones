'use client';

import {
  useCallback, useEffect, useRef, useState, type KeyboardEvent,
} from 'react';
import { ErrorState } from '../states/states';
import { translate } from '../i18n/strings';
import {
  BareBucketUrlError, DEFAULT_REFRESH_MARGIN_SECONDS, isSignedMediaUrl,
  secondsUntilRefresh, type SignedMediaSource,
} from './signed-url';

/**
 * The media player primitive — §24.1-§24.5 (P19.05).
 *
 * A custom control layer over the native `<video>` element. No third-party
 * player dependency — this is deliberately the one media primitive that does
 * not wrap one of the five ADR-0035 libraries, because none of them is
 * needed: the platform element already gives correct decoding, buffering and
 * a11y-relevant media events.
 */

const isTextFieldFocused = (): boolean => {
  const el = document.activeElement;
  if (!el) return false;
  const tag = el.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || (el as HTMLElement).isContentEditable;
};

function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) seconds = 0;
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

/**
 * §24.4 / FF-15 — structural and non-suppressible. There is no prop that can
 * hide it: the component simply always renders it.
 */
function AiDisclosure() {
  return (
    <span className="vyra-media-disclosure vyra-type-label-sm" data-disclosure="ai" role="status">
      {translate('media.aiDisclosure')}
    </span>
  );
}

const AUTO_HIDE_MS = 2500;

export interface MediaAnnotation {
  readonly id: string;
  readonly atSeconds: number;
  readonly note: string;
}

export interface MediaPlayerProps {
  source: SignedMediaSource;
  title: string;
  /** §24.2 — the first ingested frame, when the ingestion pipeline produced one. */
  posterUrl?: string;
  captionsTrackUrl?: string;
  /** NG2 — the primitive never mints a signed URL; it only asks the caller for a fresh one. */
  onRequestRefresh: (current: SignedMediaSource) => Promise<SignedMediaSource>;
  refreshMarginSeconds?: number;
  frameDurationSeconds?: number;
  onAnnotate?: (atSeconds: number, note: string) => void;
  annotations?: readonly MediaAnnotation[];
  /** Injected so tests do not depend on real elapsed time. */
  now?: () => Date;
}

export function MediaPlayer({
  source, title, posterUrl, captionsTrackUrl, onRequestRefresh,
  refreshMarginSeconds = DEFAULT_REFRESH_MARGIN_SECONDS, frameDurationSeconds = 1 / 30,
  onAnnotate, annotations = [], now = () => new Date(),
}: MediaPlayerProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [currentSource, setCurrentSource] = useState(source);
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(false);
  const [volume, setVolume] = useState(1);
  const [rate, setRate] = useState(1);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [controlsVisible, setControlsVisible] = useState(true);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [refreshError, setRefreshError] = useState(false);
  const [captionsOn, setCaptionsOn] = useState(true);

  const sourceIsValid = isSignedMediaUrl(currentSource.url);

  // AC-3 — transparent refresh at the configured margin before expiry. Every
  // hook below runs unconditionally (Rules of Hooks) even when the current
  // source is invalid; the effect itself is a no-op in that case, since there
  // is nothing safe to schedule a refresh for.
  useEffect(() => {
    if (!sourceIsValid) return undefined;
    const delayMs = Math.max(0, secondsUntilRefresh(currentSource, refreshMarginSeconds, now())) * 1000;
    const timer = setTimeout(async () => {
      try {
        const next = await onRequestRefresh(currentSource);
        if (!isSignedMediaUrl(next.url)) throw new BareBucketUrlError(next.url);
        const video = videoRef.current;
        const resumeAt = video?.currentTime ?? 0;
        const wasPlaying = video ? !video.paused : playing;
        setCurrentSource(next);
        setRefreshError(false);
        // Restore position/playback once the new source is ready — the
        // closest a plain <video src> swap gets to "does not interrupt
        // playback": no error, no manual step, resumes where it left off.
        requestAnimationFrame(() => {
          const v = videoRef.current;
          if (!v) return;
          v.currentTime = resumeAt;
          if (wasPlaying) void v.play();
        });
      } catch {
        setRefreshError(true);
      }
    }, delayMs);
    return () => clearTimeout(timer);
    // `playing`/`onRequestRefresh` deliberately excluded: including them would
    // reset this timer on every play/pause or on a caller re-render, which is
    // exactly the churn a "schedule once per source" timer must not have.
  }, [currentSource, sourceIsValid, refreshMarginSeconds]);

  const retryRefresh = useCallback(async () => {
    try {
      const next = await onRequestRefresh(currentSource);
      if (!isSignedMediaUrl(next.url)) throw new BareBucketUrlError(next.url);
      setCurrentSource(next);
      setRefreshError(false);
    } catch {
      setRefreshError(true);
    }
  }, [currentSource, onRequestRefresh]);

  // §24.2 — controls auto-hide after 2.5s of inactivity, only while playing.
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const revealControls = useCallback(() => {
    setControlsVisible(true);
    if (hideTimer.current) clearTimeout(hideTimer.current);
    if (playing) hideTimer.current = setTimeout(() => setControlsVisible(false), AUTO_HIDE_MS);
  }, [playing]);
  useEffect(() => { revealControls(); }, [playing, revealControls]);
  useEffect(() => () => { if (hideTimer.current) clearTimeout(hideTimer.current); }, []);

  const togglePlay = useCallback(() => {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) void v.play(); else v.pause();
  }, []);

  const seekBy = useCallback((deltaSeconds: number) => {
    const v = videoRef.current;
    if (!v) return;
    v.currentTime = Math.max(0, Math.min(v.duration || Infinity, v.currentTime + deltaSeconds));
  }, []);

  const seekToDecile = useCallback((digit: number) => {
    const v = videoRef.current;
    if (!v || !Number.isFinite(v.duration)) return;
    v.currentTime = (digit / 10) * v.duration;
  }, []);

  const stepFrame = useCallback((direction: 1 | -1) => {
    const v = videoRef.current;
    if (!v || !v.paused) return;
    v.currentTime = Math.max(0, v.currentTime + direction * frameDurationSeconds);
  }, [frameDurationSeconds]);

  // §24.3 — the full keyboard map; nothing fires while focus is in a text field.
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (isTextFieldFocused()) return;
    const v = videoRef.current;
    const key = event.key;
    if (key === '?') { event.preventDefault(); setShortcutsOpen(true); return; }
    if (key === ' ' || key.toLowerCase() === 'k') { event.preventDefault(); togglePlay(); return; }
    if (key === 'ArrowLeft') { event.preventDefault(); seekBy(-5); return; }
    if (key === 'ArrowRight') { event.preventDefault(); seekBy(5); return; }
    if (key.toLowerCase() === 'j') { event.preventDefault(); seekBy(-10); return; }
    if (key.toLowerCase() === 'l') { event.preventDefault(); seekBy(10); return; }
    if (key === ',') { event.preventDefault(); stepFrame(-1); return; }
    if (key === '.') { event.preventDefault(); stepFrame(1); return; }
    if (key === 'ArrowUp') { event.preventDefault(); if (v) { const n = Math.min(1, v.volume + 0.1); v.volume = n; setVolume(n); } return; }
    if (key === 'ArrowDown') { event.preventDefault(); if (v) { const n = Math.max(0, v.volume - 0.1); v.volume = n; setVolume(n); } return; }
    if (key.toLowerCase() === 'm') { event.preventDefault(); if (v) { v.muted = !v.muted; setMuted(v.muted); } return; }
    if (key.toLowerCase() === 'f') {
      event.preventDefault();
      const container = (event.currentTarget as HTMLDivElement);
      if (container.requestFullscreen) void container.requestFullscreen().catch(() => {});
      return;
    }
    if (key.toLowerCase() === 'c') { event.preventDefault(); setCaptionsOn((c) => !c); return; }
    if (/^[0-9]$/.test(key)) { event.preventDefault(); seekToDecile(Number(key)); }
  };

  // AC-2 — refuse a bare bucket/public object URL. Loud in development, an
  // error state in production; never a silent render of an unsafe source.
  // Placed after every hook above (Rules of Hooks): a later prop change that
  // makes the source invalid must not change how many hooks this component
  // calls.
  if (!sourceIsValid) {
    const isDev = typeof process !== 'undefined' && process.env?.NODE_ENV !== 'production';
    if (isDev) throw new BareBucketUrlError(currentSource.url);
    return (
      <div className="vyra-media-frame" data-state="error">
        <ErrorState scope="region" code="validation_failed" />
        <AiDisclosure />
      </div>
    );
  }

  return (
    <div
      className="vyra-media-frame" data-state="ready"
      onKeyDown={onKeyDown} onMouseMove={revealControls} tabIndex={0}
      role="group" aria-label={title}
    >
      {/* AC-6 — poster: first ingested frame, or a bg-sunken title card. Never a spinner over black. */}
      <video
        ref={videoRef}
        key={currentSource.url}
        src={currentSource.url}
        poster={posterUrl}
        // AC-2 — a signed CloudFront URL is never crossorigin to a public
        // object; this primitive does not set `crossOrigin` at all.
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
        onLoadedMetadata={(e) => setDuration(e.currentTarget.duration)}
        onVolumeChange={(e) => { setVolume(e.currentTarget.volume); setMuted(e.currentTarget.muted); }}
      >
        {captionsTrackUrl && (
          <track kind="captions" src={captionsTrackUrl} default={captionsOn} />
        )}
      </video>
      {!posterUrl && !playing && currentTime === 0 && (
        <div className="vyra-media-poster-fallback" data-poster="fallback">
          <p className="vyra-type-heading-sm">{title}</p>
        </div>
      )}

      {refreshError && (
        <ErrorState scope="region" code="provider_unavailable" onRetry={retryRefresh} isWrite={false} />
      )}

      <div className="vyra-media-controls" data-scrim="media" data-visible={controlsVisible}>
        <button type="button" onClick={togglePlay} aria-label={playing ? translate('media.pause') : translate('media.play')}>
          {playing ? '⏸' : '▶'}
        </button>
        <div
          className="vyra-media-scrubber" role="slider" aria-label={translate('media.time', undefined, { elapsed: formatTime(currentTime), total: formatTime(duration) })}
          aria-valuemin={0} aria-valuemax={Math.round(duration)} aria-valuenow={Math.round(currentTime)}
          tabIndex={0}
        >
          {annotations.map((mark) => (
            <span key={mark.id} className="vyra-media-annotation-mark" data-at={mark.atSeconds}
              title={translate('media.annotationAt', undefined, { time: formatTime(mark.atSeconds) })} />
          ))}
        </div>
        <span className="vyra-type-mono-sm" data-tabular="true">
          {translate('media.time', undefined, { elapsed: formatTime(currentTime), total: formatTime(duration) })}
        </span>
        <button type="button" onClick={() => { const v = videoRef.current; if (v) { v.muted = !v.muted; setMuted(v.muted); } }}
          aria-label={muted ? translate('media.unmute') : translate('media.mute')}>
          {muted ? '🔇' : '🔊'}
        </button>
        <input
          type="range" min={0} max={1} step={0.1} value={volume}
          aria-label={translate('media.volume')}
          onChange={(e) => { const v = videoRef.current; const n = Number(e.target.value); if (v) v.volume = n; setVolume(n); }}
        />
        <label className="vyra-type-body-sm">
          {translate('media.playbackRate')}
          <select value={rate} onChange={(e) => { const v = videoRef.current; const n = Number(e.target.value); if (v) v.playbackRate = n; setRate(n); }}>
            {[0.5, 1, 1.5, 2].map((r) => <option key={r} value={r}>{r}×</option>)}
          </select>
        </label>
        {onAnnotate && (
          <button type="button" onClick={() => onAnnotate(currentTime, '')} aria-label={translate('media.annotationAdd')}>
            ⚑
          </button>
        )}
        <button type="button" onClick={() => setCaptionsOn((c) => !c)} aria-pressed={captionsOn} aria-label={translate('media.captions')}>
          CC
        </button>
        <button
          type="button"
          onClick={() => {
            const container = videoRef.current?.parentElement;
            if (container?.requestFullscreen) void container.requestFullscreen().catch(() => {});
          }}
          aria-label={translate('media.fullscreen')}
        >
          ⛶
        </button>
      </div>

      <AiDisclosure />

      {shortcutsOpen && (
        <div role="dialog" aria-label={translate('media.shortcuts')} className="vyra-media-shortcuts" data-elevation="e4">
          <button type="button" onClick={() => setShortcutsOpen(false)} aria-label={translate('common.close')}>×</button>
          <ul>
            <li>Space / K — {translate('media.play')}/{translate('media.pause')}</li>
            <li>← / → — ±5s</li>
            <li>J / L — ±10s</li>
            <li>, / . — frame step</li>
            <li>↑ / ↓ — {translate('media.volume')}</li>
            <li>M — {translate('media.mute')}</li>
            <li>F — {translate('media.fullscreen')}</li>
            <li>C — {translate('media.captions')}</li>
            <li>0-9 — seek</li>
          </ul>
        </div>
      )}
    </div>
  );
}

// ── Side-by-side comparison mode — §24.5 (AC-7) ─────────────────────────────

export interface ComparisonSide {
  readonly source: SignedMediaSource;
  readonly title: string;
  readonly posterUrl?: string;
}

export interface MediaComparisonPlayerProps {
  left: ComparisonSide;
  right: ComparisonSide;
  onAnnotate?: (atSeconds: number, note: string) => void;
  annotations?: readonly MediaAnnotation[];
}

/**
 * Two players, one shared timeline. Used for revision *n* against *n-1*
 * (§24.5) — the scrubber drives both `<video>` elements, and each side keeps
 * its own non-suppressible disclosure because each is a distinct
 * VYRA-produced video.
 */
export function MediaComparisonPlayer({ left, right, onAnnotate, annotations = [] }: MediaComparisonPlayerProps) {
  const leftRef = useRef<HTMLVideoElement>(null);
  const rightRef = useRef<HTMLVideoElement>(null);
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);

  const leftValid = isSignedMediaUrl(left.source.url);
  const rightValid = isSignedMediaUrl(right.source.url);

  const togglePlay = useCallback(() => {
    const [a, b] = [leftRef.current, rightRef.current];
    if (!a || !b) return;
    if (a.paused) { void a.play(); void b.play(); } else { a.pause(); b.pause(); }
  }, []);

  const scrubTo = useCallback((seconds: number) => {
    const [a, b] = [leftRef.current, rightRef.current];
    if (a) a.currentTime = seconds;
    if (b) b.currentTime = seconds;
    setCurrentTime(seconds);
  }, []);

  if (!leftValid || !rightValid) {
    const invalidUrl = !leftValid ? left.source.url : right.source.url;
    const isDev = typeof process !== 'undefined' && process.env?.NODE_ENV !== 'production';
    if (isDev) throw new BareBucketUrlError(invalidUrl);
    return <ErrorState scope="region" code="validation_failed" />;
  }

  return (
    <div className="vyra-media-comparison" role="group" aria-label={translate('media.comparisonLabel')}>
      <div className="vyra-media-comparison-side">
        <video
          ref={leftRef} src={left.source.url} poster={left.posterUrl}
          onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)}
          onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
          onLoadedMetadata={(e) => setDuration(e.currentTarget.duration)}
        />
        <p className="vyra-type-body-sm">{left.title}</p>
        <AiDisclosure />
      </div>
      <div className="vyra-media-comparison-side">
        <video ref={rightRef} src={right.source.url} poster={right.posterUrl} />
        <p className="vyra-type-body-sm">{right.title}</p>
        <AiDisclosure />
      </div>
      <div className="vyra-media-controls" data-scrim="media" data-visible="true">
        <button type="button" onClick={togglePlay} aria-label={playing ? translate('media.pause') : translate('media.play')}>
          {playing ? '⏸' : '▶'}
        </button>
        <div
          className="vyra-media-scrubber" role="slider"
          aria-label={translate('media.time', undefined, { elapsed: formatTime(currentTime), total: formatTime(duration) })}
          aria-valuemin={0} aria-valuemax={Math.round(duration)} aria-valuenow={Math.round(currentTime)}
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'ArrowRight') { e.preventDefault(); scrubTo(Math.min(duration, currentTime + 5)); }
            if (e.key === 'ArrowLeft') { e.preventDefault(); scrubTo(Math.max(0, currentTime - 5)); }
          }}
        >
          {annotations.map((mark) => (
            <span key={mark.id} className="vyra-media-annotation-mark" data-at={mark.atSeconds}
              title={translate('media.annotationAt', undefined, { time: formatTime(mark.atSeconds) })} />
          ))}
        </div>
        {onAnnotate && (
          <button type="button" onClick={() => onAnnotate(currentTime, '')} aria-label={translate('media.annotationAdd')}>
            ⚑
          </button>
        )}
      </div>
    </div>
  );
}
