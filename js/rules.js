import { state } from './state.js';

// Generatore ID univoco
export function uid() {
  return Date.now().toString(36) + Math.random().toString(36).substring(2, 8);
}

// Formattazione data ISO (YYYY-MM-DD)
export function iso(d) {
  if (!d) return '';
  const date = (typeof d === 'string') ? new Date(d + 'T12:00:00') : new Date(d);
  if (isNaN(date.getTime())) return '';
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

// Trova il lunedì della settimana di una data
export function monday(d) {
  const date = (typeof d === 'string') ? new Date(d + 'T12:00:00') : new Date(d);
  const day = date.getDay();
  const diff = date.getDate() - day + (day === 0 ? -6 : 1);
  const mon = new Date(date.setDate(diff));
  mon.setHours(12, 0, 0, 0);
  return mon;
}

// Etichetta leggibile del mese (es. "Dicembre 2026")
export function monthLabel(mStr) {
  if (!mStr) return '';
  const [y, m] = mStr.split('-');
  const date = new Date(parseInt(y, 10), parseInt(m, 10) - 1, 15);
  const name = date.toLocaleDateString('it-IT', { month: 'long', year: 'numeric' });
  return name.charAt(0).toUpperCase() + name.slice(1);
}

// Elenco univoco ordinato dei mesi che contengono partite o annotazioni
export function monthsWithData() {
  const set = new Set();
  (state.items || []).forEach(it => {
    if (it.date && it.date.length >= 7) set.add(it.date.slice(0, 7));
  });
  Object.keys(state.dayMeta || {}).forEach(k => {
    if (k && k.length >= 7) set.add(k.slice(0, 7));
  });
  return Array.from(set).sort();
}

// Verifica se per la categoria e tipologia gara serve l'arbitro societario
export function isRefereeNeeded(cat, friendly) {
  if (friendly) return false;
  const cleanCat = (cat || '').trim().toUpperCase();

  // Se è FEM o U15CSI l'arbitro è gestito dall'ente/CSI
  if (cleanCat === 'FEM' || cleanCat === 'U15CSI') return false;

  // Solo per queste categorie serve un NOSTRO arbitro (quindi restituendo true mostrerà 'Manca')
  const serveNostroArbitro = ['ESO', '2016', '2017'];
  if (serveNostroArbitro.includes(cleanCat)) {
    return true;
  }

  // Per tutte le altre categorie giovanili e senior l'arbitro lo manda la Federazione -> false (mostra 'FIP')
  return false;
}

// Verifica se una partita è priva di assegnazioni obbligatorie
export function isMissingRequirements(it) {
  if (it.status === 'annullata' || it.status === 'rinviata' || it.ghost) return false;
  
  const cleanCat = (it.cat || '').trim().toUpperCase();
  const isFem = cleanCat === 'FEM';
  
  if (!it.t1 || !it.t1.trim()) return true;
  if (!it.friendly && !isFem && (!it.t2 || !it.t2.trim())) return true;
  if (isRefereeNeeded(it.cat, it.friendly) && (!it.arb || !it.arb.trim())) return true;
  
  return false;
}

// Restituisce l'esito calcolato per il badge del punteggio
export function getMatchOutcome(it) {
  if (!it.score && !it.status) return null;
  
  let label = it.score ? it.score.trim() : '';
  let status = it.status || '';

  if (!status && label.includes('-')) {
    const [h, a] = label.split('-').map(x => parseInt(x.trim(), 10));
    if (!isNaN(h) && !isNaN(a)) {
      if (h > a) status = 'vinta';
      else if (h < a) status = 'persa';
      else status = 'sospesa';
    }
  }

  if (status === 'vinta') return { type: 'vinta', label: label ? `${label} (V)` : 'Vinta' };
  if (status === 'persa') return { type: 'persa', label: label ? `${label} (P)` : 'Persa' };
  if (status === 'sospesa') return { type: 'sospesa', label: label ? `${label} (S)` : 'Sospesa' };
  if (status === 'rinviata') return { type: 'rinviata', label: 'Rinviata' };
  if (status === 'annullata') return { type: 'annullata', label: 'Annullata' };

  return label ? { type: 'neutral', label } : null;
}

// Recupera il link del girone FIP registrato
export function getCategoryFipUrl(cat) {
  if (!cat || !state.fipLinks) return null;
  return state.fipLinks[cat.trim()] || null;
}

// Calcolo riepilogo mensile con esclusione automatica di placeholder (FIP, CSI)
export function computeRecapRows(monthKey) {
  const counts = {};
  const EXCLUDED_NAMES = ['fip', 'csi'];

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

  (state.items || [])
    .filter(i => i.date && i.date.startsWith(monthKey) && i.ghost && i.status !== 'annullata' && i.status !== 'rinviata')
    .forEach(i => {
      addRole(i.t1, 'p');
      addRole(i.t2, 'p');
      addRole(i.arb, 'p');
    });

  Object.keys(state.dayMeta || {})
    .filter(d => d.startsWith(monthKey))
    .forEach(d => {
      const meta = state.dayMeta[d];
      if (meta.ap === 'si' && meta.apNome) addRole(meta.apNome, 'a');
      if (meta.ch === 'si' && meta.chNome) addRole(meta.chNome, 'c');
    });

  return Object.values(counts).sort((a, b) => a.n.localeCompare(b.n));
}

// Converte orario HH:MM in minuti per comparazioni
export function timeToMinutes(t) {
  if (!t || !t.includes(':')) return -1;
  const [h, m] = t.split(':').map(Number);
  return h * 60 + m;
}

// Controllo sovrapposizioni e conflitti persone nello stesso orario/giorno
export function checkPersonRosterConflicts(excludeMatchId, date, time, t1, t2, arb, cat) {
  if (!date || !time) return [];
  const targetMins = timeToMinutes(time);
  if (targetMins === -1) return [];

  const EXCLUDED = ['fip', 'csi'];
  const people = [t1, t2, arb]
    .map(p => p ? p.trim() : '')
    .filter(p => p && !EXCLUDED.includes(p.toLowerCase()));

  if (!people.length) return [];

  const conflicts = [];
  const matchesSameDay = (state.items || []).filter(i => 
    i.id !== excludeMatchId && 
    i.date === date && 
    i.status !== 'annullata' && 
    i.status !== 'rinviata'
  );

  matchesSameDay.forEach(other => {
    const otherMins = timeToMinutes(other.time);
    if (otherMins === -1) return;

    if (Math.abs(targetMins - otherMins) < 90) {
      const otherPeople = [other.t1, other.t2, other.arb]
        .map(p => p ? p.trim().toLowerCase() : '')
        .filter(p => p && !EXCLUDED.includes(p));

      people.forEach(p => {
        if (otherPeople.includes(p.toLowerCase())) {
          conflicts.push(`⚠️ <b>${p}</b> è già impegnato/a alle <b>${other.time}</b> in: <i>${other.title || 'Altra gara'}</i>`);
        }
      });
    }
  });

  return Array.from(new Set(conflicts));
}

// Restituisce le partite in conflitto (usata in main.js)
export function findConflictingMatches(match) {
  const EXCLUDED = ['fip', 'csi'];

  // Se chiamata senza parametri (da main.js per generare la mappa di tutte le partite in conflitto)
  if (!match) {
    const activeMatches = (state.items || []).filter(i => 
      i.status !== 'annullata' && 
      i.status !== 'rinviata' && 
      i.date && 
      i.time
    );

    const conflictingList = [];
    const byDate = {};
    activeMatches.forEach(m => (byDate[m.date] ??= []).push(m));

    Object.keys(byDate).forEach(d => {
      const list = byDate[d];
      if (list.length < 2) return;

      for (let i = 0; i < list.length; i++) {
        for (let j = i + 1; j < list.length; j++) {
          const m1 = list[i];
          const m2 = list[j];
          const t1Mins = timeToMinutes(m1.time);
          const t2Mins = timeToMinutes(m2.time);

          if (Math.abs(t1Mins - t2Mins) < 90) {
            const p1 = [m1.t1, m1.t2, m1.arb].map(x => (x || '').trim().toLowerCase()).filter(x => x && !EXCLUDED.includes(x));
            const p2 = [m2.t1, m2.t2, m2.arb].map(x => (x || '').trim().toLowerCase()).filter(x => x && !EXCLUDED.includes(x));
            if (p1.some(p => p2.includes(p))) {
              conflictingList.push(m1, m2);
            }
          }
        }
      }
    });

    return conflictingList;
  }

  // Se chiamata con una singola partita come parametro
  if (!match.date || !match.time || match.status === 'annullata' || match.status === 'rinviata') {
    return [];
  }

  const targetMins = timeToMinutes(match.time);
  if (targetMins === -1) return [];

  const myPeople = [match.t1, match.t2, match.arb]
    .map(x => (x || '').trim().toLowerCase())
    .filter(x => x && !EXCLUDED.includes(x));

  if (!myPeople.length) return [];

  return (state.items || []).filter(other => {
    if (other.id === match.id || other.date !== match.date || other.status === 'annullata' || other.status === 'rinviata') {
      return false;
    }

    const otherMins = timeToMinutes(other.time);
    if (otherMins === -1 || Math.abs(targetMins - otherMins) >= 90) return false;

    const otherPeople = [other.t1, other.t2, other.arb]
      .map(x => (x || '').trim().toLowerCase())
      .filter(x => x && !EXCLUDED.includes(x));

    return myPeople.some(p => otherPeople.includes(p));
  });
}

// Raggruppa i conflitti orari del calendario
export function getConflictClusters() {
  const activeMatches = (state.items || []).filter(i => 
    i.status !== 'annullata' && 
    i.status !== 'rinviata' && 
    i.date && 
    i.time
  );

  const byDate = {};
  activeMatches.forEach(m => (byDate[m.date] ??= []).push(m));

  const clusters = [];
  const EXCLUDED = ['fip', 'csi'];

  Object.keys(byDate).forEach(d => {
    const list = byDate[d];
    if (list.length < 2) return;

    list.sort((a, b) => (a.time || '').localeCompare(b.time || ''));

    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const m1 = list[i];
        const m2 = list[j];
        const t1Mins = timeToMinutes(m1.time);
        const t2Mins = timeToMinutes(m2.time);

        if (Math.abs(t1Mins - t2Mins) < 90) {
          const p1 = [m1.t1, m1.t2, m1.arb].map(x => (x || '').trim().toLowerCase()).filter(x => x && !EXCLUDED.includes(x));
          const p2 = [m2.t1, m2.t2, m2.arb].map(x => (x || '').trim().toLowerCase()).filter(x => x && !EXCLUDED.includes(x));
          const shared = p1.filter(p => p2.includes(p));

          if (shared.length > 0) {
            let foundCluster = clusters.find(c => c.some(item => item.id === m1.id || item.id === m2.id));
            if (foundCluster) {
              if (!foundCluster.some(x => x.id === m1.id)) foundCluster.push(m1);
              if (!foundCluster.some(x => x.id === m2.id)) foundCluster.push(m2);
            } else {
              clusters.push([m1, m2]);
            }
          }
        }
      }
    }
  });

  return clusters;
}

