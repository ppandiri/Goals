import {initNotifications, drawPushSettings, syncNotifications} from './notifications.js';
import { findGuide } from './app-guide.js';
import {
  paused, pauseUntil, archiveItem, restoreItem, configureTimer, controlTimer, millisecondsLeft, restartOn, streakBest, todayItems, logActivity, STORAGE_KEY, MAX_ITEMS, MAX_COUNT, advance, dateKey, daysSince, standalone, displayDate, makeItem, meets, newState,
  readBackup, removeItem, shiftDay, simulateWeek, validCount, weekLabel, weeklyScore,
  GOAL_TEXT, CHECKIN_LABELS, addCheckin, checkinDue, endOfYear, goalProgress, milestoneList, nextCheckin, timeLeft, toggleMilestone
} from './tracker.js';
import { calendarDays, adjacentPeriod, dayAgenda } from './calendar.js';
import { calendarFile, reminderToday } from './planner.js';
import { CONFIRM_ACTIONS, applyCoachAction, coachInput, coachPlan, localAdvice, validSuggestion } from './coach-rules.js';

const $ = id => document.getElementById(id);
const SVG = 'http://www.w3.org/2000/svg';
const TODAY = () => dateKey();
const itemDialog = $('item-dialog');
const itemForm = $('item-form');
const settingsDialog = $('settings-dialog');
const fields = itemForm.elements;
let state = newState();
let lastSaved = null;
let readBlocked = false;
let screen = 'week';
let openedItem = null;
let undo = null;
let calendarMode = 'week';
let calendarDay = TODAY();
let cloudAdvice = null;
let refreshing = false;
let coachOffset = 0;
let clock;
let renderedDay;
let checkinGoal = null;
const expandedRows = new Set();

function element(tag, className, label) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (label != null) node.textContent = label;
  return node;
}

function icon(name) {
  const svg = document.createElementNS(SVG, 'svg');
  const use = document.createElementNS(SVG, 'use');
  svg.setAttribute('aria-hidden', 'true');
  use.setAttribute('href', '#i-' + name);
  svg.append(use);
  return svg;
}

function button(className, label, iconName, action, focusKey = '') {
  const node = element('button', className, iconName ? null : label);
  node.type = 'button';
  if (iconName) {
    node.setAttribute('aria-label', label);
    node.append(icon(iconName));
  }
  if (focusKey) node.dataset.focus = focusKey;
  node.addEventListener('click', action);
  return node;
}

function announce(message) {
  $('announcement').textContent = message;
}

function storageMessage(message) {
  $('storage-message').textContent = message;
  $('storage-message').hidden = !message;
}

function loadLatest() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw === lastSaved) return false;
    const next = raw === null ? newState() : readBackup(raw);
    lastSaved = raw;
    readBlocked = false;
    state = next;
    storageMessage('');
    return true;
  } catch {
    readBlocked = true;
    storageMessage('Saved data could not be read. Changes will stay in this session until you import a valid backup.');
    return false;
  }
}

function save({ replace = false } = {}) {
  if (readBlocked && !replace) return false;
  try {
    const raw = JSON.stringify(state);
    localStorage.setItem(STORAGE_KEY, raw);
    lastSaved = raw;
    readBlocked = false;
    syncNotifications();
    storageMessage('');
    return true;
  } catch {
    storageMessage('Changes could not be saved on this device. Export a backup before closing Weekly.');
    return false;
  }
}

function synchronized(action) {
  const locks = navigator.locks;
  return locks ? locks.request(STORAGE_KEY, action) : Promise.resolve(action());
}

function change(edit, options) {
  return synchronized(() => {
    loadLatest();
    const today = TODAY();
    advance(state, today);
    const before = JSON.stringify(state);
    edit(state, today);
    const after = JSON.stringify(state);
    if (before !== after) undo = options?.replace ? null : { before, after };

    const saved = save(options);
    draw();
    scheduleClock();
    return saved;
  });
}

function syncClock() {
  return synchronized(() => {
    const reload = loadLatest();
    const today = TODAY();
    if (advance(state, today)) {
      save();
      draw();
    } else if (reload || renderedDay !== today) {
      draw();
    }
    syncNotifications();
    if (screen === 'today') renderReminders();
    scheduleClock();
  });
}

function scheduleClock() {
  clearTimeout(clock);
  const next = new Date();
  next.setHours(24, 0, 0, 40);
  clock = setTimeout(syncClock, Math.min(next - Date.now(), 60_000));
}

function emptyRow(tag, iconName, title, detail) {
  const row = element(tag, 'empty-row');
  const glyph = element('span', 'section-icon');
  glyph.append(icon(iconName));
  const copy = element('div');
  copy.append(element('strong', '', title), element('p', '', detail));
  row.append(glyph, copy);
  return row;
}

// A goal's facts, without the pace verdict: milestones, its optional number, and the time left.
function goalFacts(item, progress) {
  const facts = [];
  if (progress.total) facts.push(progress.done + ' of ' + progress.total + ' milestones');
  if (item.metric) facts.push(item.metric.count + ' / ' + item.metric.target + (item.metric.unit ? ' ' + item.metric.unit : ''));
  facts.push(timeLeft(progress.daysLeft));
  return facts;
}

function checkinLine(entry) {
  return displayDate(entry.day, { month: 'short', day: 'numeric', year: 'numeric' })
    + ' · ' + CHECKIN_LABELS[entry.status] + (entry.note ? ' · ' + entry.note : '');
}

function progressBar(item, progress) {
  const bar = element('progress', 'goal-bar');
  bar.max = 100;
  bar.value = Math.round(progress.fraction * 100);
  bar.dataset.status = progress.status;
  bar.setAttribute('aria-label', item.title + ' progress');
  return bar;
}

