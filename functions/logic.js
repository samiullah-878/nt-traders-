// logic.js — sirf hisab (koi Firebase nahi), taake test ho sake.
export const TZ = 'Asia/Karachi';
const pad = n => String(n).padStart(2, '0');

export function pkDate(d = new Date()) {
  const p = new Intl.DateTimeFormat('en-US', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(d);
  const g = t => p.find(x => x.type === t)?.value || '';
  return `${g('year')}-${g('month')}-${g('day')}`;
}
export function pkMinutes(d = new Date()) {
  const p = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(d);
  return Number(p.find(x => x.type === 'hour')?.value || 0) * 60 + Number(p.find(x => x.type === 'minute')?.value || 0);
}
export function parseTime(v) {
  const m = String(v ?? '').trim().match(/(\d{1,2})[:.](\d{2})\s*([AaPp])?/);
  if (!m) return null;
  let h = Number(m[1]); const mi = Number(m[2]), ap = (m[3] || '').toUpperCase();
  if (ap === 'P' && h < 12) h += 12;
  if (ap === 'A' && h === 12) h = 0;
  return h > 23 || mi > 59 ? null : h * 60 + mi;
}
export const fmt12 = min => `${(Math.floor(min / 60) % 12) || 12}:${pad(min % 60)} ${min < 720 ? 'am' : 'pm'}`;
/** Us staff ki duty (apni ho to apni, warna sab wali). */
export const weekday = date => new Date(date + 'T12:00:00Z').getUTCDay();
/** v257 (malik 30 Nov: 'Friday ki duty ka time alehda'): date = Juma (5) ho aur Juma ka waqt likha ho to wohi. Apni duty mein Juma na likha ho = dukaan wala Juma. */
export function scheduleFor(config = {}, own = null, date = '') {
  const base = { shiftStart: config.shiftStart || '09:15', shiftEnd: config.shiftEnd || '', grace: Number(config.grace ?? 10) };
  const mine = !own || own.useDefaultShift !== false;
  const s = mine ? { ...base, weeklyOff: (own?.weeklyOff || []).map(Number) }
    : { shiftStart: own.shiftStart || base.shiftStart, shiftEnd: own.shiftEnd || base.shiftEnd, grace: Number(own.grace ?? base.grace), weeklyOff: (own.weeklyOff || []).map(Number) };
  const fs = (!mine && own.friStart) || config.friStart || '', fe = (!mine && own.friEnd) || config.friEnd || '';
  if (date && /^\d{4}-\d\d-\d\d$/.test(date) && weekday(date) === 5 && (fs || fe)) return { ...s, shiftStart: fs || s.shiftStart, shiftEnd: fe || s.shiftEnd };
  return s;
}
const onLeave = (requests, phone, date) => requests.some(r => r.phone === phone && r.kind === 'leave' && r.status === 'approved' && r.date <= date && (r.to || r.date) >= date && !r.half);
/** Duty ke X minute baad bhi jo nahi aaye (chutti, weekly off, dukaan band aur join se pehle wale nahi ginte). */
export function notArrived({ staff = [], attendance = [], requests = [], schedules = {}, config = {}, date, nowMin, after = 30 }) {
  if ((config.closedDays || []).some(d => d?.date === date)) return [];
  const came = new Set(attendance.filter(a => a.date === date && a.checkIn).map(a => a.phone));
  return staff.filter(s => s.active !== false && s.loginEnabled !== false)
    .filter(s => !came.has(s.phone))
    .filter(s => !(s.joinDate && date < s.joinDate))
    .filter(s => !onLeave(requests, s.phone, date))
    .filter(s => {
      const sch = scheduleFor(config, schedules[s.phone], date);
      if ((sch.weeklyOff || []).includes(weekday(date))) return false;
      const start = parseTime(sch.shiftStart);
      return start != null && nowMin >= start + after && nowMin < start + after + 20;
    })
    .map(s => ({ phone: s.phone, name: s.name || s.phone }));
}
/** Duty khatam ke X minute baad bhi jin ka Check-Out nahi laga. */
export function checkoutPending({ staff = [], attendance = [], schedules = {}, config = {}, date, nowMin, after = 30 }) {
  const byPhone = new Map(staff.map(s => [s.phone, s]));
  return attendance.filter(a => a.date === date && a.checkIn && !a.checkOut && byPhone.has(a.phone))
    .filter(a => {
      const sch = scheduleFor(config, schedules[a.phone], date), end = parseTime(sch.shiftEnd);
      if (end == null) return false;
      return nowMin >= end + after && nowMin < end + after + 20;
    })
    .map(a => ({ phone: a.phone, name: byPhone.get(a.phone)?.name || a.phone }));
}
/** Khane ka break jin ka waqt guzar gaya (aur abhi tak khabar nahi di gayi). */
export function breaksOverdue(outs = [], now = Date.now(), grace = 5) {
  return outs.filter(o => o.kind === 'break' && o.status === 'approved' && !o.overdueAlert
    && Number(o.outAt) + (Number(o.minutes) + grace) * 60000 <= now)
    .map(o => ({ id: o.id, phone: o.phone, name: o.name || o.phone, late: Math.round((now - Number(o.outAt)) / 60000) - Number(o.minutes) }));
}
/** Check-In late hai ya nahi (aadhi chutti subah wali ho to nahi). */
export function lateOnCheckIn({ attendance, schedule, requests = [], date }) {
  const start = parseTime(schedule.shiftStart), came = parseTime(attendance.checkIn);
  if (start == null || came == null) return 0;
  const half = requests.find(r => r.phone === attendance.phone && r.kind === 'leave' && r.status === 'approved' && r.date <= date && (r.to || r.date) >= date && r.half);
  if (half) return 0;
  const late = came - start - Number(schedule.grace ?? 10);
  return late > 0 ? came - start : 0;
}
export const list = (names, max = 4) => names.slice(0, max).join(', ') + (names.length > max ? ` +${names.length - max}` : '');

/** v251: 👥 Blue Khata ke liye aaj ki hazri ka khulasa (sirf hisab; WhatsApp report dukan ka PC banata hai).
 *  rows: {n naam, s duty shuru, e duty khatam, i aaya, o gaya, l late minute, lv 'f' chutti | 'h' aadhi, off weekly off,
 *         b [[k break | b bahar, 'HH:MM', minute (-1 = abhi bahar), wajah]], t bina-bataye tickets} */
export function blueSummary({ staff = [], attendance = [], requests = [], schedules = {}, config = {}, date, outs = [], tickets = [], pend = [], now = Date.now() }) {
  const closed = (config.closedDays || []).some(d => d?.date === date);
  const att = new Map(attendance.filter(a => a.date === date).map(a => [a.phone, a]));
  const hm = ms => { const m = pkMinutes(new Date(Number(ms))); return `${pad(Math.floor(m / 60))}:${pad(m % 60)}`; };
  const rows = staff.filter(s => s && s.active !== false && !(s.joinDate && date < s.joinDate)).map(s => {
    const sch = scheduleFor(config, schedules[s.phone], date), a = att.get(s.phone) || null;
    const lv = requests.find(r => r.phone === s.phone && r.kind === 'leave' && r.status === 'approved' && r.date <= date && (r.to || r.date) >= date);
    const r = { n: String(s.name || s.phone || '').slice(0, 40), p: String(s.phone || ''), s: String(sch.shiftStart || ''), e: String(sch.shiftEnd || '') };   // v252: p = phone (PC larke ka code isi se banata hai)
    if (a?.checkIn) { r.i = String(a.checkIn).slice(0, 10); const l = lateOnCheckIn({ attendance: a, schedule: sch, requests, date }); if (l) r.l = l; }
    if (a?.checkOut) r.o = String(a.checkOut).slice(0, 10);
    if (a?.hasSelfie || a?.selfie) r.sf = 1;                    // v256: selfie wali (pakki) hazri
    if (a?.hasOutSelfie) r.of = 1;
    if (a?.via) r.v = String(a.via).slice(0, 8);                // v256: card / wa / app
    if (s.role) r.r = String(s.role).slice(0, 24);              // v256: card par 'kaam'
    if (lv) r.lv = lv.half ? 'h' : 'f';
    if ((sch.weeklyOff || []).includes(weekday(date))) r.off = 1;
    const mine = outs.filter(o => o.phone === s.phone && o.date === date && ['approved', 'returned'].includes(o.status) && Number(o.outAt) > 0).sort((x, y) => Number(x.outAt) - Number(y.outAt));
    if (mine.length) r.b = mine.slice(0, 8).map(o => [o.kind === 'break' ? 'k' : 'b', hm(o.outAt), Number(o.returnAt) > 0 ? Math.max(0, Math.round((Number(o.returnAt) - Number(o.outAt)) / 60000)) : -1, String(o.reason || '').slice(0, 20)]);
    const tk = tickets.filter(t => t.phone === s.phone && t.date === date).length; if (tk) r.t = tk;
    const pq = outs.find(o => o.phone === s.phone && o.date === date && o.status === 'pending'); if (pq) r.q = [String(pq.id || ''), String(pq.reason || '').slice(0, 30), pq.via === 'wa' ? 1 : 0];   // v252: jawab ka intezar (bahar ki request)
    return r;
  });
  // v252: jawab ke intezar wali doosri requests (chutti / jaldi check-out / bahar se check-out) — malik + Mubeen ko WhatsApp par khabar
  const nm = new Map(staff.map(x => [x.phone, x.name || x.phone]));
  const rq = (pend || []).filter(r => r && r.status === 'pending').slice(0, 30).map(r => [String(r.id || ''), String(r.name || nm.get(r.phone) || r.phone || '').slice(0, 40),
    (r.kind === 'leave' ? 'Chutti ' + (r.date || '') + (r.to && r.to !== r.date ? ' se ' + r.to : '') + (r.half === 'am' ? ' (aadha din subah)' : r.half === 'pm' ? ' (aadha din shaam)' : '')
      : r.kind === 'early' ? 'Jaldi check-out ' + (r.checkOut || '') : r.via === 'outside' ? 'Bahar se check-out ' + (r.checkOut || '') : String(r.kind || 'request') + ' ' + (r.date || '')).trim().slice(0, 60),
    String(r.reason || '').slice(0, 60)]);
  return { v: 1, d: date, at: now, closed: closed ? 1 : 0, rows, rq };
}

/** v257: 📅 Blue Khata ke larkon ke khate ka calendar — ek mahine ki har din ki haalat (hazri app ke statusFor jaisa qaida).
 *  d = har din ka ek harf: P aaya · L late · H aadhi chutti (aaya) · C chutti · A nahi aaya · O weekly off · B dukaan band · W abhi intezar (aaj) · - aage / join se pehle
 *  t = [[din, aaya, gaya, kaam ke minute, late minute]] · own = apni duty {s, e, fs, fe} (sab wali ho to null). Phone sirf PC ke liye (code banane ko). */
export function monthGrid({ staff = [], attendance = [], requests = [], schedules = {}, config = {}, ym, today = pkDate(), nowMin = pkMinutes() }) {
  if (!/^\d{4}-\d\d$/.test(String(ym || ''))) return null;
  const [Y, M] = ym.split('-').map(Number), days = new Date(Date.UTC(Y, M, 0)).getUTCDate();
  const closed = new Set((config.closedDays || []).map(d => d?.date).filter(Boolean));
  const att = new Map(); for (const a of attendance) if (a && a.phone && String(a.date || '').startsWith(ym)) att.set(a.phone + '|' + a.date, a);
  const lvOf = (phone, date) => requests.filter(r => r.phone === phone && r.kind === 'leave' && r.status === 'approved' && r.date <= date && (r.to || r.date) >= date)
    .sort((a, b) => (b.reviewedAt || b.createdAt || 0) - (a.reviewedAt || a.createdAt || 0))[0] || null;
  const mins = a => { const i = parseTime(a.checkIn), o = parseTime(a.checkOut); if (i == null || o == null) return 0; let d = o - i; if (d < 0) d += 1440; return d > 0 && d <= 960 ? d : 0; };
  const has = new Set(attendance.filter(a => String(a?.date || '').startsWith(ym)).map(a => a.phone));
  const rows = staff.filter(s => s && s.phone && (s.active !== false || has.has(s.phone))).map(s => {
    const own = schedules[s.phone], mineOwn = own && own.useDefaultShift === false;
    let d = ''; const t = [];
    for (let i = 1; i <= days; i++) {
      const date = `${ym}-${pad(i)}`, sch = scheduleFor(config, own || null, date), a = att.get(s.phone + '|' + date), lv = lvOf(s.phone, date);
      let c;
      if (a?.checkIn) {
        const start = parseTime(sch.shiftStart), came = parseTime(a.checkIn), late = start == null || came == null ? 0 : Math.max(0, came - start);
        c = lv?.half ? 'H' : late > Number(sch.grace ?? 10) ? 'L' : 'P';
        t.push([i, String(a.checkIn).slice(0, 5), String(a.checkOut || '').slice(0, 5), mins(a), lv?.half ? 0 : late]);
      } else if (date > today || (s.joinDate && date < s.joinDate)) c = '-';
      else if (closed.has(date)) c = 'B';
      else if (lv && !lv.half) c = 'C';
      else if ((sch.weeklyOff || []).includes(weekday(date))) c = 'O';
      else if (date === today) {
        const start = parseTime(lv?.half === 'am' ? '' : sch.shiftStart);
        c = start != null && nowMin <= start + Number(sch.grace ?? 10) ? 'W' : 'A';
      } else c = 'A';
      d += c;
    }
    return { p: String(s.phone), n: String(s.name || s.phone).slice(0, 40), r: String(s.role || '').slice(0, 24), a: s.active === false ? 0 : 1, d, t,
      own: mineOwn ? { s: own.shiftStart || '', e: own.shiftEnd || '', fs: own.friStart || '', fe: own.friEnd || '' } : null };
  });
  return { ym, days, cfg: { s: config.shiftStart || '09:15', e: config.shiftEnd || '', fs: config.friStart || '', fe: config.friEnd || '', g: Number(config.grace ?? 10) }, rows };
}