// Restituisce un Set contenente gli ID di tutte le partite in conflitto
export function getConflictsMap() {
  const list = findConflictingMatches();
  return new Set(list.map(m => m.id));
}

// Verifica se la data/orario della partita è entro 24 ore da adesso (per allarmi imminenti)
export function isWithinOneDayOrLess(dateStr, timeStr) {
  if (!dateStr) return false;
  const time = timeStr && timeStr.includes(':') ? timeStr : '00:00';
  const targetDate = new Date(`${dateStr}T${time}:00`);
  if (isNaN(targetDate.getTime())) return false;

  const now = new Date();
  const diffMs = targetDate.getTime() - now.getTime();
  const diffHours = diffMs / (1000 * 60 * 60);

  return diffHours >= -3 && diffHours <= 24;
}

// Trova partite nelle prossime 48h con ruoli mancanti
export function getUrgentIncompleteMatches() {
  const now = new Date();
  const todayStr = iso(now);
  const twoDaysLater = new Date();
  twoDaysLater.setDate(now.getDate() + 2);
  const limitStr = iso(twoDaysLater);

  return (state.items || [])
    .filter(i => i.date >= todayStr && i.date <= limitStr && isMissingRequirements(i))
    .sort((a, b) => `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`));
}

// Trova partite rinviate ma ancora senza data di recupero
export function getPendingPostponedMatches() {
  return (state.items || []).filter(i => i.status === 'rinviata' && !i.postponedDate);
}