function renderGoal(item) {
  const today = TODAY();
  const progress = goalProgress(item, today);
  const due = checkinDue(item, today);
  const row = element('li', 'item-row goal-row' + (progress.status === 'complete' ? ' done' : ''));
  const copy = element('div', 'item-copy');
  const details = element('details');
  details.append(element('summary', 'item-name', item.title));
  if (item.vision) details.append(element('p', 'goal-vision', item.vision));
  for (const step of item.milestones || []) {
    const label = element('label', 'step-label');
    const check = element('input');
    check.type = 'checkbox';
    check.checked = step.done;
    check.addEventListener('change', () => change((current, day) => {
      const active = current.items.find(peer => peer.id === item.id);
      if (!active) return;
      toggleMilestone(active, step.title, check.checked, day);
      announce(step.title + (check.checked ? ' done.' : ' reopened.'));
    }));
    label.append(check, document.createTextNode(step.title));
    details.append(label);
  }
  const last = item.checkins?.at(-1);
  if (last) details.append(element('p', 'hint private-history', checkinLine(last)));
  const actions = element('div', 'goal-actions');
  actions.append(button('text-button', 'Check in', '', () => openCheckin(item.id), 'checkin-' + item.id));
  actions.append(button('text-button', item.metric ? 'Log progress and notes' : 'Notes', '', () => openLog(item.id)));
  details.append(actions);
  details.open = expandedRows.has(item.id);
  details.addEventListener('toggle', () => {
    if (!details.isConnected) return;
    if (details.open) expandedRows.add(item.id); else expandedRows.delete(item.id);
  });
  const facts = goalFacts(item, progress);
  facts.push(progress.label);
  if (paused(item, today)) facts.push('Paused');
  copy.append(details, element('p', 'item-meta', facts.join(' · ')), progressBar(item, progress));
  // The prompt sits under the bar so a long title never has to share its line with a control.
  if (due) {
    const prompt = element('div', 'goal-due');
    prompt.append(element('span', 'item-meta', 'Check-in due'),
      button('secondary goal-checkin', 'Check in', '', () => openCheckin(item.id), 'checkin-' + item.id));
    copy.append(prompt);
  }
  row.append(copy);
  row.append(button('icon-button edit-button', 'Edit ' + item.title, 'edit', () => openEditor('goal', item.id), 'edit-' + item.id));
  return row;
}

function renderItem(item) {
  if (item.type === 'goal') return renderGoal(item);
  const row = element('li', 'item-row' + (item.checked ? ' done' : ''));
  const copy = element('div', 'item-copy');

  let meta = '';
  if (item.type === 'task' || item.type === 'checklist') {
    meta = item.type === 'checklist' ? '' : item.recurring ? 'Recurring weekly' : 'One-off';
    const check = button('icon-button check-button', 'Mark ' + item.title + (item.checked ? ' incomplete' : ' complete'),
      '', () => change(current => {
        const active = current.items.find(candidate => candidate.id === item.id);
        if (!active) return;
        active.checked = !active.checked;
        for (const step of active.steps || []) step.done = active.checked;
        announce(active.title + (active.checked ? ' complete.' : ' unchecked.'));
      }), 'check-' + item.id);
    check.textContent = '';
    const circle = element('span', 'circle');
    if (item.checked) circle.append(icon('check'));
    check.append(circle);
    check.setAttribute('aria-pressed', String(item.checked));
    check.setAttribute('aria-label', item.title);
    row.append(check);
  } else if (item.type === 'timer') {
    meta = (item.timerMode === 'maximum' ? 'Time limit · At most ' : 'Time goal · At least ') + item.duration / 60000 + ' min';
  } else if (item.type === 'since') {
    meta = 'Since ' + displayDate(item.start, { month: 'short', day: 'numeric', year: 'numeric' });
  } else if (item.type === 'maximum') {
    meta = 'At most · ' + (item.count > item.target ? 'Exceeded' : item.count === item.target ? 'At limit' : 'Within limit');
  } else {
    meta = 'At least' + (meets(item) ? ' · Met' : '');
  }
  if (paused(item, TODAY())) meta += ' · Paused';
  if (item.due) meta += (meta ? ' · ' : '') + 'Due ' + displayDate(item.due, { month: 'short', day: 'numeric' });
  if (item.type === 'since') meta += ' · Best ' + streakBest(item) + ' days';
  if (item.steps?.length) meta += (meta ? ' · ' : '') + item.steps.filter(step => step.done).length + '/' + item.steps.length + ' subtasks';
  const details = element('details');
  const summary = element('summary', 'item-name', item.title);
  details.append(summary);
  for (const [index, step] of (item.steps || []).entries()) {
    const label = element('label', 'step-label');
    const check = element('input');
    check.type = 'checkbox';
    check.checked = step.done;
    check.addEventListener('change', () => change(current => {
      const active = current.items.find(peer => peer.id === item.id);
      if (active?.steps?.[index]?.title !== step.title) return;
      active.steps[index].done = check.checked;
      active.checked = active.steps.every(child => child.done);
    }));
    label.append(check, document.createTextNode(step.title));
    details.append(label);
  }
  details.append(button('text-button', 'Check-ins and notes', '', () => openLog(item.id)));
  details.open = expandedRows.has(item.id);
  details.addEventListener('toggle', () => {
    if (!details.isConnected) return;
    if (details.open) expandedRows.add(item.id); else expandedRows.delete(item.id);
  });
  copy.append(details);
  if (meta) copy.append(element('p', 'item-meta', meta));
  row.append(copy);
  if (item.type === 'since') {
    const days = daysSince(item.start);
    row.append(element('strong', 'days-elapsed', days + (days === 1 ? ' day' : ' days')));
    const restart = button('text-button', 'Restart', '', () => {
      if (!window.confirm('Restart “' + item.title + '” from today?')) return;
      change((current, today) => {
        const active = current.items.find(candidate => candidate.id === item.id);
        if (active) restartOn(active, today, today);
        announce('Day counter restarted.');
      });
    }, 'restart-' + item.id);
    restart.setAttribute('aria-label', 'Restart ' + item.title);
    row.append(restart);
  } else if (item.type === 'timer') {
    row.classList.add('timer-row');
    row.append(timerControls(item));
  } else if (item.type !== 'task' && item.type !== 'checklist') {
    const status = item.type === 'maximum'
      ? (item.count > item.target ? 'exceeded' : item.count === item.target ? 'limit' : 'safe')
      : (meets(item) ? 'safe' : '');
    const value = item.count + '/' + item.target + (item.type !== 'maximum' && item.count === item.target ? '+' : '');
    const stepper = element('div', 'stepper');
    const decrement = button('icon-button', 'Decrease ' + item.title, 'minus', () => tally(item.id, -1), 'minus-' + item.id);
    const increment = button('icon-button', 'Increase ' + item.title, 'plus', () => tally(item.id, 1), 'plus-' + item.id);
    decrement.setAttribute('aria-disabled', String(item.count === 0));
    increment.setAttribute('aria-disabled', String(item.count === MAX_COUNT));
    stepper.append(decrement, element('span', 'tally status-' + status, value), increment);
    row.append(stepper);
  }
  row.append(button('icon-button edit-button', 'Edit ' + item.title, 'edit', () => openEditor(item.type, item.id), 'edit-' + item.id));
  return row;
}

function tally(id, delta) {
  change(current => {
    const item = current.items.find(candidate => candidate.id === id);
    if (!item || item.type === 'task' || !validCount(item.count + delta)) return;
    try {
      logActivity(current, id, TODAY(), delta);
      const updated = current.items.find(peer => peer.id === id);
      announce(updated.title + ', ' + updated.count + ' of ' + updated.target + '.');
    } catch (error) { window.alert(error.message); }
  });
}

