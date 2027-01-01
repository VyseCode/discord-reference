import { notFound } from 'next/navigation';
import { parseNavigation } from '../../lib/navigation';

// The persistent workspace in the root layout resolves valid routes.
// Reject malformed paths at the server boundary as well.
export default async function WorkspaceRoute({ params }: {
  params: Promise<{ path: string[] }>;
}) {
  const { path } = await params;
  const pathname = '/' + path.join('/');
  if (parseNavigation(pathname).kind === 'unknown') notFound();
  return null;
}
