'use client';

import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { EditorContent, useEditor, type Editor } from '@tiptap/react';
import { translate, type Locale, type StringKey, DEFAULT_LOCALE } from '../i18n/strings';
import { formatAbsolute, formatRelative, isRelative } from '../status/time';
import { SCRIPT_SCHEMA_EXTENSIONS, SCRIPT_NODE_NAMES, type SectionAttributes } from './schema';

/**
 * The script editor primitive — §25.1-§25.5 (P19.07).
 *
 * Tiptap lives entirely inside this file: nothing here exposes a Tiptap or
 * ProseMirror type. A caller sees a JSON document, a save callback and a
 * handful of VYRA-shaped props.
 */

export const AUTOSAVE_IDLE_MS = 2000;

const INSERTABLE_NODES = ['section', 'direction', 'broll', 'cta'] as const;
type InsertableNode = (typeof INSERTABLE_NODES)[number];

const NODE_LABEL_KEY: Record<string, StringKey> = {
  hook: 'editor.hookLabel',
  section: 'editor.sectionLabel',
  direction: 'editor.directionLabel',
  broll: 'editor.brollLabel',
  cta: 'editor.ctaLabel',
  paragraph: 'editor.paragraphLabel',
};

export interface ScriptEditorProps {
  /** The VYRA document, as JSON — never a Tiptap/ProseMirror type. */
  initialDocument: unknown;
  onSave: (document: unknown) => Promise<void>;
  /** §25.1 — Portal renders the same document with no editing affordance. */
  readOnly?: boolean;
  autosaveIdleMs?: number;
  now?: () => Date;
  locale?: Locale;
}

function announceNodeType(editor: Editor): string {
  const name = editor.state.selection.$from.parent.type.name;
  const key = NODE_LABEL_KEY[name];
  return key ? translate(key) : name;
}

export function ScriptEditor({
  initialDocument, onSave, readOnly = false, autosaveIdleMs = AUTOSAVE_IDLE_MS,
  now = () => new Date(), locale = DEFAULT_LOCALE,
}: ScriptEditorProps) {
  const [savedAt, setSavedAt] = useState<Date | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState(false);
  const [announcement, setAnnouncement] = useState('');
  const [slashMenuOpen, setSlashMenuOpen] = useState(false);
  const toolbarRef = useRef<HTMLDivElement>(null);
  const firstMenuItemRef = useRef<HTMLButtonElement>(null);
  const idleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // P24.02 AC-3/AC-1 real-composed-screen finding — the menu rendered in DOM
  // order *before* the canvas (so it can sit visually near the toolbar), but
  // nothing ever moved focus into it: a keyboard user who typed "/" while
  // focused in the canvas had no forward-Tab path to it at all (Tab moves
  // past it, having already passed it in DOM order) and no arrow-key path
  // either. Moving focus to the first item the moment the menu opens is the
  // same pattern `toolbarRef.current?.focus()` already uses for Escape.
  useEffect(() => {
    if (slashMenuOpen) firstMenuItemRef.current?.focus();
  }, [slashMenuOpen]);

  const editor = useEditor({
    extensions: SCRIPT_SCHEMA_EXTENSIONS,
    editable: !readOnly,
    content: initialDocument as never,
    onSelectionUpdate: ({ editor: ed }) => setAnnouncement(announceNodeType(ed)),
    editorProps: {
      attributes: { role: 'textbox', 'aria-label': translate('editor.canvasLabel', locale), 'aria-multiline': 'true' },
    },
  });

  const doSave = useCallback(async () => {
    if (!editor) return;
    setSaving(true);
    try {
      await onSave(editor.getJSON());
      setSavedAt(now());
      setSaveError(false);
    } catch {
      // AC-5 — the local buffer is never discarded on a save failure; the
      // editor's own state is untouched, only the save-status UI changes.
      setSaveError(true);
    } finally {
      setSaving(false);
    }
  }, [editor, onSave, now]);

  // AC-5 — autosave on 2s idle.
  useEffect(() => {
    if (!editor || readOnly) return undefined;
    const handler = () => {
      if (idleTimer.current) clearTimeout(idleTimer.current);
      idleTimer.current = setTimeout(() => { void doSave(); }, autosaveIdleMs);
    };
    editor.on('update', handler);
    return () => {
      editor.off('update', handler);
      if (idleTimer.current) clearTimeout(idleTimer.current);
    };
  }, [editor, readOnly, autosaveIdleMs, doSave]);

  // AC-5 — autosave on blur too.
  useEffect(() => {
    if (!editor || readOnly) return undefined;
    const handler = () => { void doSave(); };
    editor.on('blur', handler);
    return () => { editor.off('blur', handler); };
  }, [editor, readOnly, doSave]);

  const insertNode = useCallback((node: InsertableNode) => {
    if (!editor) return;
    const attrs = node === 'section' ? ({ title: '' } satisfies SectionAttributes) : undefined;
    const content = node === 'section' ? [{ type: 'paragraph', content: [] }] : [];
    editor.chain().focus().insertContent({ type: node, attrs, content }).run();
    setSlashMenuOpen(false);
  }, [editor]);

  // §25.5 — Escape always exits the canvas to the toolbar.
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      setSlashMenuOpen(false);
      toolbarRef.current?.focus();
      return;
    }
    // AC-7 — a keyboard-reachable slash menu. Detected on the character just
    // typed rather than a modifier chord, per §25.5 "no modifier-only path".
    if (event.key === '/' && !slashMenuOpen) {
      setSlashMenuOpen(true);
    }
  };

  if (!editor) return null;

  const relative = savedAt
    ? (isRelative(savedAt.toISOString(), now()) ? formatRelative(savedAt.toISOString(), locale, now()) : formatAbsolute(savedAt.toISOString(), locale))
    : null;

  return (
    <div className="vyra-script-editor" data-read-only={readOnly}>
      <div ref={toolbarRef} className="vyra-script-editor-toolbar" tabIndex={-1} role="toolbar" aria-label={translate('editor.slashMenu')}>
        {readOnly && <span className="vyra-type-label-sm">{translate('editor.readOnly')}</span>}
        {!readOnly && (
          <p className="vyra-type-mono-sm" data-save-state={saving ? 'saving' : saveError ? 'error' : 'saved'}>
            {saving ? translate('editor.saving')
              : saveError ? translate('editor.saveFailed')
                : relative ? translate('editor.savedPrefix', locale, { relative }) : ''}
            {saveError && (
              <button type="button" onClick={() => void doSave()}>{translate('editor.retry')}</button>
            )}
          </p>
        )}
      </div>

      {!readOnly && slashMenuOpen && (
        <ul className="vyra-script-editor-slash-menu" role="menu" aria-label={translate('editor.slashMenu')}>
          {INSERTABLE_NODES.map((node, index) => (
            <li key={node} role="menuitem">
              <button
                type="button"
                ref={index === 0 ? firstMenuItemRef : undefined}
                onClick={() => insertNode(node)}
              >
                {translate('editor.insertNode', locale, { node: translate(NODE_LABEL_KEY[node]!) })}
              </button>
            </li>
          ))}
        </ul>
      )}

      <EditorContent
        editor={editor}
        className="vyra-script-editor-canvas"
        onKeyDown={onKeyDown}
      />

      <div aria-live="polite" className="vyra-script-editor-live-region" data-visually-hidden="true">
        {announcement}
      </div>
    </div>
  );
}

export const SCRIPT_EDITOR_NODE_NAMES = SCRIPT_NODE_NAMES;
