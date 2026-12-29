import { localDatabasePool } from './register-server/store.mjs';
import { parseStrictJson, startDecisionRegisterHttp } from './register-server/http.mjs';

const pool = localDatabasePool(process.env.DECISION_REGISTER_DATABASE_URL);
try {
  const actors = parseStrictJson(process.env.DECISION_REGISTER_ACTORS ?? '[]');
  const port = Number(process.env.DECISION_REGISTER_PORT ?? 8798);
  const server = await startDecisionRegisterHttp({ pool, actors, port });
  console.log('Local fictional Decision Register: ' + server.origin + '/decision-register/');
  async function stop() {
    await server.close();
    await pool.end();
  }
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
} catch {
  await pool.end();
  console.error(
    'Decision Register could not start. Verify local migration, database and actor configuration.',
  );
  process.exitCode = 1;
}
