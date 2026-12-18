/**
 * Emergency password reset, run on the server (e.g. when the only admin forgot their password):
 *
 *   docker compose exec backend npx tsx server/scripts/reset-password.ts <username>
 *
 * Prints a one-time password (must be changed at next sign-in), re-enables the account if it
 * was disabled, signs it out everywhere, and records the reset in the change log.
 */
import dotenv from 'dotenv';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: resolve(__dirname, '..', '..', '.env'), quiet: true });

const { getAppDb, initAppDatabase, writeAudit } = await import('../models/appDb.js');
const { listUsers, resetPassword } = await import('../models/users.js');

const username = (process.argv[2] || '').trim().toLowerCase();
if (!username) {
    console.error('Usage: npx tsx server/scripts/reset-password.ts <username>');
    process.exit(1);
}

initAppDatabase();
const user = listUsers().find(u => u.username === username);
if (!user) {
    console.error(`No account named "${username}". Existing accounts: ${listUsers().map(u => u.username).join(', ') || 'none'}`);
    process.exit(1);
}

const by = 'server console';
if (user.disabled) {
    getAppDb().prepare('UPDATE users SET disabled_at = NULL, updated_at = ? WHERE id = ?').run(Date.now(), user.id);
    writeAudit('user', user.id, 'update', by, null, { username: user.username, event: 're-enabled from the server console' });
}
const tempPassword = await resetPassword(user.id, by);
console.log(`One-time password for "${user.username}" (${user.role}): ${tempPassword}`);
console.log('It must be changed at the next sign-in.');
