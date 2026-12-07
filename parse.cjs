// Parsers for ksi.is pages. They take a DOM Document (browser DOMParser or linkedom)
// and return plain objects. Shared by the scraper and by tests run in a browser.

const MON = { 'janúar': 1, 'febrúar': 2, 'mars': 3, 'apríl': 4, 'maí': 5, 'júní': 6, 'júlí': 7, 'ágúst': 8, 'september': 9, 'október': 10, 'nóvember': 11, 'desember': 12 };
const DATE_RE = /^(Mán|Þri|Mið|Fim|Fös|Lau|Sun)\s+\d+\.\s+\S+/;

const qp = (href, key) => {
  const m = String(href || '').match(new RegExp('[?&](?:amp;)?' + key + '=(\\d+)'));
  return m ? +m[1] : null;
};
const txt = el => (el?.textContent || '').replace(/\s+/g, ' ').trim();

// "Lau 12. desember 16:00" or "Þri 24. nóvember 2026  19:15" -> "2026-12-12T16:00" (Iceland local = UTC)
function toISO(s, now = new Date()) {
  const m = String(s || '').match(/(\d+)\.\s+(\S+)(?:\s+(\d{4}))?\s+(\d{1,2}):(\d{2})/);
  if (!m || !MON[m[2]]) return null;
  const mo = MON[m[2]];
  let y = m[3] ? +m[3] : null;
  if (!y) {
    y = now.getUTCFullYear();
    const dt = Date.UTC(y, mo - 1, +m[1]);
    if (dt - now < -120 * 864e5) y++;
    else if (dt - now > 240 * 864e5) y--;
  }
  const p = n => String(n).padStart(2, '0');
  return `${y}-${p(mo)}-${p(m[1])}T${p(m[4])}:${m[5]}`;
}

// Match cards on a team's "Leikir" tab or a competition's matches tab.
function parseCards(doc) {
  const all = [...doc.querySelectorAll('span,div')];
  const dates = all.filter(e => e.children.length === 0 && DATE_RE.test(txt(e)));
  const seen = new Set(), out = [];
  for (const ds of dates) {
    let c = ds;
    const teamLinks = el => [...el.querySelectorAll('a[href*="/lid?id="]')].filter(a => a.querySelector('img'));
    while (c && teamLinks(c).length < 2) c = c.parentElement;
    if (!c || seen.has(c)) continue;
    seen.add(c);
    const tl = teamLinks(c);
    const team = a => ({ id: qp(a.getAttribute('href'), 'id'), name: txt(a) });
    // text between the two team links (score "2 - 3" or "-")
    let between = '';
    if (tl[0].parentElement === tl[1].parentElement) {
      for (let n = tl[0].nextSibling; n && n !== tl[1]; n = n.nextSibling) between += n.textContent || '';
    }
    between = between.replace(/\s+/g, ' ').trim();
    const ml = c.querySelector('a[href*="leikur?id="]');
    const comp = [...c.querySelectorAll('a[href*="competitionId="],a[href*="/mot?id="]')]
      .filter(a => !a.querySelector('img')).map(txt).filter(Boolean)[0] || '';
    const spans = [...c.querySelectorAll('span')].map(txt).filter(Boolean);
    const sc = between.match(/^(\d+)\s*-\s*(\d+)$/);
    out.push({
      when: toISO(txt(ds)), venue: spans[1] || '', home: team(tl[0]), away: team(tl[1]),
      score: sc ? `${sc[1]}-${sc[2]}` : null, comp,
      matchId: ml ? qp(ml.getAttribute('href'), 'id') : null,
    });
  }
  return out;
}

// Standings table on a competition overview page.
function parseTable(doc) {
  const tb = doc.querySelector('table');
  if (!tb) return null;
  return [...tb.querySelectorAll('tbody tr')].map(tr => {
    const a = tr.querySelector('a[href*="/lid?id="]');
    return { teamId: a ? qp(a.getAttribute('href'), 'id') : null, c: [...tr.querySelectorAll('td')].map(txt) };
  }).filter(r => r.c.length >= 8);
}

const compName = doc => txt(doc.querySelector('h1'));

