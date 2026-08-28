/** ADR-0016 — `packages/providers`' `StorageProvider`, scoped to this module (mirrors `workflow`'s own `STORAGE_PROVIDER` token; not shared, per `src/modules/README.md`'s "registered in one module" rule). */
export const STORAGE_PROVIDER = Symbol('KNOWLEDGE_STORAGE_PROVIDER');
