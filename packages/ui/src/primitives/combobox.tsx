'use client';

import { useId, useMemo, useState, type KeyboardEvent } from 'react';

/**
 * Combobox — §13 (P18.08 AC-1).
 *
 * WAI-ARIA combobox pattern: the input owns `role="combobox"`, the list is
 * `role="listbox"`, and the active option is pointed at by
 * `aria-activedescendant` rather than by moving focus — so the user keeps
 * typing while arrowing through options.
 */
export interface ComboboxProps {
  label: string;
  options: ReadonlyArray<{ value: string; label: string }>;
  value?: string;
  onChange: (value: string) => void;
  hint?: string;
}

export function Combobox({ label, options, value, onChange, hint }: ComboboxProps) {
  const inputId = useId();
  const listId = useId();
  const hintId = useId();
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);

  const filtered = useMemo(
    () => options.filter((o) => o.label.toLowerCase().includes(query.toLowerCase())),
    [options, query],
  );

  const commit = (index: number) => {
    const option = filtered[index];
    if (!option) return;
    onChange(option.value);
    setQuery(option.label);
    setOpen(false);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setOpen(true);
      setActive((a) => Math.min(filtered.length - 1, a + 1));
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActive((a) => Math.max(0, a - 1));
    }
    if (event.key === 'Enter' && open) {
      event.preventDefault();
      commit(active);
    }
    if (event.key === 'Escape') {
      event.preventDefault();
      setOpen(false);
    }
  };

  return (
    <div className="vyra-combobox">
      <label htmlFor={inputId} className="vyra-type-label-md">{label}</label>
      <input
        id={inputId}
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={open && filtered[active] ? `${listId}-${active}` : undefined}
        aria-describedby={hint ? hintId : undefined}
        value={query}
        className="vyra-input"
        style={{ height: 'var(--vyra-control-h)' }}
        onChange={(event) => { setQuery(event.target.value); setOpen(true); setActive(0); }}
        onKeyDown={onKeyDown}
      />
      {hint !== undefined && <p id={hintId} className="vyra-type-body-sm">{hint}</p>}
      <ul id={listId} role="listbox" aria-label={label} hidden={!open} className="vyra-listbox">
        {filtered.map((option, index) => (
          <li
            key={option.value}
            id={`${listId}-${index}`}
            role="option"
            aria-selected={option.value === value}
            data-active={index === active || undefined}
            className="vyra-option"
            onMouseDown={(event) => { event.preventDefault(); commit(index); }}
          >
            {option.label}
          </li>
        ))}
      </ul>
    </div>
  );
}
