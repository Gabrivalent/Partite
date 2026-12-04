import { state } from './state.js';
import { EXCLUDED_CONFLICT_CATEGORIES } from './config.js';

export const uid = () => Math.random().toString(36).slice(2, 10);
export const iso = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
export const monday = s => { const d = new Date(s + 'T12:00'); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return d; };

export const monthsWithData = () => {
  const s = new Set();
  state.items.forEach(i => {
    if (i.date) s.add(i.date.slice(0, 7));
  });
  Object.keys(state.dayMeta).forEach(d => s.add(d.slice(0, 7)));
  return [...s].sort();
};

export const monthLabel = m => new Date(m + '-15T12:00').toLocaleDateString('it-IT', { month: 'long', year: 'numeric' });

export function computeRecapRows(m) {
  const rec = {};
  const add = (n, f) => { 
    n = (n || '').trim(); 
    if (!n) return; 
    const k = n.toLowerCase(); 
    (rec[k] ??= { n, p: 0, a: 0, c: 0 })[f]++; 
  };
  
  state.items
    .filter(i => i.date && i.date.startsWith(m) && (!state.filterCat || i.cat === state.filterCat) && !!i.ghost && i.status !== 'annullata' && i.status !== 'rinviata')
    .forEach(i => {
      const seen = new Set();
      [i.t1, i.t2, i.arb].forEach(n => { 
        n = (n || '').trim(); 
        const k = n.toLowerCase(); 
        if (!n || seen.has(k)) return; 
        seen.add(k); 
        add(n, 'p'); 
      });
    });

  Object.keys(state.dayMeta).filter(dt => dt.startsWith(m)).forEach(dt => {
    const x = state.dayMeta[dt] || {};
    if (x.ap === 'si') add(x.apNome, 'a');
    if (x.ch === 'si') add(x.chNome, 'c');
  });

  return Object.values(rec).sort((a, b) => b.p - a.p || (b.a + b.c) - (a.a + a.c) || a.n.localeCompare(b.n));
}

export function isRefereeNeeded(cat, isFriendly) {
  if (isFriendly) return true;
  if (!cat) return true;
  const c = cat.toUpperCase().replace(/\s+/g, '');
  if (c === 'FEM') return false;
  return !(c === 'U15' || c === 'U17' || c === 'U19');
}

export function isMissingRequirements(item) {
  if (!item) return false;
  if (item.status === 'rinviata' || item.status === 'annullata') return false;

  const hasT1 = !!(item.t1 && item.t1.trim());
  const hasT2 = !!(item.t2 && item.t2.trim());
  const hasArb = !!(item.arb && item.arb.trim());
  const catClean = (item.cat || '').trim().toUpperCase();

  if (!hasT1) return true;
  if (catClean === 'FEM') return false;

  if (item.friendly) return !hasArb;
  if (!hasT2) return true;
  if (isRefereeNeeded(item.cat, false) && !hasArb) return true;
  return false;
}

export function isWithinOneDayOrLess(dateStr) {
  if (!dateStr) return false;
  const now = new Date();
  const todayIso = iso(now);
  const tomorrow = new Date(now);
  tomorrow.setDate(tomorrow.getDate() + 1);
  return (dateStr === todayIso || dateStr === iso(tomorrow));
}

export function getUrgentIncompleteMatches() {
  return state.items.filter(it => isWithinOneDayOrLess(it.date) && isMissingRequirements(it));
}

export function getPendingPostponedMatches() {
  return state.items.filter(it => it.status === 'rinviata' && !it.postponedDate);
}

export function getMatchOutcome(item) {
  if (item.status === 'rinviata') return { type: 'suspended', label: item.postponedDate ? `Rinviata (${item.postponedDate})` : 'Rinviata (Da def.)' };
  if (item.status === 'annullata') return { type: 'loss', label: 'Cancellata' };
  if (item.status === 'sospesa') return { type: 'suspended', label: 'Sospesa' };
  if (item.status === 'vinta') return { type: 'win', label: item.score ? `${item.score} (V)` : 'Vinta' };
  if (item.status === 'persa') return { type: 'loss', label: item.score ? `${item.score} (P)` : 'Persa' };

  if (item.score) {
    // Normalizza trattini lunghi (en-dash, em-dash) in meno standard
    const cleanScore = String(item.score).replace(/[–—:]/g, '-');
    // Estrae i due gruppi numerici anche in presenza di testo come '72-68 dts'
    const m = cleanScore.match(/(\d+)\s*-\s*(\d+)/);
    if (m) {
      const h = parseInt(m[1], 10);
      const a = parseInt(m[2], 10);
      const scoreLabel = `${h}-${a}`;

      if (h > a) return { type: 'win', label: scoreLabel };
      if (h < a) return { type: 'loss', label: scoreLabel };
      // Nel basket non c'è pareggio: se h === a viene segnalato come anomalo / sospeso
      return { type: 'suspended', label: `${scoreLabel} (Pari)` };
    }
  }

  return null;
}

export function getCategoryFipUrl(catStr) {
  if (!catStr || !state.fipLinks) return null;
  const cleaned = catStr.trim().toUpperCase().replace(/\s+/g, '');
  for (const k of Object.keys(state.fipLinks)) {
    const testK = k.toUpperCase().replace(/\s+/g, '');
    if (cleaned === testK || cleaned.startsWith(testK) || testK.startsWith(cleaned)) {
      return state.fipLinks[k];
    }
  }
  return null;
}