// Icons beside a player on the report: "g38,a12,in57,out73,y60,r89,yr65,p49,og47"
// g mark, p mark úr víti, og sjálfsmark, a stoðsending, in/out skipting, y/r/yr spjöld
function playerEvents(a) {
  const box = a.children[1];
  if (!box) return '';
  const out = [];
  for (const b of box.children) {
    const t = (b.textContent || '').replace(/\s+/g, ' ');
    const mm = t.match(/(\d+(?:\s*\+\s*\d+)?)\s*´/);
    const min = mm ? mm[1].replace(/\s/g, '') : '';
    const svg = b.querySelector('svg');
    let k;
    if (svg) {
      const ps = [...svg.querySelectorAll('path')];
      const d = ps[0]?.getAttribute('d') || '';
      const st = ps.map(p => p.getAttribute('stroke') || '').join();
      if (/^M6\.58/.test(d)) k = 'g';
      else if (/^M12\.608/.test(d)) k = 'a';
      else if (/1A7941/i.test(st) || /^M1\.6875 9H16/.test(d)) k = 'in';
      else if (/DD3636/i.test(st) || /^M16\.3125 9H1/.test(d)) k = 'out';
      else continue;
    } else {
      const h = b.innerHTML || '';
      const y = /FAC83C/i.test(h), r = /DD3636/i.test(h);
      k = y && r ? 'yr' : y ? 'y' : r ? 'r' : 'og';
    }
    if (k === 'g' && /\bV\b/.test(t)) k = 'p';
    out.push(k + min);
  }
  return out.join(',');
}

// A match page (banner-tab=report). Returns null if it does not look like a match page.
function parseMatch(doc) {
  const b = doc.querySelector('.match-banner');
  if (!b) return null;
  const spans = [...b.querySelectorAll('span')].map(txt).filter(Boolean);
  const comp = b.querySelector('a[href*="/oll-mot/mot?id="]');
  const teams = [...b.querySelectorAll('a[href*="/lid?id="]')].map(a => ({ id: qp(a.getAttribute('href'), 'id'), name: txt(a) }));
  const side = s => {
    const lists = [...doc.querySelectorAll(`[data-panel="${s}"]`)]
      .map(p => [...p.querySelectorAll('a[href*="leikmadur"]')].map(a => {
        const sp = a.querySelectorAll('span');
        const row = [txt(sp[0]), txt(sp[1]), qp(a.getAttribute('href'), 'id')];
        const e = playerEvents(a);
        if (e) row.push(e);
        return row;
      }))
      .filter(l => l.length);
    return { start: lists[0] || [], subs: lists[1] || [] };
  };
  const home = side('home'), away = side('away');
  // goals: name/minute pairs after the away team's name in the banner
  const gi = spans.lastIndexOf(teams[1]?.name);
  const ev = gi >= 0 ? spans.slice(gi + 1) : [];
  const clean = n => n.replace(/ \([MF]\)/g, '');
  const onSide = (lst, nm) => [...lst.start, ...lst.subs].some(p => clean(p[1]) === nm);
  const goals = [];
  for (let i = 0; i + 1 < ev.length; i += 2) {
    if (!/´/.test(ev[i + 1])) break;
    goals.push([ev[i], ev[i + 1], onSide(home, ev[i]) ? 'h' : onSide(away, ev[i]) ? 'a' : '?']);
  }
  // score: look for "N - N" in the banner text
  const sc = txt(b).match(/\b(\d+)\s*-\s*(\d+)\b/);
  return {
    when: toISO(spans[1] || ''),
    venue: spans[2] || '',
    comp: comp ? { id: qp(comp.getAttribute('href'), 'id'), name: txt(comp).replace(/\s*\/\s*\d+\.\s*umferð\s*$/, '') } : null,
    teams, score: sc ? `${sc[1]}-${sc[2]}` : null,
    report: (home.start.length || away.start.length) ? { home, away, goals } : null,
  };
}

// Competition search results: [{id, name}]
function parseSearch(doc) {
  const seen = new Map();
  for (const a of doc.querySelectorAll('a[href*="/oll-mot/mot?id="]')) {
    const id = qp(a.getAttribute('href'), 'id'), name = txt(a);
    if (id && name && !seen.has(id)) seen.set(id, name);
  }
  return [...seen].map(([id, name]) => ({ id, name }));
}

// Team ids that appear on a competition page
function teamIdsOn(doc) {
  return new Set([...doc.querySelectorAll('a[href*="/lid?id="]')].map(a => qp(a.getAttribute('href'), 'id')).filter(Boolean));
}

const api = { toISO, parseCards, parseTable, parseMatch, parseSearch, teamIdsOn, compName };
if (typeof module !== 'undefined') module.exports = api;
if (typeof window !== 'undefined') window.ksiParse = api;
