import { redirect } from 'next/navigation';

/** `/studio` itself is not a screen — the first Operations item is (P15.02/§2.3). */
export default function StudioIndex() {
  redirect('/studio/overview');
}