function renderList(id, items, placeholder) {
  const list = $(id);
  const section = list.closest('#week-panel .item-section');
  if (section) section.hidden = !items.length;
  list.replaceChildren(...(items.length ? items.map(renderItem) : section ? [] : [emptyRow('li', ...placeholder)]));
}

function renderWeek() {
  const score = weeklyScore(state);
  $('week-heading').textContent = weekLabel(state.week);
  $('week-start').hidden = state.items.length > 0;
  $('score-line').hidden = !score.total;
  const days = Array.from({length:7}, (_, index) => {
    const day = shiftDay(state.week, index);
    const cell = button('week-day', '', '', () => {
      calendarDay = day;
      calendarMode = 'week';
      setScreen('calendar');
      $('calendar-tab').focus({preventScroll:true});
    });
    cell.setAttribute('aria-label', 'View ' + displayDate(day,{weekday:'long',month:'long',day:'numeric'}));
    if (day === TODAY()) cell.setAttribute('aria-current','date');
    cell.append(element('span','weekday-name',displayDate(day,{weekday:'short'})),
      element('strong','weekday-number',displayDate(day,{day:'numeric'})));
    return cell;
  });
  $('week-days').replaceChildren(...days);
  $('week-count').textContent = score.total
    ? score.met + ' of ' + score.total + ' check-ins met'
    : 'Add an item to start tracking.';
  $('week-percent').textContent = score.percentage === null ? '—' : score.percentage + '%';
  $('week-progress').value = score.percentage ?? 0;
  $('banner').hidden = !state.banner;
  if (state.banner) {
    $('banner-copy').textContent = state.banner.simulated
      ? 'Week simulation saved at ' + state.banner.percentage + '%.'
      : weekLabel(state.banner.week) + ' finished at ' + state.banner.percentage + '%.';
  }
  renderList('timer-list', state.items.filter(item => item.type === 'timer'), ['calendar', 'No timers yet', 'Set a time goal for reading or a time limit for an activity.']);
  renderList('since-list', state.items.filter(item => item.type === 'since'),
    ['calendar', 'No day counters yet', 'Choose a starting date for something like no smoking or no contact.']);
  renderList('checklist-list', state.items.filter(item => item.type === 'checklist'),
    ['check', 'No checklist tasks yet', 'Check off tasks at your own pace.']);
  renderList('task-list', state.items.filter(item => item.type === 'task'),
    ['check', 'No tasks yet', 'Add a one-off task or something you do every week.']);
  renderList('habit-list', state.items.filter(item => item.type === 'minimum' || item.type === 'maximum'),
    ['habit', 'No habits or limits yet', 'Track how often you want to do something or set a limit.']);
  renderList('goal-list', state.items.filter(item => item.type === 'goal'),
    ['target', 'No goals yet', 'Name something long-term. A year from now, what do you want to be true?']);
}

const COACH_CARDS = 3;

// Run one coach action, re-deriving the plan first so a stale card can never change anything.
function applyCard(card) {
  if (card.action.type === 'open-checkin') return openCheckin(card.action.id);
  if (card.action.type === 'open-editor') return openEditor('goal', card.action.id);
  const confirmation = CONFIRM_ACTIONS[card.action.type];
  if (confirmation && !window.confirm(confirmation)) return;
  return change((current, today) => {
    const live = coachPlan(current, today).find(candidate => candidate.key === card.key
      && JSON.stringify(candidate.action) === JSON.stringify(card.action));
    if (!live) return announce('That note no longer applies.');
    try { announce(applyCoachAction(current, live.action, today)); }
    catch (error) { window.alert(error.message); }
  });
}

function renderCoach() {
  const input = coachInput(state, TODAY());
  const signature = JSON.stringify(input);
  const local = localAdvice(input);
  const advice = state.settings.cloud && cloudAdvice?.signature === signature ? cloudAdvice.advice : local;
  const reasons = new Map((advice.notes || []).map(note => [note.key, note.reason]));
  const plan = coachPlan(state, TODAY());
  const suggestions = advice.suggestions.filter(validSuggestion)
    .filter(suggestion => !state.items.some(item => item.title.toLowerCase() === suggestion.title.trim().toLowerCase()));

  // One rotating window over everything the coach has to say, so Refresh always moves on.
  const pool = [...plan.map(card => ({ card })), ...suggestions.map(suggestion => ({ suggestion }))];
  const shown = pool.length
    ? Array.from({ length: Math.min(COACH_CARDS, pool.length) }, (_, index) => pool[(coachOffset + index) % pool.length])
    : [];

  const source = refreshing ? 'Refreshing…' : advice.source === 'cloud' ? 'Online coaching' : 'On-device coaching';
  $('coach-source').textContent = pool.length > shown.length
    ? source + ' · ' + shown.length + ' of ' + pool.length : source;
  $('coach-toggle').setAttribute('aria-expanded', String(state.settings.coachOpen));
  $('coach-body').hidden = !state.settings.coachOpen;
  $('refresh-coach').disabled = refreshing;

  const notes = [element('p', 'reflection', advice.reflection)];
  for (const entry of shown) {
    if (entry.card) {
      const card = entry.card;
      const action = button('text-button', card.label, '', () => applyCard(card), 'coach-' + card.key);
      action.setAttribute('aria-label', card.label + ' · ' + card.title);
      notes.push(adviceRow(card.title, reasons.get(card.key) || card.reason, action));
    } else {
      const suggestion = entry.suggestion;
      const action = button('text-button', 'Add', '', () => change((current, today) => {
        if (current.items.length >= MAX_ITEMS) return announce('Your list is full.');
        if (current.items.some(item => item.title.toLowerCase() === suggestion.title.trim().toLowerCase())) return;
        current.items.push(makeItem(suggestion, today));
        announce(suggestion.title + ' added.');
      }), 'suggest-' + suggestion.title);
      action.setAttribute('aria-label', 'Add ' + suggestion.title);
      notes.push(adviceRow(suggestion.title, suggestion.reason, action));
    }
  }
  if (!shown.length) {
    notes.push(element('p', 'hint', 'Nothing to change right now. Finish a week and the coach will have more to work with.'));
  }
  $('coach-advice').replaceChildren(...notes);
}

function adviceRow(title, detail, action) {
  const row = element('div', 'coach-advice');
  const copy = element('div');
  copy.append(element('strong', '', title), element('p', '', detail));
  row.append(copy, action);
  return row;
}

