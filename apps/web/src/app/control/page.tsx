import { redirect } from 'next/navigation';

/** `/control` itself is not a screen — the first Status item is (P15.02/§2.4). */
export default function ControlIndex() {
  redirect('/control/status');
}