export function checkPersonRosterConflicts(targetMatchId, date, timeStr, t1, t2, arb, targetCategory = '') {
  if (!date || !timeStr) return [];

  const catUpper = (targetCategory || '').toUpperCase().replace(/\s+/g, '');
  if (EXCLUDED_CONFLICT_CATEGORIES.some(y => catUpper.includes(y))) {
    return [];
  }

  const assigned = [t1, t2, arb].map(x => (x || '').trim().toLowerCase()).filter(Boolean);
  if (!assigned.length) return [];

  const [th, tm] = timeStr.split(':').map(Number);
  const targetMinutes = th * 60 + tm;
  const conflicts = [];

  state.items.filter(it => it.id !== targetMatchId && it.date === date && it.time && it.status !== 'annullata' && it.status !== 'rinviata').forEach(it => {
    const otherCatUpper = (it.cat || '').toUpperCase().replace(/\s+/g, '');
    if (EXCLUDED_CONFLICT_CATEGORIES.some(y => otherCatUpper.includes(y))) return;

    const [oh, om] = it.time.split(':').map(Number);
    const otherMinutes = oh * 60 + om;
    const diff = Math.abs(targetMinutes - otherMinutes);

    if (diff < 120) {
      const otherNames = [it.t1, it.t2, it.arb].map(x => (x || '').trim().toLowerCase()).filter(Boolean);
      assigned.forEach(n => {
        if (otherNames.includes(n)) {
          conflicts.push(`⚠️ <b>${n.toUpperCase()}</b> è già impegnato alle ${it.time} (${it.title || 'Altra gara'})`);
        }
      });
    }
  });

  return [...new Set(conflicts)];
}

export function findConflictingMatches() {
  const conflicts = new Map();

  const validItems = state.items.filter(it => {
    if (it.status === 'annullata' || it.status === 'rinviata' || !it.date || !it.time) return false;
    const catUpper = (it.cat || '').toUpperCase().replace(/\s+/g, '');
    return !EXCLUDED_CONFLICT_CATEGORIES.some(y => catUpper.includes(y));
  });

  validItems.forEach((m) => {
    const [mh, mm] = m.time.split(':').map(Number);
    const mMinutes = mh * 60 + mm;

    validItems.forEach((other) => {
      if (m.id === other.id) return;
      if (m.date === other.date) {
        const [oh, om] = other.time.split(':').map(Number);
        const oMinutes = oh * 60 + om;

        if (Math.abs(mMinutes - oMinutes) < 120) {
          if (!conflicts.has(m.id)) {
            conflicts.set(m.id, []);
          }
          conflicts.get(m.id).push(other);
        }
      }
    });
  });

  return conflicts;
}

export function getConflictClusters() {
  const conflictsMap = findConflictingMatches();
  const visited = new Set();
  const clusters = [];

  for (const matchId of conflictsMap.keys()) {
    if (visited.has(matchId)) continue;

    const cluster = [];
    const queue = [matchId];
    visited.add(matchId);

    while (queue.length > 0) {
      const curId = queue.shift();
      const matchObj = state.items.find(x => x.id === curId);
      if (matchObj) cluster.push(matchObj);

      const neighbors = conflictsMap.get(curId) || [];
      for (const n of neighbors) {
        if (!visited.has(n.id)) {
          visited.add(n.id);
          queue.push(n.id);
        }
      }
    }

    if (cluster.length > 1) {
      cluster.sort((a, b) => (a.time || '').localeCompare(b.time || ''));
      clusters.push(cluster);
    }
  }

  clusters.sort((a, b) => {
    const dComp = a[0].date.localeCompare(b[0].date);
    if (dComp !== 0) return dComp;
    return (a[0].time || '').localeCompare(b[0].time || '');
  });

  return clusters;
}

// Verifica se serve l'arbitro societario
export function isRefereeNeeded(cat, friendly) {
  if (friendly) return false;
  const cleanCat = (cat || '').trim().toUpperCase();
  // Se è FEM o U15CSI, l'arbitro è designato esternamente
  if (cleanCat === 'FEM' || cleanCat === 'U15CSI') return false;
  
  // Le tue categorie esenti esistenti (es. Minibasket / Esordienti o altro)
  const noRefCats = ['ESO', '2016', '2017'];
  return !noRefCats.includes(cleanCat);
}

// Calcolo riepilogo mensile con esclusione placeholder
export function computeRecapRows(monthKey) {
  const counts = {};
  const EXCLUDED_NAMES = ['fip', 'csi']; // Nomi istituzionali da ignorare sempre

  const addRole = (name, roleKey) => {
    if (!name) return;
    const clean = name.trim();
    if (!clean || EXCLUDED_NAMES.includes(clean.toLowerCase())) return;

    const key = clean.toLowerCase();
    if (!counts[key]) {
      counts[key] = { n: clean, p: 0, a: 0, c: 0 };
    }
    counts[key][roleKey] = (counts[key][roleKey] || 0) + 1;
  };

  // Scansione partite confermate (check/ghost attivo) del mese
  state.items
    .filter(i => i.date && i.date.startsWith(monthKey) && i.ghost && i.status !== 'annullata' && i.status !== 'rinviata')
    .forEach(i => {
      addRole(i.t1, 'p');
      addRole(i.t2, 'p');
      addRole(i.arb, 'p');
    });

  // Scansione aperture e chiusure palestra
  Object.keys(state.dayMeta || {})
    .filter(d => d.startsWith(monthKey))
    .forEach(d => {
      const meta = state.dayMeta[d];
      if (meta.ap === 'si' && meta.apNome) addRole(meta.apNome, 'a');
      if (meta.ch === 'si' && meta.chNome) addRole(meta.chNome, 'c');
    });

  return Object.values(counts).sort((a, b) => a.n.localeCompare(b.n));
}
