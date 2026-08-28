import { redirect } from 'next/navigation';

/** `/portal` itself is not a screen — the first Overview item is (P15.02/§2.2). */
export default function PortalIndex() {
  redirect('/portal/dashboard');
}
