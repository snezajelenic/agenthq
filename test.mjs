import http from 'node:http'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {EventEmitter} from 'node:events'
import {setTimeout as wait} from 'node:timers/promises'
delete process.env.HQ_REPO
process.env.STEP_MS='10'
process.env.PORT='4399'
let handle,s
http.createServer=f=>{handle=f;return {listen(){}}}
fs.writeFileSync=fs.renameSync=fs.mkdirSync=()=>{}
fs.existsSync=()=>false
await import('./server.mjs')
async function send(url){
 const req=Object.assign(new EventEmitter(),{url,method:'POST',headers:{host:'127.0.0.1:4399',origin:'http://127.0.0.1:4399'},async *[Symbol.asyncIterator](){}})
 let status=200
 await handle(req,{on(){},writeHead(n){status=n},write(data){s=JSON.parse(data.slice(6))},end(){}})
 return status
}
await send('/events')
await send('/start')
assert.equal(await send('/start'),409)
await send('/pause')
const n=s.log.length
await wait(50)
assert.equal(n,s.log.length)
await send('/resume')
await wait(600)
assert.equal(s.status,'Complete')
assert.equal(new Set(s.log.map(x=>x.i)).size,8)
assert.equal(s.jobs.filter(x=>x.state==='Mock PR').length,3)
await send('/start')
await send('/stop')
await wait(50)
assert.equal(s.status,'Stopped')
console.log('Rehearsal passed')