async function refreshCoach() {
  if (refreshing) return;
  refreshing = true;
  coachOffset += COACH_CARDS;
  await change(current => { current.settings.coachOpen = true; });
  const input = coachInput(state, TODAY());
  const signature = JSON.stringify(input);
  cloudAdvice = null;
  if (!state.settings.cloud || !navigator.onLine || (!input.items.length && !input.plan.length)) {
    refreshing = false;
    renderCoach();
    announce('On-device coach notes refreshed.');
    return;
  }
  renderCoach();
  try {
    const response = await fetch('/api/coach', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: signature,
      signal: AbortSignal.timeout(11_000)
    });
    if (response.ok) {
      const advice = await response.json();
      if (advice.source === 'cloud' && Array.isArray(advice.suggestions)) {
        cloudAdvice = { signature, advice };
      }
    }
  } catch {
    // Local notes already cover timeouts, offline access, and static-only hosting.
  } finally {
    refreshing = false;
    renderCoach();
    announce('Coach notes refreshed.');
  }
}

function chartNode(tag, attributes, content) {
  const node = document.createElementNS(SVG, tag);
  Object.entries(attributes).forEach(([key, value]) => node.setAttribute(key, value));
  if (content != null) node.textContent = content;
  return node;
}

function consistencyChart(weeks, history) {
  const weeksWithData = weeks.filter(week => history.get(week)?.percentage != null);
  if (!weeksWithData.length) {
    return element('p', 'chart-note', 'Finish a week to see your consistency here.');
  }

  const graphic = chartNode('svg', { viewBox: '0 0 640 204', class: 'chart-svg', role: 'img', 'aria-labelledby': 'chart-description' });
  const summary = weeksWithData.map(week => weekLabel(week) + ', ' + history.get(week).percentage + '%');
  graphic.append(chartNode('title', { id: 'chart-description' }, 'Weekly consistency. ' + summary.join('; ')));
  for (const value of [100, 50, 0]) {
    const y = 153 - value * 1.29;
    graphic.append(chartNode('line', { x1: 58, x2: 635, y1: y, y2: y, class: 'chart-grid' }));
    graphic.append(chartNode('text', { x: 50, y: y + 5, 'text-anchor': 'end', class: 'chart-label' }, value + '%'));
  }
  weeks.forEach((week, index) => {
    const percent = history.get(week)?.percentage;
    const x = 57 + index * 48;
    const height = percent == null ? 2 : Math.max(percent * 1.29, 3);
    const bar = chartNode('rect', { x: x + 9, y: 153 - height, width: 29, height, rx: 3, class: percent == null ? 'chart-gap' : 'chart-bar' });
    bar.append(chartNode('title', {}, weekLabel(week) + (percent == null ? ' · No record' : ' · ' + percent + '%')));
    graphic.append(bar);
    if ([0, 3, 7, 11].includes(index)) {
      const label = displayDate(week, { month: 'short', day: 'numeric' });
      graphic.append(chartNode('text', { x: x + 23, y: 185, 'text-anchor': 'middle', class: 'chart-label' }, label));
    }
  });
  return graphic;
}

function renderProgress() {
  const weeks = Array.from({ length: 12 }, (_, index) => shiftDay(state.week, (index - 12) * 7));
  const history = new Map(state.history.filter(entry => !entry.simulated).map(entry => [entry.week, entry]));
  $('chart').replaceChildren(consistencyChart(weeks, history));

  const streaks = new Map();
  for (const week of weeks) {
    for (const item of history.get(week)?.habits ?? []) {
      if (item.type !== 'goal') streaks.set(item.id, item.title);
    }
  }
  for (const item of state.items) {
    if (item.type === 'minimum' || item.type === 'maximum') streaks.set(item.id, item.title);
  }
  $('streak-legend').hidden = !streaks.size;
  const rows = Array.from(streaks, ([id, title]) => {
    const row = element('div', 'streak-row');
    const dots = element('div', 'dots');
    for (const week of weeks) {
      const record = history.get(week)?.habits.find(item => item.id === id);
      const dot = element('span', 'dot' + (record ? (record.met ? ' met' : ' missed') : ''));
      const label = weekLabel(week) + ' · ' + (record ? (record.met ? 'Met' : 'Missed') : 'No record');
      dot.title = label;
      dot.setAttribute('role', 'img');
      dot.setAttribute('aria-label', label);
      dots.append(dot);
    }
    row.append(element('p', 'item-name', title), dots);
    return row;
  });
  $('streaks').replaceChildren(...(rows.length ? rows : [
    emptyRow('div', 'habit', 'No habits or limits yet', 'Add a habit or limit to start tracking its weekly streak.')
  ]));

  const today = TODAY();
  const goals = state.items.filter(item => item.type === 'goal');
  const summaries = goals.map(item => {
    const progress = goalProgress(item, today);
    const row = element('div', 'goal-summary');
    const head = element('div', 'goal-summary-head');
    head.append(element('p', 'item-name', item.title),
      element('span', 'goal-chip status-' + progress.status, progress.label));
    row.append(head);
    if (item.vision) row.append(element('p', 'goal-vision', item.vision));
    row.append(progressBar(item, progress));
    const facts = goalFacts(item, progress);
    facts.push('Target ' + displayDate(item.horizon, { month: 'short', day: 'numeric', year: 'numeric' }));
    if (paused(item, today)) facts.push('Paused');
    row.append(element('p', 'item-meta', facts.join(' · ')));
    const due = checkinDue(item, today);
    const next = nextCheckin(item);
    if (due) {
      const prompt = element('p', 'item-meta goal-due');
      prompt.append(document.createTextNode('Check-in due · '),
        button('text-button', 'Check in', '', () => openCheckin(item.id), 'checkin-' + item.id));
      row.append(prompt);
    } else if (next) {
      row.append(element('p', 'item-meta', 'Next check-in ' + displayDate(next, { month: 'short', day: 'numeric' })));
    }
    const last = item.checkins?.at(-1);
    if (last) row.append(element('p', 'item-meta', checkinLine(last)));
    return row;
  });
  $('goal-progress').replaceChildren(...(summaries.length ? summaries : [
    emptyRow('div', 'target', 'No goals yet', 'Add a long-term goal to see its pace and check-ins here.')
  ]));
}

function openCheckin(id) {
  const item = state.items.find(peer => peer.id === id);
  if (!item || item.type !== 'goal') return;
  checkinGoal = id;
  const progress = goalProgress(item, TODAY());
  $('checkin-title').textContent = item.title;
  $('checkin-detail').textContent = [...goalFacts(item, progress), progress.label].join(' · ');
  $('checkin-note').value = '';
  $('checkin-error').textContent = '';
  const previous = item.checkins?.at(-1)?.status || 'on-track';
  for (const option of $('checkin-status-options').querySelectorAll('input')) option.checked = option.value === previous;
  $('checkin-history').replaceChildren(...[...(item.checkins || [])].reverse().slice(0, 8)
    .map(entry => element('p', 'hint private-history', checkinLine(entry))));
  $('checkin-dialog').showModal();
}

