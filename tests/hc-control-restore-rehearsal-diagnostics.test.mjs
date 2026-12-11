import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

const source=await readFile(new URL('../staging/hc-control-restore-rehearsal.sh',import.meta.url),'utf8');

test('restore rehearsal reports only a bounded error class, never psql diagnostics',()=>{
 assert.match(source,/run_psql\(\)/);
 assert.match(source,/VERBOSITY=sqlstate/);
 assert.match(source,/SQL_FAILURE \$stage \$reason/);
 assert.match(source,/42710\) reason=ROLE_EXISTS/);
 assert.match(source,/42501\) reason=PRIVILEGE/);
 assert.match(source,/42601\) reason=SQL_SYNTAX/);
 assert.match(source,/42704\) reason=ROLE_OR_OBJECT_MISSING/);
 assert.match(source,/\*\) reason=SQL_OTHER/);
 assert.doesNotMatch(source,/cat "\$work\/error"|echo .*\$\(.*error/);
 assert.match(source,/stage=RESTORE_ROLES\nrun_psql -f "\$work\/roles.sql"/);
});
