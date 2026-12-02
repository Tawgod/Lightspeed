import test from 'node:test';
import assert from 'node:assert/strict';
import {createTimeclockFixtureMounts} from './web-prototype-fixtures.mjs';
import {validateFixtureMounts} from '../../.web-source/shared-web/fixture-mount.mjs';
const revision='bc8688be873cc9460d7c5da9f779a0faea0d718e';
const routes=[{id:'timeclock',owner:'Timeclock',status:'fixture',path:'/timeclock/'},{id:'attendance',owner:'Timeclock + Admin',status:'fixture',path:'/admin/timeclock/'}];
test('owner descriptors accepted by actual pinned Web validator',()=>{const m=createTimeclockFixtureMounts(revision),result=validateFixtureMounts(m,routes);assert.deepEqual(Object.keys(result),['timeclock','attendance']);assert.ok(result.timeclock.rows.every(r=>r[0]==='Alex Demo'));assert.ok(result.attendance.rows.some(r=>r[0]==='Jordan Demo'));assert.ok(Object.isFrozen(result.timeclock.rows));});
test('source pin, wrong owner, live mode and duplicates denied',()=>{assert.throws(()=>createTimeclockFixtureMounts('main'));const m=createTimeclockFixtureMounts(revision);assert.throws(()=>validateFixtureMounts([{...m[0],owner:'Other'}],routes));assert.throws(()=>validateFixtureMounts([{...m[0],mode:'live'}],routes));assert.throws(()=>validateFixtureMounts([m[0],m[0]],routes));});
