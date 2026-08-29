'use client';

import { useState } from 'react';
import { StatusChip, translate } from '@vyra/ui';
import { DataGrid, type GridColumn } from '@vyra/ui/grid';
import { UserDrawer, type ControlUserRow } from './user-drawer';

/** P23.04 AC-1 — the user grid over `P19.03`, opening a drawer rather than navigating away. */
export function UsersGrid({
  rows, status, actorLabel, actingUserId,
}: {
  rows: readonly ControlUserRow[];
  status: 'ready' | 'empty' | 'error';
  actorLabel: string;
  actingUserId: string;
}) {
  const [openUser, setOpenUser] = useState<ControlUserRow | null>(null);

  const columns: GridColumn<ControlUserRow>[] = [
    { id: 'email', header: translate('controlUsers.userIdLabel'), truncation: 'truncate-end', recover: (r) => r.email, render: (r) => r.email },
    { id: 'role', header: translate('controlUsers.roleColumn'), truncation: 'none', render: (r) => <span data-mono="true">{r.internalRole}</span> },
    { id: 'status', header: translate('controlUsers.statusColumn'), truncation: 'none', render: (r) => <StatusChip vocabulary="internalUser" state={r.status} /> },
    {
      id: 'mfa',
      header: translate('controlUsers.mfaColumn'),
      truncation: 'none',
      render: (r) => (r.mfaEnrolled ? translate('controlUsers.mfaEnrolled') : translate('controlUsers.mfaNotEnrolled')),
    },
  ];

  return (
    <>
      <DataGrid
        caption={translate('controlUsers.gridCaption')}
        columns={columns}
        rows={rows}
        rowKey={(r) => r.id}
        status={status}
        onOpenRow={(row) => setOpenUser(row)}
      />
      {openUser && (
        <UserDrawer
          user={openUser}
          roster={rows}
          actorLabel={actorLabel}
          actingUserId={actingUserId}
          onClose={() => setOpenUser(null)}
        />
      )}
    </>
  );
}
