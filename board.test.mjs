import assert from 'node:assert/strict'
import {snapshot} from './board.mjs'
const issue={number:2,title:'Workspace',repository:{nameWithOwner:'snezajelenic/agenthq'},state:'OPEN',blockedBy:{nodes:[{number:1,state:'CLOSED'},{number:3,state:'OPEN'}]}}
const project={id:'PVT_kwHOAoOKVc4BxANG',items:{nodes:[{content:null},{content:{...issue,repository:{nameWithOwner:'other/repo'}}},{content:issue,fieldValueByName:{name:'Todo'}}]}}
const input={data:{user:{projectV2:project}}}
assert.deepEqual(snapshot(input),[{n:2,title:'Workspace',status:'Todo',open:true,blockers:[3]}])
project.id='unrelated'
assert.throws(()=>snapshot(input))
console.log('Board scope and blocker checks passed')
