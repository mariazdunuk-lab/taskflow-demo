import assert from 'node:assert/strict';

export async function checkBoardStatus(check, tokenA, tokenB, projectId) {
  const data = { title: 'Версія статусу', status: 'todo', projectId };
  const { data: card } = await check('K01', 'POST', '/tasks', 201, { token: tokenA, data });
  assert.equal(card.status_version, 0);
  const path = `/tasks/${card.id}`;
  const patch = (id, status, version, code, token = tokenA) => check(
    id, 'PATCH', `${path}/status`, code, { token, data: { status, version } },
  );
  const state = (status, version) => ({ data }) => {
    assert.equal(data.status, status);
    assert.equal(data.status_version, version);
  };
  const get = (id, status, version) => check(id, 'GET', path, 200, {
    token: tokenA, verify: state(status, version),
  });

  await patch('K02', 'in_progress', 0, 200);
  await get('K03', 'in_progress', 1);
  await patch('K04', 'in_progress', 0, 200);
  await get('K05', 'in_progress', 1);
  await patch('K06', 'done', 0, 409);
  await get('K07', 'in_progress', 1);
  await patch('K08', 'done', 1, 404, tokenB);
  await patch('K09', 'done', 1, 401, null);
  await patch('K10', 'done', -1, 400);
  await patch('K11', 'unknown', 1, 400);
  await check('K12', 'POST', `${path}/status`, 405, { token: tokenA, data: { status: 'done', version: 1 } });
  await check('K13', 'PUT', path, 200, {
    token: tokenA, data: { ...data, status: 'in_progress', description: 'Новий опис' },
    verify: state('in_progress', 1),
  });
  await check('K14', 'PUT', path, 200, {
    token: tokenA, data: { ...data, status: 'done' }, verify: state('done', 2),
  });
  await get('K15', 'done', 2);
  await check('K16', 'DELETE', path, 200, { token: tokenA });
  await patch('K17', 'todo', 2, 404);
}
