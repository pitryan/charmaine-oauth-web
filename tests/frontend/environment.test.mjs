import { test } from 'node:test';
import assert from 'node:assert/strict';
import { browserConfiguration, STAGING_HOST, STAGING_PROJECT_ID } from '../../lib/supabase/environment.ts';
const valid = { url: 'https://vaadbtzszqdirjbptrnd.supabase.co', key: 'sb_publishable_fixture', environment: 'staging' };
test('staging requires its exact URL and public key with no production fallback', () => {
  assert.equal(browserConfiguration(valid).url, valid.url);
  for (const override of [{url:undefined},{key:undefined},{url:'https://qagkpcxikmpsgisqkqsy.supabase.co'},{url:valid.url+'/'},{url:'http://vaadbtzszqdirjbptrnd.supabase.co'},{key:'sb_secret_fixture'},{key:'eyJinvalid'}]) assert.throws(()=>browserConfiguration({...valid,...override}));
});
test('canonical staging hostname and Vercel project refuse missing or downgraded environment', () => {
  for (const guard of [{hostname:STAGING_HOST},{projectId:STAGING_PROJECT_ID}]) {
    for (const environment of [undefined,'production','unknown']) assert.throws(()=>browserConfiguration({...valid,...guard,environment}));
  }
});
test('legacy configured production remains explicit and missing env fails', () => {
  assert.equal(browserConfiguration({url:'https://qagkpcxikmpsgisqkqsy.supabase.co',key:'legacy-public-key'}).url,'https://qagkpcxikmpsgisqkqsy.supabase.co');
  assert.throws(()=>browserConfiguration({}));
});
