import { translate } from '@vyra/ui';
import { ContentRequestForm } from './content-request-form';

/** P15.05 — content request submission. */
export default function NewContentRequestPage() {
  return (
    <main>
      <h2 className="vyra-type-heading-lg">{translate('contentRequest.pageTitle')}</h2>
      <ContentRequestForm />
    </main>
  );
}
