import { Icon } from '../icons/icon';
import { NAV_ICONS } from '../icons/nav-glyphs';
import { translate } from '../i18n/strings';
import { manifestDepth, type RouteManifestEntry } from './route-manifest';

/**
 * The navigation rail — §3.1, §3.2 (P20.02).
 *
 * AC-1's "source assertion": this component reads `manifest` and nothing
 * else. It imports no IA declaration, no hand-maintained item list and no
 * fallback — remove every entry from `manifest` and the rail renders empty,
 * which is exactly the property that makes a hidden item and a denied route
 * unable to disagree.
 */

export interface NavRailProps {
  /** Already resolved to what this session may enter — the rail adds nothing. */
  manifest: readonly RouteManifestEntry[];
  currentPath: string;
  collapsed: boolean;
  onNavigate?: (entry: RouteManifestEntry) => void;
  /**
   * P22.01 AC-2 — a caller-supplied override for the link target, e.g. to
   * fold a persistent client scope into the href of a scoped entry so the
   * scope survives navigation through the rail. Defaults to `entry.path`.
   */
  entryHref?: (entry: RouteManifestEntry) => string;
  /**
   * P22.01 AC-3 — an entry with a reason here renders **disabled, not
   * hidden**: focusable, `aria-disabled`, the reason discoverable (§23.3,
   * the same soft-disable pattern `Button`'s own `disabledReason` uses) —
   * an operator must be able to see the capability exists and what it needs,
   * never guess why a rail item quietly vanished.
   */
  disabledReasonFor?: (entry: RouteManifestEntry) => string | undefined;
}

interface NavGroup {
  l1: string;
  singleItem?: RouteManifestEntry;
  items: RouteManifestEntry[];
}

function groupByL1(manifest: readonly RouteManifestEntry[]): NavGroup[] {
  const order: string[] = [];
  const byL1 = new Map<string, RouteManifestEntry[]>();
  for (const entry of manifest) {
    if (!byL1.has(entry.l1)) { byL1.set(entry.l1, []); order.push(entry.l1); }
    byL1.get(entry.l1)!.push(entry);
  }
  return order.map((l1) => {
    const items = byL1.get(l1)!;
    // §3.2 rule 1 — an L1 with a single, L2-less entry is itself the link.
    return items.length === 1 && manifestDepth(items[0]!) === 1
      ? { l1, singleItem: items[0], items: [] }
      : { l1, items };
  });
}

