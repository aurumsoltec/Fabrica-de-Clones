import {
  createContext, useCallback, useContext, useEffect, useRef, useState,
  type ReactNode,
} from 'react';
import { DURATION_TOKENS } from '../tokens/scales';
import { prefersReducedMotion } from '../motion/motion';

/**
 * Overlay primitives — §16 (P18.11).
 *
 * The hard rules here are focus and stacking. Both are the difference between
 * an overlay that a keyboard or screen-reader user can leave and one that traps
 * them.
 */

/** §16.1 — the sanctioned widths. No other width is expressible. */
export const DIALOG_WIDTHS = { sm: 440, md: 560, lg: 720 } as const;
export const DRAWER_WIDTHS = { sm: 480, md: 640, lg: 840 } as const;
export const BOTTOM_SHEET_MAX_VH = 92;
export const POPOVER_MAX_WIDTH = 360;

/** §16.7 — the scrim. */
export const SCRIM_COLOUR = 'rgba(4,5,6,.72)';
export const SCRIM_BLUR_PX = 8;

export type OverlayKind = 'dialog' | 'drawer' | 'bottom-sheet' | 'popover' | 'tooltip';

/** Only these are modal: they trap focus and take a scrim. */
const MODAL_KINDS: readonly OverlayKind[] = ['dialog', 'drawer', 'bottom-sheet'];

interface OverlayStackEntry {
  id: string;
  kind: OverlayKind;
  restore: () => void;
}

interface OverlayManager {
  /** §16.2 — one dialog or one drawer at a time. */
  open: (entry: OverlayStackEntry) => OverlayStackEntry | null;
  close: (id: string) => void;
  current: OverlayStackEntry | null;
}

const OverlayContext = createContext<OverlayManager | null>(null);

/**
 * §16.2 — no stacking.
 *
 * A dialog opened from a drawer **replaces** it and restores it on close.
 * Stacked modals are how a user ends up unable to tell what Escape will close.
 */
export function OverlayProvider({ children }: { children?: ReactNode }) {
  const [current, setCurrent] = useState<OverlayStackEntry | null>(null);
  const suspended = useRef<OverlayStackEntry | null>(null);

  const open = useCallback((entry: OverlayStackEntry) => {
    let replaced: OverlayStackEntry | null = null;
    setCurrent((existing) => {
      if (existing && MODAL_KINDS.includes(existing.kind)) {
        suspended.current = existing;
        replaced = existing;
      }
      return entry;
    });
    return replaced;
  }, []);

  const close = useCallback((id: string) => {
    setCurrent((existing) => {
      if (existing?.id !== id) return existing;
      const restored = suspended.current;
      suspended.current = null;
      if (restored) restored.restore();
      return restored;
    });
  }, []);

  return (
    <OverlayContext.Provider value={{ open, close, current }}>{children}</OverlayContext.Provider>
  );
}

export const useOverlayManager = () => useContext(OverlayContext);

/** Focusable descendants, in tab order. */
function focusable(root: HTMLElement): HTMLElement[] {
  return Array.from(
    root.querySelectorAll<HTMLElement>(
      'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])',
    ),
  );
}

export interface OverlayProps {
  kind: OverlayKind;
  open: boolean;
  onClose: () => void;
  title: string;
  children?: ReactNode;
  footer?: ReactNode;
  size?: 'sm' | 'md' | 'lg';
  /**
   * §16.3 — focus goes to the heading, not the first field, unless the
   * container is a single-field form. Landing on a field means a screen-reader
   * user never hears the title that explains why the field is there.
   */
  singleFieldForm?: boolean;
  /** §16.4 — a dirty form prompts instead of discarding on Escape. */
  isDirty?: boolean;
  onRequestDiscard?: () => void;
  /** §16.6 — destructive dialogs use e5 and never autofocus the destructive control. */
  destructive?: boolean;
  /** §16.5 — a drawer representing an object carries its own URL parameter. */
  urlParam?: string;
}

export function Overlay({
  kind, open, onClose, title, children, footer, size = 'md',
  singleFieldForm = false, isDirty = false, onRequestDiscard,
  destructive = false, urlParam,
}: OverlayProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const invokerRef = useRef<Element | null>(null);
  const manager = useOverlayManager();
  const modal = MODAL_KINDS.includes(kind);

  // Remember who opened us, so focus can return there (§16.3).
  useEffect(() => {
    if (open) invokerRef.current = document.activeElement;
  }, [open]);

  // Move focus in on open.
  useEffect(() => {
    if (!open) return;
    const container = containerRef.current;
    if (!container) return;
    if (singleFieldForm) {
      focusable(container)[0]?.focus();
    } else {
      headingRef.current?.focus();
    }
  }, [open, singleFieldForm]);

  // Return focus on close.
  useEffect(() => {
    if (open) return;
    const invoker = invokerRef.current;
    if (invoker instanceof HTMLElement) invoker.focus();
  }, [open]);

  const requestClose = useCallback(() => {
    if (isDirty && onRequestDiscard) {
      onRequestDiscard();
      return;
    }
    onClose();
  }, [isDirty, onRequestDiscard, onClose]);

  // Escape + focus trap.
  useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        requestClose();
        return;
      }
      if (event.key !== 'Tab' || !modal) return;
      const container = containerRef.current;
      if (!container) return;
      const items = focusable(container);
      if (items.length === 0) return;
      const first = items[0]!;
      const last = items[items.length - 1]!;
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [open, modal, requestClose]);

  if (!open) return null;

  const width =
    kind === 'dialog' ? DIALOG_WIDTHS[size]
    : kind === 'drawer' ? DRAWER_WIDTHS[size]
    : kind === 'popover' ? POPOVER_MAX_WIDTH
    : undefined;

  const reduced = prefersReducedMotion();

  return (
    <>
      {modal && (
        <div
          className="vyra-scrim"
          data-scrim="true"
          data-blur={SCRIM_BLUR_PX}
          data-duration={reduced ? 1 : DURATION_TOKENS['dur-base']}
          style={{ background: SCRIM_COLOUR }}
          onClick={requestClose}
        />
      )}
      <div
        ref={containerRef}
        className={`vyra-overlay vyra-overlay-${kind}`}
        role={modal ? 'dialog' : kind === 'tooltip' ? 'tooltip' : 'group'}
        aria-modal={modal || undefined}
        aria-label={title}
        data-kind={kind}
        data-width={width}
        data-elevation={destructive ? 'e5' : modal ? 'e4' : 'e3'}
        data-url-param={urlParam}
        data-max-vh={kind === 'bottom-sheet' ? BOTTOM_SHEET_MAX_VH : undefined}
      >
        {/* §16.4 — header and footer are sticky; only the body scrolls. */}
        <header className="vyra-overlay-header" data-sticky="true">
          <h2 ref={headingRef} tabIndex={-1} className="vyra-type-heading-md">
            {title}
          </h2>
        </header>
        <div className="vyra-overlay-body" data-scroll="y">
          {children}
        </div>
        {footer !== undefined && (
          <footer className="vyra-overlay-footer" data-sticky="true">
            {footer}
          </footer>
        )}
      </div>
    </>
  );
}