function draw() {
  const focusKey = document.activeElement?.dataset?.focus;
  $('undo-strip').hidden = !undo || undo.after !== JSON.stringify(state);
  $('calendar-panel').hidden = screen !== 'calendar';
  $('calendar-tab').setAttribute('aria-pressed', String(screen === 'calendar'));
  if (settingsDialog.open) drawArchive();
  const panel = $(screen + '-panel');
  $('today-panel').hidden = screen !== 'today';
  $('today-tab').setAttribute('aria-pressed', String(screen === 'today'));
  $('week-panel').hidden = screen !== 'week';
  $('progress-panel').hidden = screen !== 'progress';
  $('week-tab').setAttribute('aria-pressed', String(screen === 'week'));
  $('progress-tab').setAttribute('aria-pressed', String(screen === 'progress'));
  $('cloud-toggle').checked = state.settings.cloud;
  $('simulate-week').disabled = !state.items.some(item => !standalone(item));
  renderedDay = TODAY();
  if (screen === 'week') {
    renderWeek();
    renderCoach();
  } else if (screen === 'today') {
    $('today-date').textContent = displayDate(TODAY(), { weekday: 'long', month: 'short', day: 'numeric' });
    renderList('today-list', todayItems(state, TODAY()), ['calendar', 'Nothing scheduled today', 'Add a due date, set a goal target date, or pin an item here.']);
    renderReminders();
  } else if (screen === 'calendar') {
    drawCalendar();
  } else {
    renderProgress();
  }
  if (focusKey && !itemDialog.open && !settingsDialog.open) {
    const replacement = Array.from(panel.querySelectorAll('[data-focus]')).find(node => node.dataset.focus === focusKey);
    (replacement ?? (screen === 'today' ? $('today-log') : $('add-item'))).focus({ preventScroll: true });
  }
}

function setScreen(next) {
  screen = next;
  syncClock();
  draw();
}

function updateFields() {
  const type = fields.type.value;
  const isTask = type === 'task';
  const noTally = ['timer', 'task', 'since', 'checklist', 'goal'].includes(type);
  $('start-field').hidden = type !== 'since';
  fields.start.disabled = type !== 'since';
  fields.start.required = type === 'since';
  fields.title.placeholder = type === 'since' ? 'e.g. No contact' : 'e.g. Call the dentist';
  const isGoal = type === 'goal';
  $('due-field').hidden = !['checklist','timer'].includes(type);
  $('pause-field').hidden = !isGoal;
  fields.resumeOn.disabled = !isGoal;
  if (type === 'timer' && !openedItem && !fields.due.value) fields.due.value = TODAY();
  $('timer-mode-field').hidden = type !== 'timer';
  $('duration-field').hidden = type !== 'timer';
  fields.minutes.disabled = type !== 'timer';
  fields.minutes.required = type === 'timer';
  $('steps-field').hidden = !['task','checklist'].includes(type);
  fields.start.disabled ||= Boolean(openedItem && state.items.find(item => item.id === openedItem)?.previousStarts?.length);
  $('repeat-field').hidden = !isTask;
  $('target-field').hidden = noTally;
  $('count-field').hidden = noTally || !openedItem;
  for (const name of ['vision', 'horizon', 'milestones', 'metric', 'review', 'unit']) $(name + '-field').hidden = !isGoal;
  fields.horizon.disabled = !isGoal;
  fields.horizon.required = isGoal;
  fields.target.disabled = noTally;
  fields.count.disabled = noTally || !openedItem;
  fields.count.required = !fields.count.disabled;
  fields.target.required = !noTally;
  fields.target.min = type === 'maximum' ? '0' : '1';
  if (!noTally && Number(fields.target.value) < Number(fields.target.min)) fields.target.value = fields.target.min;
  $('target-label').textContent = type === 'maximum' ? 'Weekly limit' : 'Target';
  $('type-hint').textContent = {
    timer: 'Start when the activity begins. Locking your iPhone or switching apps keeps time counting. Pause stops counting. Reset clears the time logged.',
    since: 'The starting date counts as day zero. The counter goes up each midnight.',
    checklist: 'Checklist tasks stay here until you delete them.',
    task: 'Completed one-offs are archived on Monday. Unfinished one-offs carry forward.',
    minimum: 'A weekly habit is met when you reach or pass the target.',
    maximum: 'The limit counts as met at or below the target.',
    goal: 'A long-term outcome, not a weekly tally. Write what done looks like, pick a target date, and break it into milestones you can check off.'
  }[type];
}

function openEditor(type = 'task', id = null) {
  const item = state.items.find(candidate => candidate.id === id);
  if (id && !item) return;
  openedItem = item?.id ?? null;
  itemForm.reset();
  $('item-heading').textContent = item ? 'Edit item' : 'Add item';
  $('save-item').textContent = item ? 'Save changes' : 'Add item';
  $('delete-item').hidden = !item;
  $('item-error').hidden = true;
  fields.type.value = item?.type ?? type;
  fields.type.disabled = Boolean(item);
  fields.title.value = item?.title ?? '';
  fields.start.max = TODAY();
  fields.start.value = item?.start ?? fields.start.max;
  fields.repeat.value = item?.recurring ? 'weekly' : 'once';
  fields.target.value = item?.target ?? 1;
  fields.count.value = item?.count ?? 0;
  fields.count.dataset.initial = fields.count.value;
  $('save-item').disabled = false;
  fields.vision.value = item?.vision ?? '';
  fields.horizon.value = item?.horizon ?? endOfYear(TODAY());
  fields.horizon.min = item?.started ?? TODAY();
  fields.review.value = item?.review ?? 'monthly';
  fields.milestones.value = (item?.milestones || []).map(step => step.title).join('\n');
  fields.metricTarget.value = item?.metric?.target ?? '';
  fields.unit.value = item?.metric?.unit ?? '';
  fields.pin.checked = Boolean(item?.pinned);
  fields.due.value = item?.due || (type === 'timer' && !item ? TODAY() : '');
  fields.minutes.value = item?.duration ? item.duration / 60000 : 60;
  fields.timerMode.value = item?.timerMode || 'minimum';
  fields.resumeOn.min = TODAY();
  fields.resumeOn.value = item?.pauses?.find(range => range.from <= TODAY() && range.until > TODAY())?.until || '';
  fields.resumeOn.dataset.initial = fields.resumeOn.value;
  $('archive-item').hidden = !item;
  fields.steps.value = (item?.steps || []).map(step => step.title).join('\n');
  fields.remindTime.value = item?.reminder?.time || '';
  fields.remindDay.value = item?.reminder?.weekday ?? -1;
  $('calendar-export').hidden = !item?.reminder;
  $('item-options').open = false;
  updateFields();
  itemDialog.showModal();
}

