import { redirect } from 'next/navigation';

export default async function VizGenus({
  params,
}: {
  params: Promise<{ genus: string }>;
}) {
  const { genus } = await params;
  redirect(`/learn/parentage/${genus.toLowerCase()}`);
}
