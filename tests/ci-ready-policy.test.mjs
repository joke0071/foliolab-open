import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {classify} from './ci-stage-plan.mjs';

const read=name=>readFileSync(new URL('../.github/workflows/'+name,import.meta.url),'utf8');
const source=read('import.yml');
const ready="github.event_name != 'pull_request' || github.event.pull_request.draft == false";
const compatibility="needs.plan.outputs.full == 'true' && (github.event_name != 'pull_request' || contains(github.event.pull_request.body, '[ci:compatibility]'))";
function jobCondition(workflow,job){
 const block=workflow.match(new RegExp('^  '+job+':\\n[\\s\\S]*?(?=^  [a-z][a-z-]*:|(?![\\s\\S]))','m'))?.[0];
 assert.ok(block,job);
 return block.match(/^    if: (.+)$/m)?.[1]??'true';
}
function evaluate(expression,github,needs={}){
  return Function('github','needs','contains','format','return ('+expression+')')(
  github,needs,(body,marker)=>(body??'').includes(marker),
  (pattern,value)=>pattern.replace('{0}',String(value)));

}
function event(name,draft=false,action='synchronize',body=''){
 return {event_name:name,ref:'refs/heads/main',event:{action,pull_request:{draft,body,base:{ref:'main'}}}};
}
test('actual workflow conditions select Draft, Ready, compatibility and main event cases',()=>{
 assert.equal(jobCondition(source,'plan'),ready);
 assert.equal(jobCondition(source,'cross-engine'),compatibility);
 assert.equal(jobCondition(source,'quality-cross'),compatibility);
 const cases=[
  [event('pull_request',true,'opened'),false,false],
  [event('pull_request',true),false,false],
  [event('pull_request',true,'converted_to_draft','[ci:compatibility]'),false,false],
  [event('pull_request',false,'ready_for_review'),true,false],
  [event('pull_request'),true,false],
  [event('pull_request',false,'edited','[ci:compatibility]'),true,true],
  [event('pull_request',false,'synchronize','[ci:compatibility]'),true,true],
  [event('pull_request',false,'edited'),true,false],
  [event('push'),true,true],
  [event('workflow_dispatch'),true,true]
 ];
 for(const [github,chromium,cross] of cases){
  const planned=evaluate(jobCondition(source,'plan'),github);
  assert.equal(planned,chromium,JSON.stringify(github));
  // Jobs depending on a skipped planner are skipped by Actions.
  const plan=classify({eventName:github.event_name,ref:github.ref,event:github.event});
  const needs={plan:{outputs:{full:String(planned&&plan.full),stage:plan.stage,ci_contract:'false'}}};
  for(const job of ['test','quality-chromium'])assert.equal(planned&&evaluate(jobCondition(source,job),github,needs),chromium,job);
  for(const job of ['cross-engine','quality-cross'])assert.equal(planned&&evaluate(jobCondition(source,job),github,needs),cross,job);
  assert.equal(planned&&evaluate(jobCondition(source,'fast'),github,needs),false);
 }
 for(const action of ['opened','synchronize','reopened','ready_for_review','converted_to_draft','edited'])
  assert.ok(source.match(/types: \[([^\]]+)\]/)[1].includes(action),action);
});
test('return to Draft cancels PR work while main and manual runs never cancel main work',()=>{
 for(const filename of ['import.yml','wallet-scan-ci.yml','wallet-live-audit.yml','live-initialization-diagnostics.yml']){
  const workflow=read(filename);
  assert.ok(workflow.includes("cancel-in-progress: ${{ github.event_name == 'pull_request' }}"),filename);
  assert.ok(workflow.includes("github.event.pull_request.number || format('run-{0}', github.run_id)"),filename);
  for(const action of ['ready_for_review','converted_to_draft'])assert.ok(workflow.includes(action),filename);
 }
 for(const job of ['tests'])assert.equal(jobCondition(read('wallet-scan-ci.yml'),job),ready);
 for(const name of ['wallet-live-audit.yml','live-initialization-diagnostics.yml']){
  const workflow=read(name);
  const conditions=[...workflow.matchAll(/^    if: (.+)$/gm)].map(match=>match[1]);
  for(const condition of conditions)assert.ok(condition.startsWith('('+ready+') && ('),name);
 }
});
test('stable checks retain real unit, Chromium and full release dependencies',()=>{
 assert.match(source,/npm test 2>&1 \| tee artifacts\/gates\/unit.log/);
 assert.match(source,/node tests\/browser-smoke.mjs/);
 assert.match(source,/needs: \[test, cross-engine, quality-chromium, quality-cross\]/);
 for(const job of ['test','quality-chromium','cross-engine','quality-cross'])assert.ok(source.includes('  '+job+':\n'));
 assert.ok(source.includes('ci:compatibility'));
 assert.match(source,/red Firefox\/WebKit main run takes priority/);
});

test('three main pushes and manual runs retain independent pending slots while PR runs share a slot',()=>{
 for(const filename of ['import.yml','wallet-scan-ci.yml','wallet-live-audit.yml','live-initialization-diagnostics.yml']){
  const workflow=read(filename);
  const group=workflow.match(/^  group: (.+)$/m)[1];
  const key=github=>group.replace(/\$\{\{ (.+) \}\}/,(_,expression)=>evaluate(expression,github));
  const pushes=[101,102,103].map(run_id=>({...event('push'),run_id}));
  assert.equal(new Set(pushes.map(key)).size,3,filename);
  const manual={...event('workflow_dispatch'),run_id:104};
  assert.ok(!pushes.map(key).includes(key(manual)),filename);
  const pr=(run_id,draft)=>({...event('pull_request',draft),run_id,
   event:{pull_request:{number:101,draft}}});
  assert.equal(key(pr(201,false)),key(pr(202,true)),filename);
  assert.ok(!pushes.map(key).includes(key(pr(201,false))),filename);
 }
});
