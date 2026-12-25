// Node 24, pg@8, redis@5. PG* variables select a test database with CREATE
// privileges. REDIS_URL defaults to local Redis. Each run owns a fresh namespace.
import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
import pg from 'pg'
import { createClient } from 'redis'
import { history, feed } from './modules/history.mjs'

const schema = 'hq_test_' + randomUUID().replaceAll('-', '')
const run = '100'
const key = 'hq:' + JSON.stringify([schema, run])
const pool = new pg.Pool({ options: '-c search_path=' + schema, connectionTimeoutMillis: 5000 })
const redis = createClient({ url: process.env.REDIS_URL || 'redis://127.0.0.1:6379',
  socket: { reconnectStrategy: false, connectTimeout: 5000 } })
redis.on('error', () => console.error('Redis unavailable'))
const migration = async (direction, version="003") => {
  const sql = await readFile(new URL('./migrations/'+version+'.' + direction + '.sql', import.meta.url), 'utf8')
  const client = await pool.connect()
  try {
    assert.equal((await client.query('SELECT current_schema() AS name')).rows[0].name, schema)
    await client.query(sql)
  } finally { client.release(true) }
}
const tables = async () => (await pool.query(
  'SELECT tablename FROM pg_tables WHERE schemaname=$1 ORDER BY tablename', [schema]
)).rows.map(row => row.tablename)
let created = false
try {
  await pool.query('CREATE SCHEMA ' + schema)
  created = true
  await migration('up')
  assert.deepEqual(await tables(), ['artifacts','attempts','dependencies','messages','outbox','runs','stories'])
  await redis.connect()
  const store = history(pool, schema)
  const stream = feed(store, {})
  const a = [], b = []
  const observer = (log, cursor) => stream.subscribe(run, cursor, event => {
    if (event.sequence) log.push([Number(event.sequence), event.state.position])
  })
  const first = observer(a, 0), second = observer(b, 0)
  await Promise.all([first.ready, second.ready])
  for (let i = 1; i <= 7; i++) await stream.emit(run, { position: i })
  second.close()
  await pool.query('ALTER TABLE outbox ADD CONSTRAINT forced_failure CHECK (sequence <> 8)')
  await assert.rejects(store.append(run, { position: 8 }), { code: '23514', constraint: 'forced_failure' })
  const latest = await store.latest()
  assert.equal(Number(latest.sequence), 7)
  assert.equal(latest.state.position, 7)
  await pool.query('ALTER TABLE outbox DROP CONSTRAINT forced_failure')
  for (let i = 8; i <= 12; i++) await stream.emit(run, { position: i })
  const resumed = observer(b, 7)
  await resumed.ready
  const expected = Array.from({ length: 12 }, (_, i) => [i+1,i+1])
  assert.deepEqual(a, expected)
  assert.deepEqual(b, expected)
  first.close()
  resumed.close()
  // Simulate a crash between Redis publication and marking the outbox sent.
  await redis.xAdd(key, '1-0', { data: JSON.stringify({ position: 1 }) })
  await store.relay(redis)
  await store.relay(redis)
  const entries = await redis.xRange(key, '-', '+')
  assert.deepEqual(entries.map(e => [e.id, JSON.parse(e.message.data).position]),
    expected.map(([i, position]) => [i+'-0', position]))
  assert.equal((await pool.query('SELECT 1 FROM outbox WHERE NOT sent')).rowCount, 0)
  await migration('up','004')
  const projectStore=history(pool,schema+'-ownership')
  const active={status:'Running',requests:[{key:'one',input:'first'}]}
  const other={status:'Running',requests:[{key:'two',input:'second'}]}
  await projectStore.append('100',active,0)
  await assert.rejects(projectStore.append('101',other,0),{duplicate:true,start:null})
  assert.equal((await projectStore.latest()).run_id,'100')
  await projectStore.append('100',{...active,status:'Complete'},1)
  await projectStore.append('101',other,0)
  await migration('down','004')
  await migration('down')
  assert.deepEqual(await tables(), [])
  console.log('PostgreSQL rollback, two-client replay, Redis redelivery and migration reversal passed')
} finally {
  try {
    if (redis.isReady) await redis.del(key)
  } finally {
    if (redis.isOpen) redis.destroy()
    try {
      if (created) await pool.query('DROP SCHEMA ' + schema + ' CASCADE')
    } finally { await pool.end() }
  }
}
