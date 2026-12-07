// Sækir leiki, stöðu og leikskýrslur af ksi.is og skrifar data.json.
// Keyrt af GitHub Actions (sjá .github/workflows/update.yml). Má líka keyra handvirkt:
//   npm ci && node scripts/scrape.mjs
import { readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { parseHTML } from 'linkedom';

const require = createRequire(import.meta.url);
const P = require('./parse.cjs');

const BASE = 'https://www.ksi.is';
const ROOT = new URL('..', import.meta.url);
const now = new Date();
const log = (...a) => console.log(...a);

const config = JSON.parse(await readFile(new URL('config.json', ROOT), 'utf8'));
let data;
try { data = JSON.parse(await readFile(new URL('data.json', ROOT), 'utf8')); }
catch { data = {}; }
data.matches ??= {}; data.standings ??= {}; data.notified ??= {}; data.comps ??= {}; data.checked ??= {};
const before = JSON.stringify({ m: data.matches, s: data.standings, c: data.comps });

let requests = 0;
async function get(path) {
  if (requests > 0) await new Promise(r => setTimeout(r, 400)); // hóflegt álag á ksi.is
  requests++;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const r = await fetch(BASE + path, { headers: { 'user-agent': 'leikir-grottu (GitHub Actions; heimasíða foreldris)' } });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return parseHTML(await r.text()).document;
    } catch (e) {
      if (attempt === 3) { log('  mistókst:', path, e.message); return null; }
      await new Promise(r => setTimeout(r, 2000 * attempt));
    }
  }
}

const pd = s => { const m = String(s || '').match(/(\d+)-(\d+)-(\d+)T(\d+):(\d+)/); return m ? Date.UTC(+m[1], m[2] - 1, +m[3], +m[4], +m[5]) : NaN; };
const hours = h => h * 36e5;
const teams = config.teams.map(t => ({ ...t, comps: [...new Set([...(t.comps || []), ...(data.comps[t.key] || [])])] }));

// 1. Ný mót: einu sinni á sólarhring
async function discover() {
  const year = now.getUTCFullYear();
  for (const t of teams) {
    for (const q of t.discover?.queries || []) {
      for (const season of [year, year + 1]) {
        const doc = await get(`/oll-mot/?tab=leit&name=${encodeURIComponent(q)}&season=${season}&pageSize=100`);
        if (!doc) continue;
        const re = new RegExp(t.discover.match, 'i');
        for (const c of P.parseSearch(doc)) {
          if (t.comps.includes(c.id) || !re.test(c.name)) continue;
          const key = `${t.key}:${c.id}`, last = data.checked[key];
          if (last && now - new Date(last) < hours(24 * 6)) continue; // athuga aftur eftir viku (dregið í riðla síðar)
          const ov = await get(`/oll-mot/mot?id=${c.id}&banner-tab=overview`);
          if (!ov) continue;
          data.checked[key] = now.toISOString();
          if (P.teamIdsOn(ov).has(t.teamId)) {
            log(`  nýtt mót fyrir ${t.label}: ${c.name} (${c.id})`);
            t.comps.push(c.id);
            data.comps[t.key] = [...new Set([...(data.comps[t.key] || []), c.id])];
          }
        }
      }
    }
  }
  data.lastDiscovery = now.toISOString();
}
if (!data.lastDiscovery || now - new Date(data.lastDiscovery) > hours(20) || process.env.FORCE_DISCOVERY) {
  log('Leita að nýjum mótum…');
  await discover();
}

// 2. Leikir og staða í virkum mótum
const compActive = (t, c) => {
  const ms = Object.values(data.matches).filter(m => m.teamKey === t.key && m.compId === c);
  if (!ms.length) return true;
  const latest = Math.max(...ms.map(m => pd(m.when)));
  return ms.some(m => !m.score) || now - latest < hours(24 * 21);
};
for (const t of teams) {
  for (const c of t.comps) {
    if (!compActive(t, c) && !process.env.FULL) continue;
    log(`${t.label}: mót ${c}`);
    const ov = await get(`/oll-mot/mot?id=${c}&banner-tab=overview`);
    const name = ov ? P.compName(ov) : '';
    if (ov) {
      const rows = P.parseTable(ov);
      if (rows?.length) data.standings[c] = { compId: c, name, rows };
    }
    for (const tg of ['&toggle=results', '']) {
      const doc = await get(`/oll-mot/mot/lid?id=${t.teamId}&competitionId=${c}&banner-tab=matches${tg}`);
      if (!doc) continue;
      for (const m of P.parseCards(doc)) {
        const fkey = `f-${c}-${m.home.id}-${m.away.id}`;
        const key = m.matchId ? String(m.matchId) : fkey;
        if (m.matchId && data.matches[fkey]) { data.matches[key] = { ...data.matches[fkey], ...data.matches[key] }; delete data.matches[fkey]; }
        const old = data.matches[key] || {};
        data.matches[key] = {
          ...old, key, teamKey: t.key, compId: c, comp: m.comp || name || old.comp,
          when: old.report && old.when ? old.when : m.when, venue: m.venue || old.venue,
          home: m.home, away: m.away, score: m.score ?? old.score ?? null, matchId: m.matchId ?? old.matchId ?? null,
        };
      }
    }
  }
}

