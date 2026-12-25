// Both adapters expose query(sql, params) on a single transaction connection.
export function history(db, project) {
 const read = async (sql, ...args) => (await db.query(sql,[project,...args])).rows
 return {
  async latest() {
   return (await read('SELECT * FROM runs WHERE project=$1 ORDER BY run_id DESC LIMIT 1'))[0]
  },
  replay(run, cursor) {
   return read('SELECT * FROM outbox WHERE project=$1 AND run_id=$2 AND sequence>$3 ORDER BY sequence',run,cursor)
  },
  subsequent(run) {
   return read('SELECT * FROM outbox WHERE project=$1 AND run_id>$2 ORDER BY run_id,sequence',run)
  },
  async append(run, state, expected) {
   if(expected!==undefined && (!Number.isSafeInteger(expected)||expected<0))throw Error('Invalid sequence')
   const condition=expected===undefined?'': ' WHERE runs.sequence='+expected
   const data=JSON.stringify(state)
   const client=await db.connect()
   try {
    await client.query('BEGIN')
    const request=state.requests?.at(-1)
    if(expected===0 && request){
     const args=[project,request.key,request.input,run]
     const claim=await client.query('INSERT INTO launches(project,request_key,input,run_id) VALUES($1,$2,$3,$4) ON CONFLICT(project,request_key) DO NOTHING RETURNING run_id',args)
     if(!claim.rows.length){
      const {rows:[prior]}=await client.query('SELECT input,run_id FROM launches WHERE project=$1 AND request_key=$2',args.slice(0,2))
      throw Object.assign(Error('Duplicate launch'),{duplicate:true,start:prior.input===request.input?prior.run_id:null})
     }
    }
    const {rows:[event]}=await client.query(
     'INSERT INTO runs(project,run_id,sequence,state) VALUES($1,$2,1,$3) ON CONFLICT(project,run_id) DO UPDATE SET sequence=runs.sequence+1,state=excluded.state'+condition+' RETURNING *',
     [project,run,data])
    if(!event || (expected!==undefined && Number(event.sequence)!==expected+1))throw Error('Stale workflow snapshot')
    await client.query('INSERT INTO outbox(project,run_id,sequence,state) VALUES($1,$2,$3,$4)',
     [project,run,event.sequence,data])
    await client.query('COMMIT')
    return event
   } catch(error) {
    await client.query('ROLLBACK')
    if(expected===0 && (error.constraint==='one_active_run'||error.message?.includes('UNIQUE constraint failed: runs.project')&&!error.message.includes('runs.run_id')))
     throw Object.assign(Error('Project already running'),{duplicate:true,start:null})
    throw error
   } finally { client.release() }
  },
  async relay(redis) {
   const batch=await read('SELECT * FROM outbox WHERE project=$1 AND NOT sent ORDER BY run_id,sequence LIMIT 100')
   for(const {run_id,sequence,state} of batch) {
    const key='hq:'+JSON.stringify([project,run_id]), id=sequence+'-0'
    const data=JSON.stringify(state)
    try { await redis.xAdd(key,id,{data}) }
    catch(error) {
     // A crash after XADD can leave an already delivered row pending.
     const [existing]=await redis.xRange(key,id,id)
     if(existing?.message.data!==data) throw error
    }
    await read('UPDATE outbox SET sent=true WHERE project=$1 AND run_id=$2 AND sequence=$3',run_id,sequence)
   }
  }
 }
}

