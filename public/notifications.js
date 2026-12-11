import { STORAGE_KEY } from './tracker.js';
import {notificationRules,pushDefaults} from './notification-rules.js';

const KEY='weekly.push.device.v1';
const $=id=>document.getElementById(id);
let readState;
let status='';
let pending=Promise.resolve();
let signature='';
let lastEndpoint='';

function device() {
  const raw=localStorage.getItem(KEY);
  return raw ? JSON.parse(raw) : null;
}
function store(value) {localStorage.setItem(KEY,JSON.stringify(value));}
function supported() {
  return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
}
function setStatus(message) {status=message; drawPushSettings();}
function enqueue(action) {
  const run=()=>navigator.locks ? navigator.locks.request(KEY,action) : action();
  pending=pending.catch(()=>{}).then(run);
  return pending;
}
async function request(data) {
  const response=await fetch('/api/notifications',{
    ...(data ? {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)} : {}),
    cache:'no-store',signal:AbortSignal.timeout(10000)
  });
  if (!response.ok) {
    const error=await response.json().catch(()=>({}));
    throw new Error(error.error || 'Notification service unavailable.');
  }
  return response.json();
}
function applicationKey(key) {
  const base64=key.replaceAll('-','+').replaceAll('_','/');
  return Uint8Array.from(atob(base64.padEnd(Math.ceil(base64.length/4)*4,'=')),c=>c.charCodeAt(0));
}
async function readyWorker() {
  const registration=await navigator.serviceWorker.getRegistration();
  if (!registration) await navigator.serviceWorker.register('/sw.js');
  return navigator.serviceWorker.ready;
}
async function sync(force=false) {
  const d=device();
  if (!d?.enabled) return;
  if (!navigator.onLine) throw new Error('Offline. Schedule changes will sync when Weekly reconnects.');
  if (!supported() || Notification.permission!=='granted') throw new Error('Notifications are blocked. Check iPhone notification settings.');
  const registration=await readyWorker();
  const sub=await registration.pushManager.getSubscription();
  if (!sub) throw new Error('Subscription expired. Tap Reconnect notifications.');
  const zone=Intl.DateTimeFormat().resolvedOptions().timeZone;
  const saved=localStorage.getItem(STORAGE_KEY);
  const rules=notificationRules(saved ? JSON.parse(saved) : readState(),{...pushDefaults,...d.prefs});
  const next=JSON.stringify([zone,rules]);
  if (!force && signature===next && lastEndpoint===sub.endpoint) return;
  d.revision=Math.max(Date.now(),(d.revision || 0)+1);
  store(d);
  await request({action:'sync',secret:d.secret,revision:d.revision,subscription:sub.toJSON(),zone,rules});
  signature=next;
  lastEndpoint=sub.endpoint;
  setStatus('Notification schedule synced.');
}
export function syncNotifications() {
  if (!readState) return;
  try {
    if (!device()?.enabled) return;
    enqueue(()=>sync()).catch(report);
  } catch (error) {report(error);}
}
function report(error) {
  setStatus(error.name==='NotAllowedError' ? 'Permission was declined. Check notification settings on your iPhone.'
    : error.message || 'Notification update failed. Open Weekly while online to retry.');
}
export function drawPushSettings() {
  let d;
  try {d=device();} catch {d=null;}
  const available=supported();
  $('push-enable').textContent=d?.enabled?'Reconnect notifications':'Enable notifications';
  $('push-enable').disabled=!available;
  $('push-disable').hidden=!d?.enabled;
  $('push-test').hidden=!d?.enabled;
  $('push-options').hidden=!d?.enabled;
  const prefs={...pushDefaults,...d?.prefs};
  for (const key of ['timers','due','reminders']) $('push-'+key).checked=prefs[key];
  $('push-time').value=prefs.dueTime;
  $('push-status').textContent=status || (!available?'Open Weekly from your iPhone Home Screen on iOS 16.4 or later.':
    d?.enabled?'Notifications enabled on this device.':'Notifications are off.');
}

export function initNotifications(getState) {
  readState=getState;
  $('push-enable').addEventListener('click',async()=>{
    if (!supported()) return;
    try {
      // iOS requires the permission request to begin inside the tap handler.
      const permission=await Notification.requestPermission();
      if (permission!=='granted') throw new Error('Notification permission was not granted.');
      await enqueue(async()=>{
        const {publicKey}=await request();
        const registration=await readyWorker();
        const current=await registration.pushManager.getSubscription();
        const sub=current || await registration.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:applicationKey(publicKey)});
        if (!sub) throw new Error('Could not subscribe this device.');
        const d=device() || {secret:Array.from(crypto.getRandomValues(new Uint8Array(32)),n=>n.toString(16).padStart(2,'0')).join(''),prefs:{...pushDefaults}};
        d.enabled=true;
        d.subscription=sub.toJSON();
        store(d);
        await sync(true);
      });
    } catch(error) {report(error);}
  });
  $('push-disable').addEventListener('click',()=>enqueue(async()=>{
    const d=device();
    if (!d) return;
    await request({action:'remove',secret:d.secret,subscription:d.subscription});
    const registration=await readyWorker();
    const sub=await registration.pushManager.getSubscription();
    d.enabled=false;
    store(d);
    signature='';
    if (sub) await sub.unsubscribe();
    setStatus('Notifications turned off for this device.');
  }).catch(report));
  $('push-test').addEventListener('click',()=>enqueue(async()=>{
    const d=device();
    if (!d?.enabled) return;
    await sync();
    await request({action:'test',secret:d.secret,subscription:d.subscription});
    setStatus('Test notification sent.');
  }).catch(report));
  for (const name of ['timers','due','reminders','time']) {
    $('push-'+name).addEventListener('change',event=>{
      const value=name==='time'?event.target.value:event.target.checked;
      if (name==='time' && !/^\d\d:\d\d$/.test(value)) {drawPushSettings();return;}
      enqueue(async()=>{
        const d=device();
        if (!d?.enabled) return;
        d.prefs[name==='time'?'dueTime':name]=value;
        store(d);
        await sync(true);
      }).catch(report);
    });
  }
  window.addEventListener('online',syncNotifications);
  window.addEventListener('storage',event=>{
    if (event.key===KEY) drawPushSettings();
  });
  drawPushSettings();
}
