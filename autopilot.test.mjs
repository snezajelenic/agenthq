import test from 'node:test'
import assert from 'node:assert/strict'
import {decision,plan} from './autopilot.mjs'
const main='1'.repeat(40),sha='2'.repeat(40),branch='agenthq/4-123'
const job={sha,branch,base:main}
const checks=[123,124].map(n=>({name:'verify',workflowName:'AgentHQ integration',conclusion:'SUCCESS',detailsUrl:'https://github.com/snezajelenic/agenthq/actions/runs/'+n+'/job/789'}))
const pr={headRefOid:sha,baseRefOid:main,baseRefName:'main',headRefName:branch,author:{login:'snezajelenic'},state:'OPEN',mergeable:'MERGEABLE',mergeStateStatus:'CLEAN',statusCheckRollup:checks}
test('only current verified PR is green',()=>{
 assert.equal(decision(job,pr,main),'Green')
 for(const change of [{headRefOid:main},{baseRefOid:sha},{headRefName:'other'},{author:{login:'other'}},{isCrossRepository:true},{baseRefName:'other'},{mergeable:'CONFLICTING'},{mergeStateStatus:'BLOCKED'},{reviewDecision:'CHANGES_REQUESTED'},{state:'CLOSED'},{statusCheckRollup:[]},{statusCheckRollup:[checks[0],checks[0]]},{statusCheckRollup:[...checks,{conclusion:'FAILURE'}]},{statusCheckRollup:[...checks,{conclusion:'SKIPPED'}]}])assert.notEqual(decision(job,{...pr,...change},main),'Green')
 assert.equal(decision({...job,base:sha},pr,main),'Update branch')
})
test('skip parked and existing work, honor dependencies and run short final batches',()=>{
 const rows=[4,5,7,11,15,30].map(n=>({n,open:true,title:'[P0 · A04] story',blockers:n===11?[4]:[],status:'Todo'}))
 assert.deepEqual(plan(rows,{4:{blocked:'review'},7:{}}),[5,15])
 assert.deepEqual(plan(rows,{4:{},5:{},7:{},15:{}}),[])
})
