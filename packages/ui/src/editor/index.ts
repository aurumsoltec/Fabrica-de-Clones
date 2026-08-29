/**
 * ADR-0035 heavy family: Tiptap, rich script editing.
 *
 * A separate entry point (`@vyra/ui/editor`) from the main `@vyra/ui`
 * barrel — Portal is read-only over scripts and must never bundle Tiptap.
 */
export * from './schema';
export * from './script-editor';
