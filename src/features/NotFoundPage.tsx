import { ButtonLink } from '../components/ui/Button';
import { EmptyState, PageHeader } from '../components/ui/Primitives';

export function NotFoundPage() {
  return (
    <>
      <PageHeader title="Page not found" />
      <EmptyState title="There’s nothing at this address" actions={<ButtonLink to="/" variant="primary">Go to Home</ButtonLink>}>
        The link may be out of date. Everything in ClearSpend is reachable from the navigation.
      </EmptyState>
    </>
  );
}
