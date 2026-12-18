import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createInterface } from 'node:readline/promises';
import { stdin, stdout, loadEnvFile } from 'node:process';
import pg from 'pg';
import {
  POSITION_TO_ROLE,
  hashPassword,
  validatePassword,
  validatePosition,
  validateUsername
} from '../auth.mjs';

const root = new URL('../', import.meta.url);
if (existsSync(new URL('.env', root))) loadEnvFile(fileURLToPath(new URL('.env', root)));

const PSGC = '1381300139';

async function main() {
  const rl = createInterface({ input: stdin, output: stdout });
  const pool = new pg.Pool({
    ...(process.env.DATABASE_URL ? { connectionString: process.env.DATABASE_URL } : { database: process.env.PGDATABASE || 'safetynet_dataad' }),
    connectionTimeoutMillis: 4000,
    max: 2
  });

  try {
    console.log('SafetyNet · Create Barangay Official Login Account\n');
    const fullName = (await rl.question('Full name (e.g. Jose Rivera): ')).trim();
    if (!fullName || [...fullName].length > 150) throw new Error('Full name is required (max 150 characters).');

    const posInput = (await rl.question('Position [Administrator / Responder] (default Administrator): ')).trim() || 'Administrator';
    const position = validatePosition(posInput, 'position');
    const role = POSITION_TO_ROLE[position];

    const username = validateUsername(await rl.question('Username (lowercase, 3-60 chars): '));
    const password = validatePassword(await rl.question('Password (min 8 chars): '));
    const passwordHash = await hashPassword(password);

    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query("SET LOCAL search_path=safetynet_dataad,public,extensions; SET LOCAL TIME ZONE 'Asia/Manila'");
      const official = (await client.query(
        `INSERT INTO barangay_official(psgc_code, full_name, position)
         VALUES ($1, $2, $3) RETURNING official_id, full_name, position`,
        [PSGC, fullName, position]
      )).rows[0];
      const account = (await client.query(
        `INSERT INTO user_account(official_id, username, password_hash, role, is_active)
         VALUES ($1, $2, $3, $4, TRUE)
         RETURNING account_id, username, role`,
        [official.official_id, username, passwordHash, role]
      )).rows[0];
      await client.query('COMMIT');
      console.log(`\nCreated ${official.position} #${official.official_id}: ${official.full_name} (@${account.username}, ${account.role}).`);
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {});
      throw error;
    } finally {
      client.release();
    }
  } finally {
    rl.close();
    await pool.end();
  }
}

main().catch((error) => {
  console.error(`\nFailed: ${error.message}`);
  process.exitCode = 1;
});
