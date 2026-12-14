import test from 'node:test';
import assert from 'node:assert/strict';
import { startLocalTrainingGameActivitySession } from '../services/playTrainingService.js';

test('local-game session liveness registers onDisconnect before each claim and sends no heartbeat', async () => {
  const order = [];
  let connectionListener;
  const api = {
    db: {},
    ref(_db, path) { return { path }; },
    onDisconnect(markerRef) {
      return { async remove() { order.push(`disconnect:${markerRef.path}`); } };
    },
    onValue(connectionRef, callback) {
      assert.equal(connectionRef.path, '.info/connected');
      connectionListener = callback;
      return () => order.push('unsubscribe');
    },
  };
  const calls = [];
  const deps = {
    rtdb: api,
    async callable(name, data) {
      calls.push({ name, data });
      order.push(`call:${name}`);
      return { record: { meta: { status: 'active' } } };
    },
  };

  const starting = startLocalTrainingGameActivitySession({ uid: 'student_1', gameId: 'game_1',
    gameSessionId: 'game_session_1', trainingSessionId: 'training_session_1' }, deps);
  connectionListener({ val: () => true });
  const session = await starting;
  assert.equal(session.ok, true);
  assert.deepEqual(order.slice(0, 2), [
    'disconnect:users/student_1/playTraining/localGames/game_1/activeSessions/game_session_1',
    'call:claimLocalGameSessionCallable',
  ]);

  await new Promise((resolve) => setImmediate(resolve));
  connectionListener({ val: () => true });
  await new Promise((resolve) => setImmediate(resolve));
  const claims = calls.filter((call) => call.name === 'claimLocalGameSessionCallable');
  assert.equal(claims.length, 2, 'reconnection restores the server marker after registering disconnect cleanup');
  assert.equal(calls.some((call) => call.name === 'heartbeatLocalGameSessionCallable'), false);
  await session.stop();
  assert.equal(calls.at(-1).name, 'endLocalGameSessionCallable');
});
