import { rootCertificates } from 'node:tls';

import { sql } from 'kysely';
import { describe, expect, it } from 'vitest';

import {
  createDatabasePool,
  createKyselyOverPool,
  type DatabaseConnectionConfig,
} from '../../src/db/connection';
import { appConfig, migratorConfig, useTestDatabase } from './harness';

/**
 * OB-296: the connection is encrypted, and the encryption is to the right server.
 *
 * The second half is the one that needs a test. A client that encrypts without verifying
 * passes every other assertion in this suite, so each refusal below uses the real server and
 * correct credentials, and changes only what the client was told to trust.
 */
const db = useTestDatabase();

/** Opens one connection and reports the session's cipher, or throws what the driver threw. */
async function connect(config: DatabaseConnectionConfig): Promise<string> {
  const handle = createKyselyOverPool(createDatabasePool({ ...config, connectionLimit: 1 }));
  try {
    const result = await sql<{ Value: string }>`SHOW STATUS LIKE 'Ssl_cipher'`.execute(handle);
    return result.rows[0]?.Value ?? '';
  } finally {
    await handle.destroy();
  }
}

describe('TLS to MySQL', () => {
  // MySQL reports an empty cipher, not an error, for a plaintext session.
  it.each([
    ['openbooks_app', appConfig],
    ['openbooks_migrator', migratorConfig],
  ])('encrypts the connection as %s', async (_user, configFor) => {
    expect(await connect(configFor(db.info))).toMatch(/^(TLS_|ECDHE-)/);
  });

  it('encrypts the pool the rest of the suite uses', async () => {
    const result = await sql<{ Value: string }>`SHOW STATUS LIKE 'Ssl_cipher'`.execute(db.app);
    expect(result.rows[0]?.Value).not.toBe('');
  });

  it('refuses a server whose certificate the configured CA did not sign', async () => {
    const otherCa = rootCertificates[0];
    if (otherCa === undefined) throw new Error('Node ships no root certificates');

    await expect(
      connect({ ...db.appConnectionConfig, ssl: { mode: 'verify-ca', ca: otherCa } }),
    ).rejects.toThrow('self-signed certificate in certificate chain');
  });

  it('refuses the server when no CA is configured, because its own is not a public one', async () => {
    await expect(
      connect({ ...db.appConnectionConfig, ssl: { mode: 'verify-identity' } }),
    ).rejects.toThrow('self-signed certificate in certificate chain');
  });

  // The right CA and the wrong name: what an RDS client sees when it reaches someone else's
  // instance in the same region. MySQL's generated certificate names no host at all.
  it('verify-identity refuses a trusted certificate that does not name the host', async () => {
    const { ssl } = db.appConnectionConfig;
    if (ssl.mode !== 'verify-ca') throw new Error('the harness should connect with verify-ca');

    await expect(
      connect({
        ...db.appConnectionConfig,
        host: 'localhost',
        ssl: { mode: 'verify-identity', ca: ssl.ca },
      }),
    ).rejects.toThrow("does not match certificate's altnames");
  });
});
