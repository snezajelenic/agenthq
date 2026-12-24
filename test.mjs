import http from 'node:http'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {EventEmitter} from 'node:events'
import {setTimeout as wait} from 'node:timers/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
for(const key of ['HQ_REPO','HQ_HISTORY','HQ_TEAM','HQ_KICKOFF','HQ_DELIVERY'])delete process.env[key]
process.env.STEP_MS='10'
process.env.PORT='4399'
let handle,s
http.createServer=f=>{handle=f;return {listen(){}}}
// Keep both checkpoints and the SQLite database out of the operator's workspace.
const workspace=fs.mkdtempSync(join(tmpdir(),'agenthq-test-'))
const original=process.cwd()
process.on('exit',()=>{process.chdir(original);fs.rmSync(workspace,{recursive:true,force:true})})
for(const name of fs.readdirSync(new URL('.',import.meta.url))){
 if(name==='modules'||name.endsWith('.mjs'))fs.cpSync(new URL(name,import.meta.url),join(workspace,name),{recursive:true})
}
await import(pathToFileURL(join(workspace,'server.mjs')))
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

// Fail the first workflow step after a committed start, with HTTP stubbed above.
const {DatabaseSync}=await import('node:sqlite')
const db=new DatabaseSync('.runs/history.sqlite')
db.exec("CREATE TRIGGER fail_step BEFORE INSERT ON outbox WHEN NEW.sequence=2 BEGIN SELECT RAISE(ABORT,'offline'); END")
assert.equal(await send('/start'),200)
await wait(300)
assert.equal(await send('/events'),503)
db.exec('DROP TRIGGER fail_step')
assert.equal(await send('/start'),503)
const row=db.prepare('SELECT sequence,state FROM runs WHERE run_id=?').get(String(s.start))
assert.equal(row.sequence,1)
assert.equal(JSON.parse(row.state).status,'Running')
db.close()
console.log('Coordinator halted after failed workflow write')
