/**
 * ADR-0035/P24.06 heavy family: the media player primitives.
 *
 * A separate entry point (`@vyra/ui/player`) from the main `@vyra/ui`
 * barrel — `MediaPlayer`/`WaveformPlayer` are large (video/waveform
 * rendering) even though neither pulls in one of ADR-0035's five named
 * libraries; a screen that never plays media must never bundle them.
 * `SignedMediaSource`/`isSignedMediaUrl` (`media/signed-url.ts`) and
 * `UploadPrimitive` (`media/upload.tsx`) stay in the main barrel — both are
 * small, dependency-free, and `SignedMediaSource` is consumed by server
 * actions that render no UI at all.
 */
export * from './media-player';
export * from './waveform-player';