itemForm.addEventListener('submit', async event => {
  event.preventDefault();
  const title = fields.title.value.trim();
  if (!title) {
    $('item-error').textContent = 'Enter an item title.';
    $('item-error').hidden = false;
    fields.title.focus();
    return;
  }
  const target = Number(fields.target.value);
  const type = fields.type.value;
  const id = openedItem;
  const count = fields.count.value !== fields.count.dataset.initial ? Number(fields.count.value) : null;
  $('save-item').disabled = true;
  const milestones = fields.milestones.value.split('\n').map(line => line.trim()).filter(Boolean);
  const formItem = { title, type, target, timerMode: fields.timerMode.value, minutes: Number(fields.minutes.value),
    start: fields.start.value, recurring: fields.repeat.value === 'weekly', vision: fields.vision.value,
    horizon: fields.horizon.value, review: fields.review.value, milestones,
    metricTarget: fields.metricTarget.value, unit: fields.unit.value.trim() };
  const lines = fields.steps.value.split('\n').map(line => line.trim()).filter(Boolean);
  const reject = message => {
    $('item-error').textContent = message;
    $('item-error').hidden = false;
    $('save-item').disabled = false;
  };
  if (['checklist','task'].includes(type) && lines.some(line => line.length > 90)) {
    return reject('Keep each subtask under 91 characters.');
  }
  if (type === 'goal') {
    if (!formItem.horizon) return reject('Choose a target date for this goal.');
    if (!id && formItem.horizon < TODAY()) return reject('Choose a target date today or later.');
    if (milestones.length > 20) return reject('Keep a goal to 20 milestones or fewer.');
    if (milestones.some(line => line.length > 90)) return reject('Keep each milestone under 91 characters.');
  }
  let error = '';
  await change((current, today) => {
    let item = current.items.find(candidate => candidate.id === id);
    if (id) {
      if (!item) {
        error = 'This item was already removed or archived.';
        return;
      }
      item.title = title;
      if (item.type === 'task') item.recurring = formItem.recurring;
      else if (item.type === 'since') { if (!item.previousStarts?.length) item.start = formItem.start; }
      else if (item.type === 'goal') {
        item.vision = formItem.vision.trim().slice(0, GOAL_TEXT);
        if (formItem.horizon >= item.started) item.horizon = formItem.horizon;
        item.review = formItem.review;
        item.milestones = milestoneList(formItem.milestones, item.milestones);
        const reach = Number(formItem.metricTarget);
        item.metric = validCount(reach, 1)
          ? { unit: formItem.unit.slice(0, 24), target: reach, count: Math.min(item.metric?.count ?? 0, MAX_COUNT) }
          : null;
      }
      else if (!standalone(item)) {
        item.target = target;
        if (count !== null) item.count = count;
      }
    } else {
      if (current.items.length >= MAX_ITEMS) {
        error = 'The list is full. Remove an item before adding another.';
        return;
      }
      item = makeItem(formItem, today);
      current.items.push(item);
    }
    item.pinned = fields.pin.checked;
    if (item.type === 'timer') configureTimer(item, formItem.timerMode, formItem.minutes);
    if (item.type === 'goal' && fields.resumeOn.value !== fields.resumeOn.dataset.initial) pauseUntil(item, today, fields.resumeOn.value);
    if (item.type === 'checklist' || item.type === 'timer') item.due = fields.due.value;
    if (['task','checklist'].includes(item.type)) {
      const old = [...(item.steps || [])];
      item.steps = lines.map(title => {
        const index = old.findIndex(step => step.title === title);
        return index < 0 ? { title, done: false } : old.splice(index, 1)[0];
      });
      if (item.steps.length) item.checked = item.steps.every(step => step.done);
    }
    item.reminder = fields.remindTime.value ? { time: fields.remindTime.value, weekday: Number(fields.remindDay.value) } : null;
  });
  $('save-item').disabled = false;
  if (error) {
    $('item-error').textContent = error;
    $('item-error').hidden = false;
    return;
  }
  itemDialog.close();
  const focus = id && document.querySelector('[data-focus="edit-' + id + '"]');
  (focus || (screen === 'today' ? $('today-log') : $('add-item'))).focus();
  announce(id ? 'Item updated.' : 'Item added.');
});

fields.type.addEventListener('change', updateFields);
$('delete-item').addEventListener('click', async () => {
  const id = openedItem;
  if (!window.confirm('Delete this item? Finished weeks will stay in your history.')) return;
  await change((current, today) => {
    const item = current.items.find(candidate => candidate.id === id);
    if (item) removeItem(current, item, today);
  });
  itemDialog.close();
  $('add-item').focus();
  announce('Item deleted.');
});

function settingsMessage(message) {
  $('settings-message').textContent = message;
  $('settings-message').hidden = !message;
}

$('week-tab').addEventListener('click', () => setScreen('week'));
$('progress-tab').addEventListener('click', () => setScreen('progress'));
$('add-item').addEventListener('click', () => openEditor());
document.querySelectorAll('[data-add]').forEach(control => {
  control.addEventListener('click', () => openEditor(control.dataset.add));
});
document.querySelectorAll('[data-close]').forEach(control => {
  control.addEventListener('click', () => control.closest('dialog').close());
});
$('dismiss-banner').addEventListener('click', async () => {
  await change(current => { current.banner = null; });
  $('coach-toggle').focus();
});
$('coach-toggle').addEventListener('click', () => change(current => {
  current.settings.coachOpen = !current.settings.coachOpen;
}));
$('refresh-coach').addEventListener('click', refreshCoach);
$('settings-button').addEventListener('click', () => {
  settingsMessage('');
  drawArchive();
  drawPushSettings();
  settingsDialog.showModal();
});
$('cloud-toggle').addEventListener('change', event => {
  const enabled = event.target.checked;
  cloudAdvice = null;
  change(current => { current.settings.cloud = enabled; });
});
$('simulate-week').addEventListener('click', async () => {
  if (!window.confirm('Save a practice snapshot and reset weekly tallies and tasks now?')) return;
  await change((current, today) => {
    simulateWeek(current, today);
    current.settings.coachOpen = true;
  });
  settingsDialog.close();
  setScreen('week');
  announce('Week simulation saved.');
});

$('export-backup').addEventListener('click', async () => {
  await syncClock();
  const file = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(file);
  const link = element('a');
  link.href = url;
  link.download = 'weekly-backup-' + TODAY() + '.json';
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  settingsMessage('Backup exported.');
});
$('import-backup').addEventListener('click', () => $('backup-file').click());
$('backup-file').addEventListener('change', async event => {
  const file = event.target.files[0];
  event.target.value = '';
  if (!file) return;
  let imported;
  try {
    imported = readBackup(await file.text());
  } catch {
    settingsMessage('This file is not a valid Weekly backup.');
    return;
  }
  if (!window.confirm('Replace your current items, history, and settings with this backup?')) return;
  const saved = await change(() => {
    state = imported;
    cloudAdvice = null;
    advance(state);
  }, { replace: true });
  settingsMessage(saved ? 'Backup restored.' : 'Backup opened for this session. This device could not save it.');
});

