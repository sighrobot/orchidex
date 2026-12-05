import { notFound } from 'next/navigation';
import { getListCached } from './getListCached';

export default async function ListLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const { data: lists } = await getListCached(id);

  const list = lists?.[0];

  if (!list) {
    notFound();
  }

  return <>{children}</>;
}
