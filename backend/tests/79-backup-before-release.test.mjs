// A release must stop before the migration when the database could not be backed up.
// Runs the real scripts with fake `pg_dump` and `docker` commands.
import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = fileURLToPath(new URL('../../', import.meta.url))
const skip = spawnSync('sh', ['-c', 'true']).status === 0 ? false : 'needs sh'
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ngx-release-'))
after(() => fs.rmSync(dir, { recursive: true, force: true }))

// LF whatever the checkout did, like deploy.sh sends them
const install = (from, to) =>
  fs.writeFileSync(path.join(dir, to), fs.readFileSync(path.join(ROOT, from), 'utf8').replaceAll('\r\n', '\n'), { mode: 0o755 })
const fake = (name, body) => fs.writeFileSync(path.join(dir, name), `#!/bin/sh\n${body}\n`, { mode: 0o755 })
const run = (script, env) =>
  spawnSync('sh', ['-c', `PATH="$PWD:$PATH"; export PATH; sh ./${script}`], {
    cwd: dir,
    env: { ...process.env, ...env },
    encoding: 'utf8',
    timeout: 20_000
  })
const dumps = () => fs.readdirSync(path.join(dir, 'out')).filter(f => f.startsWith('ecommerce-'))

test('a one-off backup reports whether the dump worked', { skip }, () => {
  install('backend/scripts/backup-db.sh', 'backup-db.sh')
  const env = { BACKUP_ONCE: '1', BACKUP_DIR: './out' }

  // Writes half a file, then dies
  fake('pg_dump', 'echo half > "$3"; exit 1')
  const failed = run('backup-db.sh', env)
  assert.notEqual(failed.status, 0, 'failure is reported')
  assert.match(failed.stderr, /pg_dump failed/)
  assert.deepEqual(dumps(), [], 'no broken dump is left behind')

  fake('pg_dump', 'echo data > "$3"')
  const ok = run('backup-db.sh', env)
  assert.equal(ok.status, 0, ok.stderr)
  assert.equal(dumps().length, 1)
})

test('a release migrates only after a good backup', { skip }, () => {
  install('deploy/azure/release.sh', 'release.sh')
  // DB_FAILS: the query fails. BACKUP_FAILS: the backup container exits with an error.
  fake(
    'docker',
    `echo "$*" >> calls.log
case "$*" in
  *psql*) [ -z "$DB_FAILS" ] || exit 1; case "$*" in *to_regclass*) echo t;; *) echo 5;; esac;;
  *BACKUP_ONCE*) [ -z "$BACKUP_FAILS" ] || exit 1;;
esac`
  )
  fake('flock', 'exit ${LOCKED:-0}')
  const release = env => {
    fs.writeFileSync(path.join(dir, 'calls.log'), '')
    const { status } = run('release.sh', { DB_FAILS: '', BACKUP_FAILS: '', ...env })
    const calls = fs.readFileSync(path.join(dir, 'calls.log'), 'utf8')
    return { status, migrated: /run --rm migrate/.test(calls), backedUp: /BACKUP_ONCE/.test(calls) }
  }

  assert.deepEqual(release({}), { status: 0, migrated: true, backedUp: true })
  for (const env of [{ BACKUP_FAILS: '1' }, { DB_FAILS: '1' }, { LOCKED: '1' }]) {
    const r = release(env)
    assert.notEqual(r.status, 0, JSON.stringify(env))
    assert.equal(r.migrated, false, `${JSON.stringify(env)} must not migrate`)
  }
})
