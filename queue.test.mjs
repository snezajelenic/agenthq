import assert from 'node:assert/strict'
import {eligible} from './queue.mjs'
const sample=(n,p=0)=>({n,title:'[P'+p+' · A05] ticket',open:true,status:'Todo',blockers:[]})
assert.deepEqual(eligible([sample(15,1),sample(5),sample(7),sample(4),{...sample(6),blockers:[5]}, {...sample(2),open:false},sample(31)]),[4,5,7])
assert.deepEqual(eligible([{...sample(1),status:'In Progress'}]),[])