document.addEventListener('visibilitychange', () => {
  if (!document.hidden) syncClock();
});
window.addEventListener('pageshow', syncClock);
window.addEventListener('storage', event => {
  if (event.key === STORAGE_KEY || event.key === null) syncClock();
});
initPlanner();
initNotifications(() => state);
draw();
syncClock().then(() => {
  const query = new URLSearchParams(location.search);
  const alertItem = query.get('notification');
  if (alertItem) {
    setScreen('today');
    const item = state.items.find(peer => peer.id === alertItem);
    if (item) openEditor(item.type,item.id);
    history.replaceState(null,'','/');
  }
  const action = query.get('action');
  if (action === 'add-task') openEditor('checklist');
  if (action === 'log') { setScreen('today'); openLog(); }
  if (action) history.replaceState(null, '', '/');
});
if ('serviceWorker' in navigator) {
  // When an updated worker takes over an already-controlled page, reload once to pick up the new shell.
  const hadController = Boolean(navigator.serviceWorker.controller);
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (hadController) location.reload(); });
  navigator.serviceWorker.register('/sw.js').catch(() => {
    // The tracker remains usable online if the browser cannot install the worker.
  });
}

function renderReminders() {
  const now = new Date();
  const time = now.toTimeString().slice(0, 5);
  const reminders = state.items.filter(item => !paused(item, TODAY()) && reminderToday(item, TODAY())).sort((a, b) => a.reminder.time.localeCompare(b.reminder.time));
  const rows = reminders.map(item => {
    const row = element('li', 'item-row');
    const copy = element('div','item-copy');
    copy.append(element('p','item-name',item.title), element('p','item-meta',item.reminder.time + (time >= item.reminder.time ? ' · Due' : ' · Upcoming')));
    row.append(copy, button('text-button', 'Open', '', () => openLog(item.id)));
    return row;
  });
  $('reminder-list').replaceChildren(...(rows.length ? rows : [emptyRow('li','calendar','No reminders today','Set a reminder in an item’s planning options.')]));
}

function logFields() {
  const item = state.items.find(peer => peer.id === $('log-item').value);
  const tally = item && (['minimum','maximum'].includes(item.type) || (item.type === 'goal' && item.metric));
  $('log-amount-field').hidden = !tally;
  $('log-restart-field').hidden = item?.type !== 'since';
  $('log-save').disabled = !item;
  $('log-history').replaceChildren();
  if (!item) return;
  const history = item.type === 'since' ? [...(item.previousStarts || []), item.start] : [];
  if (history.length) {
    $('log-history').append(element('h3','','Streak history'));
    for (const [index, start] of history.entries()) {
      const end = history[index + 1];
      $('log-history').append(element('p','hint private-history',start + ' – ' + (end || 'today') + ' · ' + daysSince(start, end || TODAY()) + ' days'));
    }
  }
  if (item.notes?.length) {
    $('log-history').append(element('h3','','Private notes'));
    for (const note of [...item.notes].sort((a,b) => b.day.localeCompare(a.day))) {
      $('log-history').append(element('p','hint private-history',note.day + ' · ' + note.text));
    }
  }
}

function openLog(id) {
  const available = state.items;
  $('log-item').replaceChildren(...available.map(item => new Option(item.title, item.id)));
  if (id) $('log-item').value = id;
  $('log-day').max = TODAY();
  $('log-day').value = TODAY();
  $('log-note').value = '';
  $('log-amount').value = 1;
  $('log-restart').checked = false;
  $('log-error').textContent = available.length ? '' : 'Add an item first to log progress.';
  logFields();
  $('log-dialog').showModal();
}

function initPlanner() {
  initCalendarAndTimers();
  function showGuide() {
    const question = $('guide-search').value;
    const results = findGuide(question).map(([title, , instructions], index) => {
      const topic = element('details');
      topic.open = Boolean(question.trim()) && index === 0;
      topic.append(element('summary', '', title), element('p', 'hint', instructions));
      return topic;
    });
    $('guide-results').replaceChildren(...(results.length ? results : [element('p', 'hint', 'No matching topic. Clear the search to browse all instructions.')]));
  }
  $('guide-search').addEventListener('input', showGuide);
  showGuide();
  $('today-tab').addEventListener('click', () => setScreen('today'));
  $('today-log').addEventListener('click', () => openLog());
  $('log-item').addEventListener('change', logFields);
  $('log-form').addEventListener('submit', async event => {
    event.preventDefault();
    let error = '';
    $('log-save').disabled = true;
    await change((current, today) => {
      try {
        const amount = !$('log-amount-field').hidden ? Number($('log-amount').value)
          : Number(!$('log-restart-field').hidden && $('log-restart').checked);
        if (!amount && !$('log-note').value.trim()) throw new Error('Enter a change or write a note.');
        logActivity(current, $('log-item').value, $('log-day').value, amount, $('log-note').value, today);
      } catch (exception) { error = exception.message; }
    });
    $('log-save').disabled = false;
    if (error) $('log-error').textContent = error;
    else { $('log-dialog').close(); announce('Check-in saved.'); }
  });
  $('checkin-form').addEventListener('submit', async event => {
    event.preventDefault();
    const id = checkinGoal;
    const status = $('checkin-status-options').querySelector('input:checked')?.value;
    let error = '';
    $('checkin-save').disabled = true;
    await change((current, today) => {
      try { addCheckin(current, id, status, $('checkin-note').value, today); }
      catch (exception) { error = exception.message; }
    });
    $('checkin-save').disabled = false;
    if (error) $('checkin-error').textContent = error;
    else { $('checkin-dialog').close(); announce('Check-in saved.'); }
  });
  $('calendar-export').addEventListener('click', () => {
    const item = state.items.find(peer => peer.id === openedItem);
    if (!item?.reminder) return;
    const blob = new Blob([calendarFile(item)], { type: 'text/calendar;charset=utf-8' });
    const link = element('a');
    link.href = URL.createObjectURL(blob);
    link.download = 'weekly-reminder.ics';
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 60000);
  });
}

function clockText(milliseconds) {
  const seconds = Math.floor(milliseconds / 1000);
  const parts = [Math.floor(seconds / 3600), Math.floor(seconds % 3600 / 60), seconds % 60];
  return parts.map(part => String(part).padStart(2, '0')).join(':');
}