export function NavRail({ manifest, currentPath, collapsed, onNavigate, entryHref, disabledReasonFor }: NavRailProps) {
  const groups = groupByL1(manifest);

  return (
    <div className="vyra-nav-rail" data-collapsed={collapsed} data-item-count={manifest.length}>
      <ul className="vyra-nav-rail-list">
        {groups.map((group) => (
          <li key={group.l1} className="vyra-nav-rail-group">
            {group.singleItem ? (
              <RailLink
                entry={group.singleItem}
                active={group.singleItem.path === currentPath}
                collapsed={collapsed}
                onNavigate={onNavigate}
                href={entryHref?.(group.singleItem)}
                disabledReason={disabledReasonFor?.(group.singleItem)}
              />
            ) : (
              <>
                {!collapsed && <p className="vyra-type-label-sm vyra-nav-rail-section">{group.l1}</p>}
                <ul>
                  {group.items.map((entry) => (
                    <li key={entry.id}>
                      <RailLink
                        entry={entry}
                        active={entry.path === currentPath}
                        collapsed={collapsed}
                        onNavigate={onNavigate}
                        href={entryHref?.(entry)}
                        disabledReason={disabledReasonFor?.(entry)}
                      />
                    </li>
                  ))}
                </ul>
              </>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

function RailLink({
  entry, active, collapsed, onNavigate, href, disabledReason,
}: {
  entry: RouteManifestEntry;
  active: boolean;
  collapsed: boolean;
  onNavigate?: (entry: RouteManifestEntry) => void;
  href?: string;
  disabledReason?: string;
}) {
  const reasonId = `${entry.id}-disabled-reason`;
  // P24 real-browser finding — `entry.icon` is never populated on the real,
  // server-constructed manifests (a live component reference cannot cross
  // the RSC server→client props boundary; see `route-manifest.ts`'s doc
  // comment on the field), so the rail resolves the glyph itself, by id,
  // from the client-bundled `NAV_ICONS` table. `entry.icon` stays available
  // as an explicit override for callers that build a manifest client-side.
  const glyph = entry.icon ?? NAV_ICONS[entry.id];

  // §23.3 — soft-disable: still focusable, still announced, the reason
  // discoverable rather than the item just quietly not navigating.
  if (disabledReason) {
    return (
      <span
        className="vyra-nav-rail-item"
        data-disabled="true"
        tabIndex={0}
        role="link"
        aria-disabled="true"
        aria-describedby={reasonId}
        aria-label={collapsed && !glyph ? entry.label : undefined}
      >
        {glyph && <Icon glyph={glyph} size={20} label={collapsed ? entry.label : undefined} />}
        {!collapsed && <span className="vyra-type-label-md">{entry.label}</span>}
        <span id={reasonId} className="vyra-type-body-sm vyra-nav-rail-disabled-reason">{disabledReason}</span>
      </span>
    );
  }

  return (
    <a
      href={href ?? entry.path}
      className="vyra-nav-rail-item"
      data-active={active || undefined}
      aria-current={active ? 'page' : undefined}
      // Collapsed rail: the link's accessible name has to come from
      // somewhere even when no icon resolves (the icon, when present,
      // carries its own label instead, so only one name source applies at a
      // time).
      aria-label={collapsed && !glyph ? entry.label : undefined}
      onClick={onNavigate ? (event) => { event.preventDefault(); onNavigate(entry); } : undefined}
    >
      {glyph && <Icon glyph={glyph} size={20} label={collapsed ? entry.label : undefined} />}
      {!collapsed && <span className="vyra-type-label-md">{entry.label}</span>}
    </a>
  );
}

// ── §3.2 rule 3 — tabs are only for views of one object ─────────────────────

export interface ObjectTab {
  readonly id: string;
  readonly label: string;
  /** Must equal the parent `ObjectTabs.objectId` — see AC-6. */
  readonly objectId: string;
}

export interface ObjectTabsProps {
  /** The one object every tab is a view of. */
  objectId: string;
  tabs: readonly ObjectTab[];
  activeTabId: string;
  onChange: (tabId: string) => void;
}

export class HeterogeneousTabTargetError extends Error {
  constructor(objectId: string, offendingTabId: string) {
    super(
      `§3.2 rule 3: tabs are only for views of one object. Tab "${offendingTabId}" targets a ` +
        `different object than "${objectId}" — sibling objects belong in separate rows or a rail item, not tabs.`,
    );
    this.name = 'HeterogeneousTabTargetError';
  }
}

/** AC-6 — rejects heterogeneous object targets, at the component API rather than by review. */
export function ObjectTabs({ objectId, tabs, activeTabId, onChange }: ObjectTabsProps) {
  const offender = tabs.find((tab) => tab.objectId !== objectId);
  if (offender) throw new HeterogeneousTabTargetError(objectId, offender.id);

  return (
    <div role="tablist" aria-label={objectId} className="vyra-object-tabs">
      {tabs.map((tab) => (
        <button
          key={tab.id} type="button" role="tab"
          aria-selected={tab.id === activeTabId}
          tabIndex={tab.id === activeTabId ? 0 : -1}
          onClick={() => onChange(tab.id)}
        >
          {tab.label}
        </button>
      ))}
    </div>
  );
}

// ── §3.2 rule 4 — breadcrumbs only on object detail, always starting at the collection ──

export interface BreadcrumbSegment {
  readonly label: string;
  readonly href?: string;
}

export interface BreadcrumbsProps {
  /** Mandatory: AC-6's "requires a collection root" is the type, not a runtime check. */
  collectionRoot: BreadcrumbSegment;
  objectLabel: string;
}

export function Breadcrumbs({ collectionRoot, objectLabel }: BreadcrumbsProps) {
  return (
    <nav aria-label="breadcrumb" className="vyra-breadcrumbs">
      <ol>
        <li>
          {collectionRoot.href ? <a href={collectionRoot.href}>{collectionRoot.label}</a> : collectionRoot.label}
        </li>
        <li aria-current="page">{objectLabel}</li>
      </ol>
    </nav>
  );
}

export interface RailCollapseToggleProps {
  collapsed: boolean;
  onToggle: () => void;
}

export function RailCollapseToggle({ collapsed, onToggle }: RailCollapseToggleProps) {
  return (
    <button
      type="button"
      className="vyra-rail-collapse-toggle"
      onClick={onToggle}
      aria-label={collapsed ? translate('shell.expandRail') : translate('shell.collapseRail')}
      aria-pressed={collapsed}
    >
      {collapsed ? '»' : '«'}
    </button>
  );
}