// 3. Leikskýrslur: nýjar skýrslur, og skýrslur í kringum leikdag þar til úrslit eru komin
for (const m of Object.values(data.matches)) {
  if (!m.matchId) continue;
  const t = pd(m.when), age = now - t;
  const need = !m.report || (!m.score && age > -hours(26) && age < hours(24 * 3)) || (m.score && age < hours(3));
  if (!need) continue;
  const doc = await get(`/leikir-og-urslit/felagslid/leikur?id=${m.matchId}&banner-tab=report`);
  const r = doc && P.parseMatch(doc);
  if (!r) continue;
  if (r.when) m.when = r.when;
  if (r.venue) m.venue = r.venue;
  if (r.report) m.report = r.report;
  if (r.score && age > hours(0.5)) m.score = r.score;
  log(`  skýrsla ${m.matchId}: ${m.home.name} – ${m.away.name} ${m.score || ''}${r.report ? '' : ' (engin liðsuppstilling enn)'}`);
}

// 4. Meldingar
const kids = config.kids || [];
const site = process.env.SITE_URL || config.siteUrl || '';
async function notify(title, message) {
  const topic = process.env.NTFY_TOPIC;
  if (!topic) { log('  (NTFY_TOPIC ekki stillt – melding ekki send)', title); return false; }
  const server = (config.notify?.server || 'https://ntfy.sh').replace(/\/$/, '');
  const r = await fetch(server, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ topic, title, message, tags: ['soccer'], ...(site ? { click: site } : {}) }),
  });
  log('  melding:', title, r.status);
  return r.ok;
}
const hm = s => s.slice(11, 16);
const D = ['sun', 'mán', 'þri', 'mið', 'fim', 'fös', 'lau'];
for (const m of Object.values(data.matches)) {
  if (!m.report) continue;
  const age = now - pd(m.when);
  if (age > hours(3)) continue; // bara fyrir leik eða meðan á honum stendur
  const sent = new Set(data.notified[m.key] || []);
  for (const k of kids) {
    if (sent.has(k.playerId)) continue;
    let where = null;
    for (const s of ['home', 'away']) for (const g of ['start', 'subs'])
      if ((m.report[s]?.[g] || []).some(p => +p[2] === +k.playerId)) where ??= { s, g };
    if (!where) continue;
    const ours = m[where.s].name, opp = m[where.s === 'home' ? 'away' : 'home'].name;
    const first = k.name.split(' ')[0];
    const day = D[new Date(pd(m.when)).getUTCDay()];
    const title = `${first} ${where.g === 'start' ? 'er í byrjunarliði' : 'er á bekknum'}`;
    const msg = `${ours} – ${opp}, ${day} kl. ${hm(m.when)}${m.venue ? ' · ' + m.venue : ''}\n${m.comp}`;
    if (await notify(title, msg)) { sent.add(k.playerId); data.notified[m.key] = [...sent]; }
  }
}

// 5. Vista
data.teams = teams.map(({ discover, ...t }) => t);
data.kids = kids;
const after = JSON.stringify({ m: data.matches, s: data.standings, c: data.comps });
if (after !== before) data.updatedAt = now.toISOString();
// eyða gömlum meldingaskráningum
for (const k of Object.keys(data.notified)) if (!data.matches[k] || now - pd(data.matches[k].when) > hours(24 * 30)) delete data.notified[k];
await writeFile(new URL('data.json', ROOT), JSON.stringify(data, null, 0));
log(`Lokið: ${requests} beiðnir, ${after !== before ? 'gögn breyttust' : 'engin breyting'}.`);