function updateTimerOutput(output, item) {
  const left = millisecondsLeft(item);
  const limit = item.timerMode === 'maximum';
  const elapsed = item.duration - left;
  const label = left > 0 ? (limit ? 'remaining' : 'to goal')
    : (limit ? (left === 0 ? 'at limit' : 'over limit') : 'goal met');
  const clock = (left < 0 ? '+' : '') + clockText(left > 0 ? Math.ceil(left / 1000) * 1000 : -left);
  const status = limit ? (left < 0 ? 'exceeded' : left === 0 ? 'limit' : 'safe') : (left <= 0 ? 'safe' : '');
  output.dataset.exceeded = String(limit && left < 0);
  output.className = 'timer-value status-' + status;
  output.textContent = clock + ' ' + label;
  output.title = clockText(elapsed) + ' total logged';
}

function timerControls(item) {
  const group = element('div', 'timer-group');
  const output = element('span', 'timer-value');
  output.dataset.timer = item.id;
  output.setAttribute('role', 'timer');
  output.setAttribute('aria-label', item.title + ' timer');
  updateTimerOutput(output, item);
  const running = item.endsAt !== null;
  const act = action => change(current => {
    const active = current.items.find(peer => peer.id === item.id);
    if (active) controlTimer(active, action);
  });
  const play = button('secondary', running ? 'Pause' : item.remaining === item.duration ? 'Start' : 'Resume', '',
    () => act(running ? 'pause' : 'start'), 'play-' + item.id);

  const reset = button('text-button', 'Reset', '', () => act('reset'), 'reset-' + item.id);
  reset.disabled = !running && item.remaining === item.duration;
  group.append(output, play, reset);
  return group;
}

function drawArchive() {
  const rows = (state.archived || []).map(item => {
    const details = element('details', 'archive-entry');
    details.append(element('summary', '', item.title), element('p','hint', 'Archived ' + item.archivedOn));
    if (item.type === 'since') {
      const dates = [...(item.previousStarts || []), item.start, item.archivedOn];
      for (let i = 0; i < dates.length - 1; i++) {
        details.append(element('p','hint',dates[i] + ' – ' + dates[i + 1] + ' · ' + daysSince(dates[i], dates[i+1]) + ' days'));
      }
    }
    for (const entry of item.checkins || []) details.append(element('p','hint private-history',checkinLine(entry)));
    for (const note of item.notes || []) details.append(element('p','hint private-history',note.day + ' · ' + note.text));
    details.append(button('text-button', 'Restore', '', () => change((current, day) => {
      if (!restoreItem(current, item.id, day)) settingsMessage('Free a spot on your active list before restoring.');
    })));
    return details;
  });
  $('archived-list').replaceChildren(...(rows.length ? rows : [element('p','hint','No archived items.')]));
}

function drawCalendar() {
  const days = calendarDays(calendarDay, calendarMode);
  $('calendar-period').textContent = calendarMode === 'month'
    ? displayDate(calendarDay, { month:'long', year:'numeric' })
    : weekLabel(days[0]) + ' · ' + days[0].slice(0,4);
  $('cal-week').setAttribute('aria-pressed', String(calendarMode === 'week'));
  $('cal-month').setAttribute('aria-pressed', String(calendarMode === 'month'));
  const cells = ['Mon','Tue','Wed','Thu','Fri','Sat','Sun'].map(name => element('span','cal-weekday',name));
  for (const day of days) {
    const entries = dayAgenda(state, day);
    const cell = button('cal-cell', String(Number(day.slice(-2))), '', () => {
      calendarDay = day;
      drawCalendar();
      $('cal-grid').querySelector('[aria-pressed="true"]')?.focus();
    });
    cell.setAttribute('aria-pressed', String(day === calendarDay));
    cell.setAttribute('aria-label', day + ', ' + entries.length + ' items');
    if (day === TODAY()) cell.setAttribute('aria-current','date');
    if (day.slice(0,7) !== calendarDay.slice(0,7) && calendarMode === 'month') cell.classList.add('outside-month');
    if (entries.length) cell.append(element('small','cal-count',String(entries.length)));
    cells.push(cell);
  }
  $('cal-grid').replaceChildren(...cells);
  $('agenda-title').textContent = displayDate(calendarDay, {weekday:'long',month:'short',day:'numeric'});
  const rows = dayAgenda(state, calendarDay).map(entry => {
    const row = element('li','item-row');
    const copy = element('div','item-copy');
    copy.append(element('p','item-name',entry.title),element('p','item-meta',entry.labels.join(' · ')));
    row.append(copy);
    const active = state.items.find(item => item.id === entry.id);
    if (active?.type === 'timer') row.append(timerControls(active));
    else if (active) row.append(button('text-button','Open','',() => openEditor(active.type,active.id)));
    return row;
  });
  $('agenda').replaceChildren(...(rows.length ? rows : [emptyRow('li','calendar','Nothing scheduled','Items with a due date, goal target date, or reminder appear here.')]));
}

function initCalendarAndTimers() {
  $('calendar-tab').addEventListener('click', () => setScreen('calendar'));
  for (const mode of ['week','month']) $('cal-' + mode).addEventListener('click', () => { calendarMode = mode; drawCalendar(); });
  for (const [id, direction] of [['cal-prev',-1],['cal-next',1]]) $(id).addEventListener('click', () => {
    calendarDay = adjacentPeriod(calendarDay, calendarMode, direction);
    drawCalendar();
  });
  $('cal-now').addEventListener('click', () => { calendarDay = TODAY(); drawCalendar(); });
  $('archive-item').addEventListener('click', async () => {
    const id = openedItem;
    await change((current, day) => {
      const item = current.items.find(peer => peer.id === id);
      if (item) archiveItem(current, item, day);
    });
    itemDialog.close();
    announce('Item archived. Restore it in Settings.');
  });
  $('undo-action').addEventListener('click', () => synchronized(() => {
    loadLatest();
    if (undo && undo.after === JSON.stringify(state)) {
      state = readBackup(undo.before);
      advance(state);
      save();
      announce('Last action undone.');
    }
    undo = null;
    draw();
    scheduleClock();
  }));
  setInterval(() => {
    if (document.hidden) return;
    const running = state.items.filter(item => item.type === 'timer' && item.endsAt !== null);
    if (!running.length) return;
    if (running.some(item => item.timerMode !== 'maximum' && !item.finished && millisecondsLeft(item) <= 0)) {
      syncClock();
      return;
    }
    let refreshWeek = false;
    for (const output of document.querySelectorAll('[data-timer]')) {
      const item = running.find(peer => peer.id === output.dataset.timer);
      if (!item) continue;
      const exceeded = output.dataset.exceeded;
      updateTimerOutput(output, item);
      if (exceeded !== output.dataset.exceeded) refreshWeek = true;
    }
    if (screen === 'week' && refreshWeek) renderWeek();
  }, 250);
}
