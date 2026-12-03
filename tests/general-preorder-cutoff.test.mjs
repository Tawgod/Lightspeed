import test from 'node:test';
import assert from 'node:assert/strict';
import {centralCutoffToUtc} from '../general-preorder-campaign-ui.mjs';
test('Central winter and summer deadlines convert with exact offset',()=>{assert.equal(centralCutoffToUtc('2026-12-10T14:00'),'2026-12-10T20:00:00.000Z');assert.equal(centralCutoffToUtc('2027-07-01T14:00'),'2027-07-01T19:00:00.000Z')});
test('ambiguous, skipped and invalid wall times require review',()=>{for(const x of ['2027-03-14T02:30','2027-11-07T01:30','2026-02-30T14:00','2026-12-10T25:00','2026-12-10'])assert.throws(()=>centralCutoffToUtc(x))});
