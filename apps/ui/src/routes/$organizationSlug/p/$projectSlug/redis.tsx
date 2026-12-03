import { createFileRoute, redirect } from '@tanstack/react-router';

export const Route = createFileRoute('/$organizationSlug/p/$projectSlug/redis')({
  beforeLoad: ({ params }) => {
    throw redirect({ to: '/$organizationSlug/p/$projectSlug/queues', params, replace: true });
  },
});
