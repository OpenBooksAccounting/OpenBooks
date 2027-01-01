/**
 * TLS to MySQL (OB-296): which certificate authority is trusted, and how much of the
 * server's certificate is checked against it.
 *
 * There are two verifying modes and deliberately no third one that encrypts without
 * verifying. Encryption to an unverified peer hides the traffic from everyone except
 * whoever is impersonating the database, which is the case TLS is here for, and it is
 * the setting that gets switched on "for now" when a certificate does not validate.
 *
 *  - `verify-identity` — the certificate chains to a trusted CA *and* names the host
 *    being connected to. The only safe choice when the CA signs for more than one
 *    server: the RDS CA signs every database in its region, including other accounts'.
 *  - `verify-ca` — the certificate chains to the given CA, and the name is not checked.
 *    For a MySQL server using the certificates it generates for itself, which is Compose,
 *    testcontainers and e2e. That CA is created with the server and signs for it alone,
 *    so chaining to it already identifies the server, and the generated certificate
 *    (`MySQL_Server_8.4.x_Auto_Generated_Server_Certificate`) has no name to check.
 *
 * `disabled` is plaintext, for a server reached without a network in between. It does not
 * work with the two OpenBooks users as provisioned: mysql2 refuses a cold
 * `caching_sha2_password` login without TLS, and accepts it while the server still has the
 * password cached from an earlier TLS login (both measured, mysql2 3.27 on MySQL 8.4). So it
 * can look fine and then fail after the next MySQL restart.
 *
 * The names are MySQL's own (`--ssl-mode=VERIFY_CA`, `VERIFY_IDENTITY`).
 */
import { X509Certificate } from 'node:crypto';
import { isIP } from 'node:net';
import type { Env } from './env';
import type { ConfigIssue } from './errors';

export type DatabaseSslConfig =
  | { readonly mode: 'disabled' }
  | { readonly mode: 'verify-ca'; readonly ca: string }
  /** Without `ca`, Node's bundled public roots are trusted. */
  | { readonly mode: 'verify-identity'; readonly ca?: string };

/** Injected so config resolution stays testable without a file on disk. */
export type ReadTextFile = (path: string) => string;

export type DatabaseSslResolution =
  | { readonly ssl: DatabaseSslConfig; readonly issues?: never }
  | { readonly issues: readonly ConfigIssue[]; readonly ssl?: never };

const PEM_CERTIFICATE = /-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/g;

function invalid(variable: keyof Env, message: string): DatabaseSslResolution {
  return { issues: [{ variable, message }] };
}

/**
 * Why `pem` cannot be used as a CA, or undefined when it can.
 *
 * Node accepts a `ca` with no certificate in it and then trusts nothing, so a wrong file
 * would surface as "self-signed certificate in certificate chain" on the first query —
 * a message that blames the server for a mistake in this process's configuration.
 */
function caProblem(pem: string): string | undefined {
  const certificates = pem.match(PEM_CERTIFICATE);
  if (certificates === null) return 'must hold at least one PEM certificate';
  for (const certificate of certificates) {
    try {
      new X509Certificate(certificate);
    } catch {
      return 'holds a PEM block that is not a valid certificate';
    }
  }
  return undefined;
}

export function resolveDatabaseSsl(env: Env, readFile: ReadTextFile): DatabaseSslResolution {
  const mode = env.DATABASE_SSL_MODE;
  const inline = env.DATABASE_SSL_CA;
  const path = env.DATABASE_SSL_CA_PATH;

  if (inline !== undefined && path !== undefined) {
    return invalid('DATABASE_SSL_CA', 'must not be set together with DATABASE_SSL_CA_PATH');
  }
  const variable = inline === undefined ? 'DATABASE_SSL_CA_PATH' : 'DATABASE_SSL_CA';

  if (mode === 'disabled') {
    // A CA nobody consults reads as verification that is not happening.
    return inline === undefined && path === undefined
      ? { ssl: { mode } }
      : invalid(variable, 'must not be set when DATABASE_SSL_MODE=disabled');
  }

  let ca = inline;
  if (path !== undefined) {
    try {
      ca = readFile(path);
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      return invalid(variable, `cannot be read: ${reason}`);
    }
  }
  const problem = ca === undefined ? undefined : caProblem(ca);
  if (problem !== undefined) return invalid(variable, problem);

  if (mode === 'verify-ca') {
    // Falling back to the public roots here would accept any certificate any public CA
    // ever issued to anyone, because this mode does not look at the name.
    return ca === undefined
      ? invalid(
          variable,
          'must be set (or DATABASE_SSL_CA) — required by DATABASE_SSL_MODE=verify-ca',
        )
      : { ssl: { mode, ca } };
  }

  // mysql2 sends no server name for an IP address, and Node then checks the certificate
  // against the literal 'localhost' (measured against mysql2 3.27): a certificate for the
  // wrong name would pass. Refused rather than half-checked.
  if (isIP(env.DATABASE_HOST) !== 0) {
    return invalid(
      'DATABASE_HOST',
      'must be a hostname, not an IP address, when DATABASE_SSL_MODE=verify-identity ' +
        '(the default) — the certificate is checked against this name',
    );
  }
  return { ssl: ca === undefined ? { mode } : { mode, ca } };
}
