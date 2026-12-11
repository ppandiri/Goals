import { createHash, randomUUID, timingSafeEqual } from 'node:crypto';
import { validDate, shiftDay, daysSince } from '../public/tracker.js';

const queue = 'weekly:push:queue';
const hash = value => createHash('sha256').update(value).digest('hex');
const docKey = device => 'weekly:push:device:' + device;
const timePattern = /^([01]\d|2[0-3]):[0-5]\d$/;
const stamp = time => Number.isSafeInteger(time) && time > 0 && time < 8.64e15;
const sameSecret = (left, right) => timingSafeEqual(Buffer.from(hash(left)), Buffer.from(hash(right)));
const configured = () => ['UPSTASH_REDIS_REST_URL','UPSTASH_REDIS_REST_TOKEN','VAPID_PUBLIC_KEY','VAPID_PRIVATE_KEY','VAPID_SUBJECT','PUSH_DISPATCH_SECRET'].every(name => process.env[name]?.trim());

async function redis(...command) {
  const reply = await fetch(process.env.UPSTASH_REDIS_REST_URL, {
    method: 'POST', headers: { Authorization: 'Bearer ' + process.env.UPSTASH_REDIS_REST_TOKEN, 'Content-Type':'application/json' },
    body: JSON.stringify(command), signal: AbortSignal.timeout(5000)
  });
  if (!reply.ok) throw new Error('Schedule store unavailable');
  const {result,error} = await reply.json();
  if (error) throw new Error('Schedule command failed');
  return result;
}

function cleanSubscription(value) {
  const url = new URL(value?.endpoint);
  if (url.protocol !== 'https:' || !url.hostname.endsWith('.push.apple.com') || url.port || url.username || url.password || url.href.length > 2048
    || !/^[\w-]{87}$/.test(value.keys?.p256dh) || !/^[\w-]{22}$/.test(value.keys?.auth)) throw new Error('Invalid iPhone subscription');
  return { endpoint:url.href, keys:{ p256dh:value.keys.p256dh, auth:value.keys.auth } };
}

function cleanRule(rule) {
  if (!rule || !/^[\w-]{1,64}$/.test(rule.id) || typeof rule.title !== 'string' || !rule.title.trim() || rule.title.length > 90) throw new Error('Invalid item');
  const base = {id:rule.id, title:rule.title, kind:rule.kind};
  if (['target','limit','due'].includes(rule.kind) && stamp(rule.at)) return {...base, at:rule.at};
  if (rule.kind !== 'reminder' || !timePattern.test(rule.time) || !Number.isInteger(rule.weekday) || rule.weekday < -1 || rule.weekday > 6
    || !(rule.from === '' || validDate(rule.from)) || !(rule.pauseUntil === '' || validDate(rule.pauseUntil))) throw new Error('Invalid reminder');
  const s = rule.schedule;
  if (s && (!validDate(s.from) || !['daily','weekdays','alternate'].includes(s.mode) || !Array.isArray(s.days) ||
    s.days.length > 7 || s.days.some(d => !Number.isInteger(d) || d < 0 || d > 6))) throw new Error('Invalid schedule');
  return {...base,time:rule.time,weekday:rule.weekday,from:rule.from,pauseUntil:rule.pauseUntil,
    schedule:s ? {from:s.from,mode:s.mode,days:s.days} : null};
}

const formatters = new Map();
function parts(ts, zone) {
  if (!formatters.has(zone)) formatters.set(zone, new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}));
  const values = Object.fromEntries(formatters.get(zone).formatToParts(ts).map(p => [p.type,p.value]));
  return values.year+'-'+values.month+'-'+values.day+'T'+values.hour+':'+values.minute;
}

function localInstant(day, time, zone) {
  const desired = day+'T'+time;
  const utc = Date.parse(desired+':00Z');
  let instant = utc;
  for (let i=0;i<4;i++) {
    const displayed = parts(instant,zone);
    if (displayed === desired) return instant;
    instant += utc-Date.parse(displayed+':00Z');
  }
  return null; // Skip a clock time removed by a spring DST transition.
}

export function nextOccurrence(rule, zone, after) {
  if (rule.kind !== 'reminder') return rule.at > after ? rule.at : 0;
  let day = [parts(after,zone).slice(0,10),rule.from,rule.pauseUntil].sort().at(-1);
  for (let i=0;i<16;i++,day=shiftDay(day,1)) {
    const weekday = new Date(day+'T12:00:00Z').getUTCDay();
    if (rule.weekday !== -1 && rule.weekday !== weekday) continue;
    const s = rule.schedule;
    if (s && day >= s.from && ((s.mode === 'weekdays' && !s.days.includes(weekday)) ||
        (s.mode === 'alternate' && daysSince(s.from,day)%2))) continue;
    const at = localInstant(day,rule.time,zone);
    if (at !== null && at > after) return at;
  }
  return 0;
}

