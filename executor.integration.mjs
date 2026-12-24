// Linux CI only. Build an offline fixture, pin its local image ID and exercise the real executor.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {createHash,randomUUID} from 'node:crypto'
import {setTimeout as wait} from 'node:timers/promises'
import {executor} from './modules/executor.mjs'

const docker=(...args)=>execFileSync('docker',args,{encoding:'utf8',timeout:15000}).trim()
const fixture=`#!/bin/sh
set -eu
test "$(id -u)" = 10001
test ! -e /var/run/docker.sock
if printenv HQ_TEST_SENTINEL >/dev/null; then exit 1; fi
if printenv GITHUB_TOKEN >/dev/null; then exit 1; fi
test -f server.mjs
cat > /tmp/same.txt
while [ ! -f /tmp/continue ]; do sleep 0.1; done
cat /tmp/same.txt
`
const image=execFileSync('docker',['build','-q','-'],{
  encoding:'utf8',timeout:300000,
  input:`FROM node:24-bookworm
RUN printf '%s' '${Buffer.from(fixture).toString('base64')}' | base64 -d > /usr/local/bin/agenthq-agent && chmod 755 /usr/local/bin/agenthq-agent
`
}).trim()
assert.match(image,/^sha256:[a-f0-9]{64}$/)
process.env.HQ_TEST_SENTINEL='must not be inherited'
const dir=process.cwd()
const sha=execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim()
const scope=randomUUID()
const label='agenthq.executor='+createHash('sha256').update(scope).digest('hex')
const workers=executor({image,scope})
const listed=()=>docker('ps','-a','--filter','label='+label,'--format','{{.Names}}').split('\n').filter(Boolean)
const a=workers.start({dir,sha,prompt:'A'}),b=workers.start({dir,sha,prompt:'B'})
const settled=Promise.allSettled([a.done,b.done])
async function ready(worker,expected){
  for(let i=0;i<80;i++){
    let content
    try{content=docker('exec',worker.id,'cat','/tmp/same.txt')}catch{}
    if(content===expected)return
    await wait(250)
  }
  throw Error('Worker never wrote '+expected)
}
try{
  await Promise.race([Promise.all([ready(a,'A'),ready(b,'B')]),a.done,b.done])
  for(const worker of [a,b]){
    const config=JSON.parse(docker('inspect',worker.id))[0].HostConfig
    assert.equal(config.NetworkMode,'none')
    assert.equal(config.ReadonlyRootfs,true)
    assert.equal(config.Memory,1024**3)
    assert.equal(config.NanoCpus,1000000000)
    assert.equal(config.PidsLimit,128)
    assert.match(config.Tmpfs['/tmp'],/size=512m/)
  }
  a.cancel()
  await assert.rejects(a.done,{name:'AbortError'})
  assert.deepEqual(listed(),[b.id])
  docker('exec',b.id,'touch','/tmp/continue')
  assert.equal(await b.done,'B')
  assert.deepEqual(listed(),[])
  docker('create','--label',label,image,'true')
  assert.equal(listed().length,1)
  await executor({image,scope}).recover()
  assert.deepEqual(listed(),[])
  console.log('Docker isolation, cancellation, teardown and restart recovery passed')
} finally {
  a.cancel()
  b.cancel()
  await settled
  await workers.recover()
}
