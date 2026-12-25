import test from 'node:test'
import assert from 'node:assert/strict'
import {setImmediate as next} from 'node:timers/promises'
import {lanes} from './lanes.mjs'
test('three developers, immediate QA and reassignment without double booking',async()=>{
 const use=lanes(),running=[],release=[],qa=[]
 const tickets=[2,2,2,3].map(async (preferred,n)=>{
  await use(preferred,i=>new Promise(resolve=>{running.push(i);release[n]=resolve}))
  await use(5,i=>qa.push([n,i]))
 })
 await next()
 assert.deepEqual(running,[2,3,4])
 release[1]();await next()
 assert.deepEqual(qa,[[1,5]])
 assert.deepEqual(running,[2,3,4,3])
 for(const finish of release)finish()
 await Promise.all(tickets)
 assert.deepEqual(qa.slice(1).map(x=>x[1]),[5,6,7])
})
test('one merge at a time, even after failure, independent of architecture',async()=>{
 const use=lanes(),events=[]
 await Promise.all([use(-1,async()=>{events.push(1);await next();events.push(2);throw Error()}).catch(()=>{}),use(-1,()=>events.push(3)),use(1,()=>events.push('review'))])
 assert.deepEqual(events,[1,'review',2,3])
})