// Replace the device snapshot and its queue entry in a single compare-and-swap.
const swap = `
local old = redis.call('GET',KEYS[1]) or ''
if old ~= ARGV[1] then return 0 end
if ARGV[2] == '' then redis.call('DEL',KEYS[1]) else redis.call('SET',KEYS[1],ARGV[2]) end
redis.call('ZREM',KEYS[2],ARGV[3])
if tonumber(ARGV[4]) > 0 then redis.call('ZADD',KEYS[2],ARGV[4],ARGV[3]) end
return 1`;

const wakeTime = doc => Math.min(Infinity, ...(doc?.jobs.map(job => job.retryAt || job.at).filter(Boolean) || []));

// Wake the dispatcher at the exact due time. Best effort: the polling schedule is the fallback.
async function wakeAt(time) {
  const {QSTASH_URL, QSTASH_TOKEN, PUSH_DISPATCH_SECRET, VERCEL_PROJECT_PRODUCTION_URL: host} = process.env;
  if (!QSTASH_URL || !QSTASH_TOKEN || !host || time - Date.now() > 6*864e5) return; // QStash free plan delays at most 7 days.
  try {
    await fetch(QSTASH_URL+'/v2/publish/https://'+host+'/api/notifications', {
      method:'POST', signal:AbortSignal.timeout(3000),
      headers:{Authorization:'Bearer '+QSTASH_TOKEN, 'Upstash-Method':'POST',
        'Upstash-Not-Before':String(Math.ceil(Math.max(time,Date.now())/1000)),
        'Upstash-Forward-Authorization':'Bearer '+PUSH_DISPATCH_SECRET}
    });
  } catch {}
}

async function updateDevice(device, change) {
  for (let attempt=0;attempt<6;attempt++) {
    const raw = await redis('GET',docKey(device)) || '';
    const old = raw ? JSON.parse(raw) : null;
    const next = change(old);
    if (next === undefined) return;
    const wake = wakeTime(next);
    if (await redis('EVAL',swap,2,docKey(device),queue,raw,next ? JSON.stringify(next) : '',device,wake === Infinity ? 0 : wake)) {
      if (wake !== Infinity && wake !== wakeTime(old)) await wakeAt(wake);
      return;
    }
  }
  throw new Error('Concurrent update');
}

export function reconcile(old, rules, zone, now) {
  const previous = new Map((old?.jobs || []).map(job => [job.rule.id+'/'+job.rule.kind,job]));
  return rules.map(rule => {
    const job = previous.get(rule.id+'/'+rule.kind);
    if (old?.zone === zone && job && JSON.stringify({...job.rule,title:rule.title}) === JSON.stringify(rule)) {
      return {...job,rule};
    }
    // Renaming a delivered item must not replay an already-delivered occurrence.
    let at = nextOccurrence(rule,zone,now-1);
    if (!at && rule.kind === 'due' && parts(rule.at,zone).slice(0,10) === parts(now,zone).slice(0,10)) at = now;
    return { rule, at, version:randomUUID() };
  });
}

async function push(subscription,payload,tag) {
  const {default:webpush} = await import('web-push');
  await webpush.sendNotification(subscription,JSON.stringify({...payload,tag}),{
    TTL:300,urgency:'high',topic:hash(tag).slice(0,32),timeout:5000,
    vapidDetails:{subject:process.env.VAPID_SUBJECT,publicKey:process.env.VAPID_PUBLIC_KEY,privateKey:process.env.VAPID_PRIVATE_KEY}
  });
}

