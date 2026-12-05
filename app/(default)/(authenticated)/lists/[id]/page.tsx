import { H2 } from 'components/layout';
import { deleteLists } from 'lib/serverActions/list';
import { getListCached } from './getListCached';

export default async function ListPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const { data: lists } = await getListCached(id);
  const list = lists?.[0];

  const deleteListWithId = deleteLists.bind(null, [list?.id]);

  return (
    <>
      <H2>List {id}</H2>

      <form key={list?.id} action={deleteListWithId}>
        <button name={list?.id}>Delete list</button>
      </form>
    </>
  );
}
