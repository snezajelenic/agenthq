import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,readFile,writeFile,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {executor} from './modules/executor.mjs'

const image='worker@sha256:'+'a'.repeat(64),sha='b'.repeat(40),scope='test'
test('cancel A while B retains its own file',async()=>{
  const dirs=new Map(),ready=Promise.withResolvers(),finish=Promise.withResolvers()
  let count=0
  async function run(bin,args,opts){
    if(bin==='git') return args[0]==='rev-parse'?sha:''
    const id=args.at(-1)
    if(args[0]==='create'){
      for(const flag of ['--network=none','--user=10001:10001','--read-only','--cpus=1','--memory=1g','--pull=never']) assert.ok(args.includes(flag))
      assert.ok(args.includes('--tmpfs=/tmp:rw,nosuid,nodev,size=512m,mode=1777'))
      dirs.set(args[args.indexOf('--name')+1],await mkdtemp(tmpdir()+'/lane-'))
    }else if(args[0]==='start'){
      const path=dirs.get(id)+'/same.txt'
      await writeFile(path,JSON.parse(opts.input).prompt)
      if(++count===2) ready.resolve()
      await Promise.race([finish.promise,new Promise((_,reject)=>opts.signal.addEventListener('abort',()=>reject(opts.signal.reason)))])
      return JSON.stringify({message:await readFile(path,'utf8'),patch:''})
    }else if(args[0]==='rm'){
      await rm(dirs.get(id),{recursive:true})
      dirs.delete(id)
    }
  }
  const workers=executor({image,scope,run})
  const a=workers.start({sha,prompt:'A'}),b=workers.start({sha,prompt:'B'})
  await ready.promise
  a.cancel()
  await assert.rejects(a.done,{name:'AbortError'})
  assert.deepEqual([...dirs.keys()],[b.id])
  finish.resolve()
  assert.equal(await b.done,'B')
  assert.equal(dirs.size,0)
})
test('restart removes only containers returned for this scope',async()=>{
  const calls=[],id='c'.repeat(64)
  await executor({image,scope,run:async(_,args)=>{calls.push(args);return id}}).recover()
  assert.match(calls[0].at(-1),/^label=agenthq.executor=[a-f0-9]{64}$/)
  assert.deepEqual(calls[1],['rm','-fv',id])
})
test('reject mutable image and mismatched checkout before creation',async()=>{
  assert.throws(()=>executor({image:'worker:latest',scope}))
  const workers=executor({image,scope,run:async bin=>{assert.equal(bin,'git');return 'c'.repeat(40)}})
  await assert.rejects(workers.start({sha}).done,/revision mismatch/)
})
test('create timeout after allocation removes the attempt without starting it',async()=>{
  const calls=[]
  async function run(bin,args){
    if(bin==='git') return args[0]==='rev-parse'?sha:''
    if(args[0]==='create'){
      calls.push(['create',args[args.indexOf('--name')+1]])
      throw Error('create timed out')
    }
    calls.push(args)
  }
  const attempt=executor({image,scope,run}).start({sha})
  await assert.rejects(attempt.done,/create timed out/)
  assert.deepEqual(calls,[['create',attempt.id],['rm','-fv',attempt.id]])
})