async function dispatchDevice(device) {
  const claim = randomUUID();
  let selected, subscription;
  await updateDevice(device, doc => {
    selected = null;
    const now = Date.now();
    const job = doc?.jobs.find(entry => entry.at && (entry.retryAt || entry.at) <= now);
    if (!job) return;
    selected = structuredClone(job);
    subscription = doc.subscription;
    job.claim = claim;
    job.retryAt = now + 30000;
    return doc;
  });
  if (!selected) return false;
  const {rule,at,version} = selected;
  const tag = device.slice(0,12)+'-'+rule.id+'-'+rule.kind+'-'+at;
  let retry = false, gone = false;
  // Recheck after claiming so a concurrent cancellation or reschedule supersedes delivery.
  const current = JSON.parse(await redis('GET',docKey(device)) || 'null');
  if (!current?.jobs.some(job => job.claim === claim && job.version === version)) return false;
  try {
    if (Date.now()-at <= 15*60000) {
      const bodies = {target:'Time goal reached.',limit:'Time limit reached.',due:'Due today.',reminder:'Scheduled reminder.'};
      await push(subscription,{title:rule.title,body:bodies[rule.kind],item:rule.id},tag);
    }
  } catch (error) {
    gone = error.statusCode === 404 || error.statusCode === 410;
    retry = !gone;
  }
  await updateDevice(device, doc => {
    const job = doc?.jobs.find(entry => entry.claim === claim && entry.version === version);
    if (!job) return;
    if (gone) return null;
    delete job.claim;
    if (retry) job.retryAt = Date.now()+60000;
    else {
      delete job.retryAt;
      job.at = nextOccurrence(rule,doc.zone,Math.max(at,Date.now()));
    }
    return doc;
  });
  return true;
}

export default async function notifications(req,res) {
  res.setHeader('Cache-Control','no-store');
  const reply = (code,data) => res.status(code).json(data);
  if (!configured()) return reply(503,{error:'Push delivery has not been configured on this deployment.'});
  if (req.method === 'GET') return reply(200,{publicKey:process.env.VAPID_PUBLIC_KEY});
  if (req.method !== 'POST') return reply(405,{error:'Use POST.'});
  if (req.headers.authorization) {
    if (!sameSecret(req.headers.authorization,'Bearer '+process.env.PUSH_DISPATCH_SECRET)) return reply(403,{error:'Forbidden'});
    try {
      const deadline=Date.now()+18000;
      let count=0;
      do {
        const devices=await redis('ZRANGEBYSCORE',queue,'-inf',Date.now(),'LIMIT',0,8);
        if (!devices.length) break;
        const results=await Promise.all(devices.map(dispatchDevice));
        count+=results.filter(Boolean).length;
        if (!results.some(Boolean)) break;
      } while (Date.now()<deadline);
      return reply(200,{processed:count});
    } catch {return reply(503,{error:'Delivery temporarily unavailable.'});}
  }
  let data,subscription,device,owner,rules;
  try {
    if (new URL(req.headers.origin).host !== req.headers.host || !req.headers['content-type']?.startsWith('application/json')) throw new Error();
    const raw=typeof req.body === 'string' ? req.body : JSON.stringify(req.body);
    if (Buffer.byteLength(raw)>160000) throw new Error();
    data=JSON.parse(raw);
    if (!/^[a-f0-9]{64}$/.test(data.secret) || !['sync','remove','test'].includes(data.action)) throw new Error();
    subscription=cleanSubscription(data.subscription);
    device=hash(subscription.endpoint);
    owner=hash(data.secret);
    if (data.action==='sync') {
      if (!Number.isSafeInteger(data.revision) || data.revision<=0 || !Array.isArray(data.rules) || data.rules.length>300 ||
        typeof data.zone!=='string' || data.zone.length>100) throw new Error();
      parts(Date.now(),data.zone);
      rules=data.rules.map(cleanRule);
      if (new Set(rules.map(r=>r.id+'/'+r.kind)).size!==rules.length) throw new Error();
    }
  } catch {return reply(400,{error:'Invalid notification request.'});}
  try {
    if (data.action==='test') {
      const doc=JSON.parse(await redis('GET',docKey(device)) || 'null');
      if (doc?.owner!==owner) return reply(403,{error:'Device not registered.'});
      if (!await redis('SET','weekly:push:test:'+device,'1','EX',30,'NX')) return reply(429,{error:'Wait 30 seconds before testing again.'});
      await push(subscription,{title:'Weekly',body:'Test notification received.'},'weekly-test');
    } else {
      await updateDevice(device,doc=>{
        if (doc && doc.owner!==owner) throw new Error('ownership');
        if (data.action==='remove') return null;
        if (doc && doc.revision>=data.revision) return;
        return {owner,revision:data.revision,subscription,zone:data.zone,jobs:reconcile(doc,rules,data.zone,Date.now())};
      });
    }
    return reply(200,{ok:true});
  } catch (err) {
    return reply(err.message==='ownership'?403:503,{error:'Could not update or deliver notifications.'});
  }
}
