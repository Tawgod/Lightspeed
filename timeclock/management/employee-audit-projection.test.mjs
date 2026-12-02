import test from 'node:test';
import assert from 'node:assert/strict';
import {employeeLinkAudit, employeePtoAudit} from './employee-audit-projection.mjs';
const prior = {id:'9007199254740993', discord_user_id:null, discord_username:null,
  discord_display_name:null, pin_hash:'fictional-before-hash', pto_eligible:false,
  name:'Fictional Employee', extra_credential:'fictional-extra-secret'};
const next = {...prior, discord_user_id:'123', discord_username:'demo',
  discord_display_name:'Demo', pin_hash:'fictional-after-hash', pto_eligible:true};
test('link audit retains exact change and canonical employee ID without credential material', () => {
  const result = employeeLinkAudit(prior,next);
  assert.deepEqual(result, {before:{employeeId:prior.id, discordUserId:null,
    discordUsername:null, discordDisplayName:null, pinAssigned:true},
    after:{employeeId:prior.id, discordUserId:'123', discordUsername:'demo',
      discordDisplayName:'Demo', pinAssigned:true, pinChanged:true}});
  assert.doesNotMatch(JSON.stringify(result), /hash|secret|Fictional Employee|extra_credential/);
});
test('link audit distinguishes no change and initial PIN assignment without disclosing either value', () => {
  assert.equal(employeeLinkAudit(prior,prior).after.pinChanged,false);
  const result = employeeLinkAudit({...prior,pin_hash:null},next);
  assert.equal(result.before.pinAssigned,false);
  assert.equal(result.after.pinAssigned,true);
  assert.equal(result.after.pinChanged,true);
});
test('PTO audit includes only employee ID and eligibility, not identity or PIN fields', () => {
  assert.deepEqual(employeePtoAudit(prior),{employeeId:prior.id,ptoEligible:false});
  assert.deepEqual(employeePtoAudit(next),{employeeId:prior.id,ptoEligible:true});
  assert.doesNotMatch(JSON.stringify(employeePtoAudit(next)),/hash|secret|discord|pin/i);
});