// DatabaseSync can block the event loop while another connection is
// awaiting COMMIT. Serialize local transaction entry within this process.
const writers=new Map()
export async function localStore(path) {
 const {DatabaseSync}=await import('node:sqlite')
 const database=new DatabaseSync(path)
 database.exec(`
 PRAGMA busy_timeout=5000;
 CREATE TABLE IF NOT EXISTS runs(project TEXT,run_id TEXT,sequence INTEGER,state TEXT,PRIMARY KEY(project,run_id));
 CREATE UNIQUE INDEX IF NOT EXISTS one_active_run ON runs(project) WHERE json_extract(state,'$.status') IN ('Running','Paused');
 CREATE TABLE IF NOT EXISTS outbox(project TEXT,run_id TEXT,sequence INTEGER,state TEXT,sent INTEGER DEFAULT 0,PRIMARY KEY(project,run_id,sequence));`)
 if(!database.prepare("SELECT 1 FROM sqlite_master WHERE name='launches'").get()){
  database.exec(`
   BEGIN IMMEDIATE;
   CREATE TABLE IF NOT EXISTS launches(project TEXT,request_key TEXT,input TEXT,run_id TEXT,PRIMARY KEY(project,request_key));
   INSERT OR IGNORE INTO launches SELECT project,value->>'key',value->>'input',value->>'start' FROM runs,json_each(state,'$.requests');
   COMMIT;`)
 }
 return {
  database,
  async connect(){
   const previous=writers.get(path)
   const {promise,resolve}=Promise.withResolvers()
   writers.set(path,promise)
   await previous
   return {query:this.query,release(){
    if(writers.get(path)===promise)writers.delete(path)
    resolve()
   }}
  },
  query(sql,args=[]) {
   const statement=database.prepare(sql.replace(/\$\d+/g,'?'))
   return {rows:statement.all(...args).map(row=>row.state===undefined?row:({...row,state:JSON.parse(row.state)}))}
  }
 }
}

export function feed(store, initial) {
 let tail=Promise.resolve(), failure
 const clients=new Set()
 function publish(client,event) {
  const seq=Number(event.sequence)
  if(client.run===event.run_id && seq<=client.cursor) return
  try {
   client.write(event)
   client.run=event.run_id
   client.cursor=seq
  } catch { clients.delete(client) }
 }
 return {
  get failed(){return !!failure},
  emit(run,state) {
   const snapshot=structuredClone(state)
   const write=tail.then(async()=>{
    if(failure) throw failure
    const event=await store.append(run,snapshot)
    for(const client of clients) publish(client,event)
   })
   tail=write.catch(error=>{
    if(failure||error.duplicate) return
    failure=error
    for(const client of clients) try { client.end() } catch {}
    clients.clear()
    console.error('History write failed. Restart coordinator after recovery.')
   })
   return write
  },
  subscribe(run,cursor,write,end=()=>{}) {
   const client={run,cursor,write,end}
   let closed=false
   const ready=tail.then(async()=>{
    if(failure) throw failure
    const latest=await store.latest()
    if(!latest) write({state:initial})
    else {
     const selected=run??latest.run_id
     for(const event of await store.replay(selected,cursor)) {
      if(closed) return
      publish(client,event)
     }
     if(selected!==latest.run_id)
      for(const event of await store.subsequent(selected)) publish(client,event)
    }
    if(!closed) clients.add(client)
   })
   tail=ready.catch(()=>{})
   return {ready,close(){closed=true;clients.delete(client)}}
  }
 }
}

export async function openHistory(project,postgres) {
 if(!postgres) return history(await localStore('.runs/history.sqlite'),project)
 const {Pool}=await import('pg')
 const {createClient}=await import('redis')
 const store=history(new Pool(),project)
 const redis=createClient()
 redis.on('error',()=>console.error('History relay disconnected'))
 void redis.connect().catch(()=>console.error('History relay connection failed'))
 let active=false
 setInterval(async()=>{
  if(active||!redis.isReady) return
  active=true
  try { await store.relay(redis) }
  catch { console.error('History relay pending retry') }
  finally { active=false }
 },1000).unref()
 return store
}

export async function recover(store) {
 const previous=await store.latest()
 if(!['Running','Paused'].includes(previous?.state.status)) return previous
 return store.append(previous.run_id,{...previous.state,status:'Interrupted'})
}
