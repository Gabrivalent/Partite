import { state } from './state.js';
import { isRefereeNeeded } from './rules.js';

let activeStatsTab = 'general';
let selectedTeamKey = null;
let selectedPersonName = null;

const BASE_MATCH_RATE = 10;
const FIXED_OC_RATE = 10;

function extractHomeTeam(rawTitle) {
  if (!rawTitle) return 'Altro';
  let title = rawTitle.replace(/\s+/g, ' ').trim();
  const parts = title.split(/\s*(?:[-–—]|\bvs\b|\bv\b)\s*/i);
  return parts[0]?.trim() || 'Altro';
}

function cleanName(raw) {
  if (!raw) return '';
  const cleaned = raw.replace(/\s+/g, ' ').trim();
  if (!cleaned) return '';

  const officialList = state.names || [];
  const found = officialList.find(n => n.trim().toLowerCase() === cleaned.toLowerCase());
  if (found) return found.trim();

  return cleaned
    .toLowerCase()
    .split(' ')
    .map(w => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

function getMatchCancellationType(m) {
  if (!m) return null;
  if (m.cancellata || m.annullata) return 'annullata';
  if (m.rinviata || m.sospesa) return 'rinviata';

  const status = (m.status || '').toLowerCase().trim();
  if (['annullata', 'cancellata'].includes(status)) return 'annullata';
  if (['rinviata', 'sospesa', 'recupero'].includes(status)) return 'rinviata';

  const textCheck = `${m.title || ''} ${m.notes || ''}`.toLowerCase();
  if (textCheck.includes('(annullata)') || textCheck.includes('(cancellata)')) return 'annullata';
  if (textCheck.includes('(rinviata)') || textCheck.includes('(sospesa)')) return 'rinviata';

  return null;
}

function isMatchClosed(m) {
  if (!m) return false;
  if (getMatchCancellationType(m)) return false;

  if (m.closed === true || m.chiusa === true || m.done === true || m.completed === true) return true;
  if (m.ghost === true || m.check === true || m.checked === true) return true;
  if ((m.status || '').toLowerCase().trim() === 'chiusa') return true;

  const res = getMatchResult(m, true);
  if (res && res.outcome !== 'da_giocare') return true;

  return false;
}

function getMatchResult(m, bypassClosedCheck = false) {
  if (!m) return { outcome: 'da_giocare', home: null, away: null, hasScore: false };

  if (!bypassClosedCheck) {
    const isClosed = (m.closed === true || m.chiusa === true || m.done === true || m.completed === true || m.ghost === true || m.check === true || m.checked === true || (m.status || '').toLowerCase().trim() === 'chiusa');
    const hasRawScore = !!(m.score && m.score.trim());
    const hasExplicitOutcome = !!(m.outcome || m.result || m.esito);
    if (!isClosed && !hasRawScore && !hasExplicitOutcome) {
      return { outcome: 'da_giocare', home: null, away: null, hasScore: false };
    }
  }

  if (m.score && typeof m.score === 'string') {
    const match = m.score.match(/(\d+)\s*[-–—:]\s*(\d+)/);
    if (match) {
      const home = parseInt(match[1], 10);
      const away = parseInt(match[2], 10);
      if (!isNaN(home) && !isNaN(away)) {
        if (home > away) return { outcome: 'vinta', home, away, hasScore: true };
        if (home < away) return { outcome: 'persa', home, away, hasScore: true };
        return { outcome: 'pareggio', home, away, hasScore: true };
      }
    }
  }

  const candidateStrings = [m.outcome, m.result, m.esito, m.score, m.status]
    .filter(Boolean)
    .map(s => String(s).toLowerCase().trim());

  for (const str of candidateStrings) {
    if (str === 'v' || str === 'vinta' || str === 'win' || str.startsWith('vin')) {
      return { outcome: 'vinta', home: null, away: null, hasScore: false };
    }
    if (str === 'p' || str === 'persa' || str === 'loss' || str.startsWith('per')) {
      return { outcome: 'persa', home: null, away: null, hasScore: false };
    }
  }

  return { outcome: 'da_giocare', home: null, away: null, hasScore: false };
}

function getPersonMultiplier(name) {
  if (!name) return 1.0;
  if (!state.molt) state.molt = {};
  
  let val = state.molt[name] ?? state.molt[cleanName(name)];
  if (val === undefined) {
    try {
      const saved = JSON.parse(localStorage.getItem('app_molt') || '{}');
      val = saved[name] ?? saved[cleanName(name)];
      if (val !== undefined) state.molt[name] = val;
    } catch (_) {}
  }
  const parsed = parseFloat(val);
  return isNaN(parsed) ? 1.0 : parsed;
}

function setPersonMultiplier(name, newMolt) {
  if (!name) return;
  const num = parseFloat(newMolt);
  if (isNaN(num) || num <= 0) return;

  if (!state.molt) state.molt = {};
  state.molt[name] = num;
  state.molt[cleanName(name)] = num;

  try {
    const saved = JSON.parse(localStorage.getItem('app_molt') || '{}');
    saved[name] = num;
    saved[cleanName(name)] = num;
    localStorage.setItem('app_molt', JSON.stringify(saved));
  } catch (_) {}
}

function showMultiplierModal(name, currentValue, onSave) {
  const existing = document.getElementById('statsMoltModalWrap');
  if (existing) existing.remove();

  const wrap = document.createElement('div');
  wrap.id = 'statsMoltModalWrap';
  wrap.style.cssText = `
    position: fixed;
    inset: 0;
    background: rgba(0, 0, 0, 0.72);
    backdrop-filter: blur(4px);
    z-index: 9999;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 16px;
  `;

  wrap.innerHTML = `
    <div style="background: #18191c; border: 1px solid rgba(255, 255, 255, 0.12); border-radius: 14px; width: 100%; max-width: 380px; padding: 22px; box-shadow: 0 20px 40px rgba(0,0,0,0.6); display: flex; flex-direction: column; gap: 14px;">
      <div>
        <h3 style="margin: 0; font-size: 17px; font-weight: 700; color: #fff;">Modifica Moltiplicatore</h3>
        <p style="margin: 4px 0 0; font-size: 13px; color: var(--mute);">Collaboratore: <b style="color: #eee;">${name}</b></p>
      </div>

      <div style="display: flex; flex-direction: column; gap: 6px;">
        <label for="moltInputField" style="font-size: 12px; color: var(--mute); font-weight: 600; text-transform: uppercase;">Coefficiente Gare</label>
        <input type="number" id="moltInputField" step="0.05" min="0.1" max="10" value="${currentValue}" style="background: rgba(255, 255, 255, 0.05); border: 1px solid rgba(255, 255, 255, 0.15); border-radius: 8px; color: #fff; font-size: 16px; font-weight: 700; padding: 10px 14px; outline: none; width: 100%; box-sizing: border-box;" />
      </div>

      <div style="display: flex; justify-content: flex-end; gap: 10px; margin-top: 6px;">
        <button type="button" id="moltCancelBtn" class="pill-btn-action" style="cursor: pointer; padding: 8px 16px; border-radius: 8px; font-size: 13px;">Annulla</button>
        <button type="button" id="moltSubmitBtn" style="cursor: pointer; padding: 8px 18px; border-radius: 8px; font-size: 13px; font-weight: 700; background: var(--accent, #3b82f6); color: #fff; border: none;">Salva</button>
      </div>
    </div>
  `;

  document.body.appendChild(wrap);

  const input = wrap.querySelector('#moltInputField');
  input.focus();
  input.select();

  const close = () => wrap.remove();

  wrap.querySelector('#moltCancelBtn').addEventListener('click', close);
  wrap.addEventListener('click', e => {
    if (e.target === wrap) close();
  });

  const confirmAction = () => {
    const val = parseFloat(input.value.replace(',', '.'));
    if (!isNaN(val) && val > 0) {
      onSave(val);
      close();
    } else {
      input.style.borderColor = '#ef4444';
    }
  };

  wrap.querySelector('#moltSubmitBtn').addEventListener('click', confirmAction);
  input.addEventListener('keydown', e => {
    if (e.key === 'Enter') confirmAction();
    if (e.key === 'Escape') close();
  });
}

function renderPieChartSVG(vinte, perse, incomplete, size = 64) {
  const total = vinte + perse + incomplete;
  if (!total) {
    return `<svg width="${size}" height="${size}" viewBox="0 0 36 36" style="transform: rotate(-90deg); flex-shrink: 0;">
      <circle cx="18" cy="18" r="15.915" fill="none" stroke="rgba(255,255,255,0.08)" stroke-width="4.5" />
    </svg>`;
  }

  const pVinte = (vinte / total) * 100;
  const pPerse = (perse / total) * 100;
  const pInc = (incomplete / total) * 100;

  const strokeVinte = `${pVinte} ${100 - pVinte}`;
  const strokePerse = `${pPerse} ${100 - pPerse}`;
  const strokeInc = `${pInc} ${100 - pInc}`;

  const offsetPerse = 100 - pVinte;
  const offsetInc = 100 - (pVinte + pPerse);

  return `
    <svg width="${size}" height="${size}" viewBox="0 0 36 36" style="transform: rotate(-90deg); flex-shrink: 0; border-radius: 50%;">
      <circle cx="18" cy="18" r="15.915" fill="none" stroke="rgba(255,255,255,0.05)" stroke-width="4.5" />
      ${pVinte > 0 ? `<circle cx="18" cy="18" r="15.915" fill="none" stroke="#22c55e" stroke-width="4.5" stroke-dasharray="${strokeVinte}" stroke-dashoffset="0" />` : ''}
      ${pPerse > 0 ? `<circle cx="18" cy="18" r="15.915" fill="none" stroke="#ef4444" stroke-width="4.5" stroke-dasharray="${strokePerse}" stroke-dashoffset="${offsetPerse}" />` : ''}
      ${pInc > 0 ? `<circle cx="18" cy="18" r="15.915" fill="none" stroke="#f59e0b" stroke-width="4.5" stroke-dasharray="${strokeInc}" stroke-dashoffset="${offsetInc}" />` : ''}
    </svg>
  `;
}

function getTop3(countsObj) {
  return Object.entries(countsObj)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3);
}

export function renderStatsView() {
  const container = document.getElementById('statsContainer');
  if (!container) return;

  const items = state.items || [];
  const dayMeta = state.dayMeta || {};
  const totalMatches = items.length;

  if (!totalMatches) {
    container.innerHTML = `<div style="text-align:center; padding: 40px; color: var(--mute);">Nessuna partita presente nell'archivio.</div>`;
    return;
  }

  let withScore = 0;
  let friendlyCount = 0;
  let incompleteCount = 0;
  const catStats = {};
  const personStats = {};
  const teamGroups = {};

  const initPerson = (name) => {
    const molt = getPersonMultiplier(name);
    personStats[name] ??= {
      name,
      molt,
      t1: 0,
      t2: 0,
      t: 0,
      a: 0,
      ap: 0,
      ch: 0,
      vinte: 0,
      perse: 0,
      total: 0,
      totalEuro: 0,
      months: {},
      matches: []
    };
    return personStats[name];
  };

  // Aperture e Chiusure
  Object.entries(dayMeta).forEach(([dateStr, meta]) => {
    const mKey = dateStr.slice(0, 7);

    if (meta.ap === 'si' && meta.apNome) {
      const name = cleanName(meta.apNome);
      if (name) {
        const p = initPerson(name);
        p.ap++;
        p.totalEuro += FIXED_OC_RATE;
        p.months[mKey] ??= { t1: 0, t2: 0, a: 0, ap: 0, ch: 0, total: 0, euro: 0 };
        p.months[mKey].ap++;
        p.months[mKey].euro += FIXED_OC_RATE;
      }
    }

    if (meta.ch === 'si' && meta.chNome) {
      const name = cleanName(meta.chNome);
      if (name) {
        const p = initPerson(name);
        p.ch++;
        p.totalEuro += FIXED_OC_RATE;
        p.months[mKey] ??= { t1: 0, t2: 0, a: 0, ap: 0, ch: 0, total: 0, euro: 0 };
        p.months[mKey].ch++;
        p.months[mKey].euro += FIXED_OC_RATE;
      }
    }
  });

  // Partite
  items.forEach(m => {
    const isFriendly = !!m.friendly;
    const cancelType = getMatchCancellationType(m);
    const isCancelled = !!cancelType;
    const isClosed = isMatchClosed(m);

    if (isFriendly) friendlyCount++;

    const cat = (m.cat || 'Altro').trim();
    catStats[cat] = (catStats[cat] || 0) + 1;

    const t1 = cleanName(m.t1);
    const t2 = cleanName(m.t2);
    const arb = cleanName(m.arb);

    const needRef = isRefereeNeeded(m.cat, isFriendly);
    const isIncomplete = !t1 || !t2 || (needRef && !arb);

    const res = getMatchResult(m);
    if (res && res.outcome !== 'da_giocare' && !isFriendly && !isCancelled) withScore++;
    if (isIncomplete && !isFriendly && !isCancelled) incompleteCount++;

    const mKey = (m.date || '').slice(0, 7);

    const registerMatchRole = (name, role) => {
      if (!name) return;
      const p = initPerson(name);

      const isPayable = isClosed && !isCancelled;
      const payout = isPayable ? (BASE_MATCH_RATE * p.molt) : 0;

      if (isPayable) {
        if (role === 't1') { p.t1++; p.t++; }
        if (role === 't2') { p.t2++; p.t++; }
        if (role === 'arb') { p.a++; }
        p.total++;
        p.totalEuro += payout;

        if (res.outcome === 'vinta') p.vinte++;
        else if (res.outcome === 'persa') p.perse++;

        p.months[mKey] ??= { t1: 0, t2: 0, a: 0, ap: 0, ch: 0, total: 0, euro: 0 };
        if (role === 't1') p.months[mKey].t1++;
        if (role === 't2') p.months[mKey].t2++;
        if (role === 'arb') p.months[mKey].a++;
        p.months[mKey].total++;
        p.months[mKey].euro += payout;
      }

      p.matches.push({ match: m, role, payout, result: res, cancelType, isClosed, isFriendly });
    };

    registerMatchRole(t1, 't1');
    registerMatchRole(t2, 't2');
    registerMatchRole(arb, 'arb');

    // Statistiche squadra
    if (!isFriendly && !isCancelled && isClosed) {
      const homeTeam = extractHomeTeam(m.title);
      const groupKey = m.cat ? `${homeTeam} (${m.cat.trim()})` : homeTeam;

      if (!teamGroups[groupKey]) {
        teamGroups[groupKey] = {
          key: groupKey,
          name: groupKey,
          total: 0,
          vinte: 0,
          perse: 0,
          incomplete: 0,
          ptsFatti: 0,
          ptsSubiti: 0,
          t1Counts: {},
          t2Counts: {},
          arbCounts: {},
          matches: []
        };
      }

      const g = teamGroups[groupKey];
      g.total++;
      g.matches.push({ match: m, result: res, isClosed, isFriendly });

      if (res.outcome === 'vinta') g.vinte++;
      else if (res.outcome === 'persa') g.perse++;

      if (res.home !== null && res.away !== null) {
        g.ptsFatti += res.home;
        g.ptsSubiti += res.away;
      }

      if (isIncomplete) g.incomplete++;

      if (t1) g.t1Counts[t1] = (g.t1Counts[t1] || 0) + 1;
      if (t2) g.t2Counts[t2] = (g.t2Counts[t2] || 0) + 1;
      if (arb) g.arbCounts[arb] = (g.arbCounts[arb] || 0) + 1;
    }
  });

  const sortedPersons = Object.entries(personStats).sort((a, b) => {
    if (b[1].totalEuro !== a[1].totalEuro) {
      return b[1].totalEuro - a[1].totalEuro;
    }
    return b[1].total - a[1].total;
  });

  const sortedCats = Object.entries(catStats).sort((a, b) => b[1] - a[1]);
  const sortedTeams = Object.values(teamGroups).sort((a, b) => b.total - a.total);

  let contentHtml = '';

  // 1. GENERALE
  if (activeStatsTab === 'general') {
    contentHtml = `
      <div style="display: flex; flex-direction: column; gap: 16px;">
        <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(140px, 1fr)); gap: 12px;">
          <div style="background: rgba(255,255,255,0.03); border: 1px solid rgba(255,255,255,0.07); border-radius: 12px; padding: 14px; text-align: center;">
            <div style="font-size: 26px; font-weight: 800; color: #fff;">${totalMatches}</div>
            <div style="font-size: 11px; color: var(--mute); text-transform: uppercase; margin-top: 2px;">Gare Totali</div>
          </div>
          <div style="background: rgba(255,255,255,0.03); border: 1px solid rgba(255,255,255,0.07); border-radius: 12px; padding: 14px; text-align: center;">
            <div style="font-size: 26px; font-weight: 800; color: #4ade80;">${withScore}</div>
            <div style="font-size: 11px; color: var(--mute); text-transform: uppercase; margin-top: 2px;">Ufficiali Giocate</div>
          </div>
          <div style="background: rgba(255,255,255,0.03); border: 1px solid rgba(255,255,255,0.07); border-radius: 12px; padding: 14px; text-align: center;">
            <div style="font-size: 26px; font-weight: 800; color: #f87171;">${incompleteCount}</div>
            <div style="font-size: 11px; color: var(--mute); text-transform: uppercase; margin-top: 2px;">Ufficiali Incomplete</div>
          </div>
          <div style="background: rgba(255,255,255,0.03); border: 1px solid rgba(255,255,255,0.07); border-radius: 12px; padding: 14px; text-align: center;">
            <div style="font-size: 26px; font-weight: 800; color: #60a5fa;">${friendlyCount}</div>
            <div style="font-size: 11px; color: var(--mute); text-transform: uppercase; margin-top: 2px;">Amichevoli</div>
          </div>
        </div>

        <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(320px, 1fr)); gap: 16px;">
          <div style="background: rgba(255,255,255,0.03); border: 1px solid rgba(255,255,255,0.08); border-radius: 12px; padding: 16px;">
            <h3 style="margin: 0 0 14px; font-size: 15px; color: #fff;">Distribuzione Categorie</h3>
            <div style="display: flex; flex-direction: column; gap: 10px;">
              ${sortedCats.map(([cat, count]) => {
                const pct = Math.round((count / (totalMatches || 1)) * 100);
                return `
                  <div>
                    <div style="display: flex; justify-content: space-between; font-size: 13px; margin-bottom: 4px;">
                      <span>${cat}</span>
                      <span style="color: var(--mute);">${count} (${pct}%)</span>
                    </div>
                    <div style="height: 6px; background: rgba(255,255,255,0.08); border-radius: 3px; overflow: hidden;">
                      <div style="width: ${pct}%; height: 100%; background: #3b82f6; border-radius: 3px;"></div>
                    </div>
                  </div>
                `;
              }).join('')}
            </div>
          </div>

          <div style="background: rgba(255,255,255,0.03); border: 1px solid rgba(255,255,255,0.08); border-radius: 12px; padding: 16px;">
            <h3 style="margin: 0 0 14px; font-size: 15px; color: #fff; display: flex; justify-content: space-between;">
              <span>Classifica Collaboratori</span>
              <span style="font-size: 12px; color: var(--mute); font-weight: normal;">Ordinati per compenso</span>
            </h3>
            <div style="display: flex; flex-direction: column; gap: 6px;">
              ${sortedPersons.slice(0, 10).map(([name, s]) => `
                <div style="display: flex; align-items: center; justify-content: space-between; padding: 7px 10px; background: rgba(255,255,255,0.02); border-radius: 6px;">
                  <span style="font-weight: 500; font-size: 13px;">${name}</span>
                  <div style="display: flex; align-items: center; gap: 10px; font-size: 12px;">
                    <span style="color: var(--mute);">🪑 ${s.t}</span>
                    <span style="color: var(--mute);">⚡ ${s.a}</span>
                    <span style="font-weight: 700; color: #4ade80;">${s.totalEuro.toFixed(2)} €</span>
                  </div>
                </div>
              `).join('')}
            </div>
          </div>
        </div>
      </div>
    `;
  }
  // 2. SQUADRE
  else if (activeStatsTab === 'teams') {
    if (selectedTeamKey && teamGroups[selectedTeamKey]) {
      const g = teamGroups[selectedTeamKey];
      const topT1 = getTop3(g.t1Counts);
      const topT2 = getTop3(g.t2Counts);
      const topArb = getTop3(g.arbCounts);

      const sortedMatches = [...g.matches].sort((a, b) => {
        const dCmp = (a.match.date || '').localeCompare(b.match.date || '');
        if (dCmp !== 0) return dCmp;
        return (a.match.time || '').localeCompare(b.match.time || '');
      });

      const playedCount = g.vinte + g.perse;
      const winRate = playedCount > 0 ? Math.round((g.vinte / playedCount) * 100) : 0;
      const diffPts = g.ptsFatti - g.ptsSubiti;

      contentHtml = `
        <div style="display: flex; flex-direction: column; gap: 16px;">
          <button type="button" id="teamBackBtn" class="pill-btn-action" style="align-self: flex-start; cursor: pointer;">
            ← Tutte le squadre
          </button>

          <div style="background: rgba(255,255,255,0.03); border: 1px solid rgba(255,255,255,0.08); border-radius: 12px; padding: 20px;">
            <div style="display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 16px; border-bottom: 1px solid rgba(255,255,255,0.06); padding-bottom: 18px;">
              <div>
                <h2 style="margin: 0; font-size: 20px; font-weight: 800; color: #fff;">${g.name}</h2>
                <div style="font-size: 13px; color: var(--mute); margin-top: 4px;">
                  ${g.total} gare ufficiali (casa) • <b>${winRate}%</b> vittorie su gare disputate
                </div>
              </div>

              <div style="display: flex; align-items: center; gap: 16px;">
                <div style="display: flex; gap: 8px;">
                  <span style="background: rgba(34,197,94,0.15); color: #4ade80; border: 1px solid rgba(34,197,94,0.3); border-radius: 6px; padding: 6px 12px; font-size: 13px; font-weight: 700;">
                    ${g.vinte} V
                  </span>
                  <span style="background: rgba(239,68,68,0.15); color: #f87171; border: 1px solid rgba(239,68,68,0.3); border-radius: 6px; padding: 6px 12px; font-size: 13px; font-weight: 700;">
                    ${g.perse} P
                  </span>
                  <span style="background: rgba(245,158,11,0.15); color: #fbbf24; border: 1px solid rgba(245,158,11,0.3); border-radius: 6px; padding: 6px 12px; font-size: 13px; font-weight: 700;">
                    ${g.incomplete} Inc.
                  </span>
                </div>
                ${renderPieChartSVG(g.vinte, g.perse, g.incomplete, 58)}
              </div>
            </div>

            <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 14px; margin-top: 16px;">
              <div style="background: rgba(255,255,255,0.02); padding: 12px 14px; border-radius: 8px;">
                <div style="color: var(--mute); font-weight: 600; font-size: 12px; margin-bottom: 8px;">📊 Bilancio Punti</div>
                <div style="display: flex; justify-content: space-between; font-size: 13px; margin-bottom: 4px;">
                  <span style="color: var(--mute);">Punti Segnati:</span>
                  <b style="color: #fff;">${g.ptsFatti}</b>
                </div>
                <div style="display: flex; justify-content: space-between; font-size: 13px; margin-bottom: 4px;">
                  <span style="color: var(--mute);">Punti Subiti:</span>
                  <b style="color: #fff;">${g.ptsSubiti}</b>
                </div>
                <div style="display: flex; justify-content: space-between; font-size: 13px; border-top: 1px solid rgba(255,255,255,0.06); padding-top: 4px; margin-top: 4px;">
                  <span style="color: var(--mute);">Differenza:</span>
                  <b style="color: ${diffPts >= 0 ? '#4ade80' : '#f87171'};">${diffPts > 0 ? '+' + diffPts : diffPts}</b>
                </div>
              </div>

              <div style="background: rgba(255,255,255,0.02); padding: 12px 14px; border-radius: 8px;">
                <div style="color: var(--mute); font-weight: 600; font-size: 12px; margin-bottom: 8px;">🪑 Top Tavolo 1</div>
                ${topT1.length ? topT1.map(([n, c]) => `
                  <div style="display: flex; justify-content: space-between; font-size: 13px; margin-bottom: 3px;">
                    <span style="color: #eee;">${n}</span><b style="color: var(--mute);">${c}</b>
                  </div>
                `).join('') : '<span style="color: var(--mute); font-size: 12px;">Nessuno</span>'}
              </div>

              <div style="background: rgba(255,255,255,0.02); padding: 12px 14px; border-radius: 8px;">
                <div style="color: var(--mute); font-weight: 600; font-size: 12px; margin-bottom: 8px;">🪑 Top Tavolo 2</div>
                ${topT2.length ? topT2.map(([n, c]) => `
                  <div style="display: flex; justify-content: space-between; font-size: 13px; margin-bottom: 3px;">
                    <span style="color: #eee;">${n}</span><b style="color: var(--mute);">${c}</b>
                  </div>
                `).join('') : '<span style="color: var(--mute); font-size: 12px;">Nessuno</span>'}
              </div>

              <div style="background: rgba(255,255,255,0.02); padding: 12px 14px; border-radius: 8px;">
                <div style="color: var(--mute); font-weight: 600; font-size: 12px; margin-bottom: 8px;">⚡ Top Arbitro</div>
                ${topArb.length ? topArb.map(([n, c]) => `
                  <div style="display: flex; justify-content: space-between; font-size: 13px; margin-bottom: 3px;">
                    <span style="color: #eee;">${n}</span><b style="color: var(--mute);">${c}</b>
                  </div>
                `).join('') : '<span style="color: var(--mute); font-size: 12px;">Nessuno</span>'}
              </div>
            </div>
          </div>

          <div style="background: rgba(255,255,255,0.03); border: 1px solid rgba(255,255,255,0.08); border-radius: 12px; padding: 18px;">
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 14px;">
              <h3 style="margin: 0; font-size: 15px; color: #fff;">Elenco Gare (dal passato al futuro)</h3>
              <span style="font-size: 12px; color: var(--mute);">${sortedMatches.length} partite</span>
            </div>

            <div style="display: flex; flex-direction: column; gap: 8px;">
              ${sortedMatches.map(({ match: m, result: res }) => {
                const hasScore = !!(m.score && m.score.trim());
                const hasFile = !!(m.fileData);

                let badgeHtml = `<span style="background: rgba(255,255,255,0.06); color: var(--mute); border-radius: 4px; padding: 4px 8px; font-size: 12px; font-weight: 700;">-</span>`;
                if (res.outcome === 'vinta') {
                  badgeHtml = `<span style="background: rgba(34,197,94,0.15); color: #4ade80; border: 1px solid rgba(34,197,94,0.3); border-radius: 4px; padding: 4px 8px; font-size: 12px; font-weight: 700;">V</span>`;
                } else if (res.outcome === 'persa') {
                  badgeHtml = `<span style="background: rgba(239,68,68,0.15); color: #f87171; border: 1px solid rgba(239,68,68,0.3); border-radius: 4px; padding: 4px 8px; font-size: 12px; font-weight: 700;">P</span>`;
                }

                const fileBtnHtml = hasFile
                  ? `<button type="button" class="pill-btn-sm" data-statfile="${m.id}" title="Apri referto allegato" style="padding: 5px 10px; cursor: pointer; background: rgba(59,130,246,0.2); border: 1px solid rgba(59,130,246,0.4); color: #93c5fd; font-size: 14px;">📄 Referto</button>`
                  : `<span style="padding: 5px 10px; opacity: 0.25; font-size: 14px; user-select: none;" title="Nessun referto allegato">📄 Referto</span>`;

                const friendlyBadge = m.friendly
                  ? `<span style="background: rgba(168, 85, 247, 0.15); color: #c084fc; border: 1px solid rgba(168, 85, 247, 0.35); border-radius: 4px; padding: 2px 7px; font-size: 11px; font-weight: 700; margin-left: 8px;" title="Amichevole">A</span>`
                  : '';

                const dateFmt = m.date ? new Date(m.date + 'T12:00').toLocaleDateString('it-IT', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }) : '';
                const t1Str = cleanName(m.t1);
                const t2Str = cleanName(m.t2);
                const arbStr = cleanName(m.arb);

                return `
                  <div style="display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; padding: 10px 14px; background: rgba(255,255,255,0.02); border-radius: 8px; border: 1px solid rgba(255,255,255,0.04); gap: 12px;">
                    <div style="flex: 1 1 300px; min-width: 220px;">
                      <div style="font-size: 14px; font-weight: 600; color: #fff; display: flex; align-items: center; flex-wrap: wrap;">
                        <span>${m.title || 'Partita'}</span>
                        ${friendlyBadge}
                      </div>
                      <div style="display: flex; align-items: center; gap: 10px; flex-wrap: wrap; font-size: 12px; color: var(--mute); margin-top: 4px;">
                        <span>📅 ${dateFmt} ${m.time ? '• ' + m.time : ''}</span>
                        <span>•</span>
                        <span title="Collaboratori designati">🪑 ${t1Str || '—'} / ${t2Str || '—'} ${arbStr ? `⚡ ${arbStr}` : ''}</span>
                      </div>
                    </div>

                    <div style="display: flex; align-items: center; gap: 10px;">
                      ${badgeHtml}
                      <span style="font-size: 13px; font-weight: 700; color: #fff; min-width: 56px; text-align: center;">
                        ${hasScore ? m.score.trim() : (res.outcome !== 'da_giocare' ? res.outcome.toUpperCase() : '<span style="color:var(--mute); font-weight:normal;">Da giocare</span>')}
                      </span>
                    </div>

                    <div style="flex-shrink: 0;">
                      ${fileBtnHtml}
                    </div>
                  </div>
                `;
              }).join('')}
            </div>
          </div>

        </div>
      `;
    } else {
      contentHtml = `
        <div style="display: flex; flex-direction: column; gap: 8px;">
          ${sortedTeams.map(t => `
            <div style="display: flex; align-items: center; justify-content: space-between; padding: 12px 16px; background: rgba(255,255,255,0.03); border: 1px solid rgba(255,255,255,0.06); border-radius: 10px;">
              <div>
                <div style="font-size: 15px; font-weight: 600; color: #fff;">${t.name}</div>
                <div style="font-size: 12px; color: var(--mute); margin-top: 2px;">${t.total} gare totali (${t.vinte}V - ${t.perse}P)</div>
              </div>
              <button type="button" class="pill-btn-sm" data-teamdetail="${encodeURIComponent(t.key)}" style="cursor: pointer; display: flex; align-items: center; gap: 4px;" title="Vedi grafici e Top 3">
                <span>Grafici &amp; Gare</span> ➔
              </button>
            </div>
          `).join('')}
        </div>
      `;
    }
  }
  // 3. COLLABORATORI
  else if (activeStatsTab === 'collaborators') {
    if (selectedPersonName && personStats[selectedPersonName]) {
      const p = personStats[selectedPersonName];

      const sortedMonths = Object.keys(p.months).sort().reverse();
      const sortedMatches = [...p.matches].sort((a, b) => {
        const dCmp = (a.match.date || '').localeCompare(b.match.date || '');
        if (dCmp !== 0) return dCmp;
        return (a.match.time || '').localeCompare(b.match.time || '');
      });

      contentHtml = `
        <div style="display: flex; flex-direction: column; gap: 16px;">
          <button type="button" id="personBackBtn" class="pill-btn-action" style="align-self: flex-start; cursor: pointer;">
            ← Tutti i collaboratori
          </button>

          <!-- TESTATA DETTAGLIO COLLABORATORE -->
          <div style="background: rgba(255,255,255,0.03); border: 1px solid rgba(255,255,255,0.08); border-radius: 12px; padding: 20px;">
            <div style="display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 16px; border-bottom: 1px solid rgba(255,255,255,0.06); padding-bottom: 18px;">
              
              <!-- A Sinistra: Nome, Moltiplicatore e Info quote -->
              <div>
                <h2 style="margin: 0; font-size: 22px; font-weight: 800; color: #fff;">${p.name}</h2>
                <div style="display: flex; align-items: center; gap: 8px; font-size: 13px; color: var(--mute); margin-top: 6px;">
                  <span>Moltiplicatore gare: <b style="color: #60a5fa; font-size: 14px;">x${p.molt.toFixed(2)}</b></span>
                  <button type="button" id="editMultiplierBtn" class="pill-btn-sm" style="padding: 3px 8px; font-size: 11px; cursor: pointer;" title="Cambia coefficiente moltiplicatore">✏️ Modifica</button>
                  <span>• Aperture/Chiusure: <b style="color: #fbbf24;">10€ fisse</b></span>
                </div>
              </div>

              <!-- Al Centro: Totale Vinte e Totale Perse -->
              <div style="display: flex; align-items: center; gap: 10px; margin: 0 auto 0 24px;">
                <div style="display: flex; align-items: center; gap: 8px; background: rgba(34,197,94,0.1); border: 1px solid rgba(34,197,94,0.25); border-radius: 10px; padding: 8px 14px;">
                  <span style="font-size: 12px; font-weight: 700; color: var(--mute); text-transform: uppercase;">Vinte</span>
                  <span style="font-size: 18px; font-weight: 800; color: #4ade80;">${p.vinte}</span>
                </div>
                <div style="display: flex; align-items: center; gap: 8px; background: rgba(239,68,68,0.1); border: 1px solid rgba(239,68,68,0.25); border-radius: 10px; padding: 8px 14px;">
                  <span style="font-size: 12px; font-weight: 700; color: var(--mute); text-transform: uppercase;">Perse</span>
                  <span style="font-size: 18px; font-weight: 800; color: #f87171;">${p.perse}</span>
                </div>
              </div>

              <!-- A Destra: Badge Totale Compensi -->
              <div style="text-align: right; background: rgba(34,197,94,0.1); border: 1px solid rgba(34,197,94,0.25); border-radius: 10px; padding: 10px 18px;">
                <div style="font-size: 11px; text-transform: uppercase; color: var(--mute); font-weight: 700;">Totale Compensi</div>
                <div style="font-size: 24px; font-weight: 800; color: #4ade80;">${p.totalEuro.toFixed(2)} €</div>
              </div>
            </div>

            <!-- Griglia Metriche Ruoli -->
            <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(130px, 1fr)); gap: 12px; margin-top: 16px;">
              <div style="background: rgba(255,255,255,0.02); padding: 12px; border-radius: 8px; text-align: center;">
                <div style="font-size: 11px; color: var(--mute); text-transform: uppercase; margin-bottom: 4px;">🪑 Tavolo 1</div>
                <div style="font-size: 20px; font-weight: 800; color: #fff;">${p.t1}</div>
              </div>
              <div style="background: rgba(255,255,255,0.02); padding: 12px; border-radius: 8px; text-align: center;">
                <div style="font-size: 11px; color: var(--mute); text-transform: uppercase; margin-bottom: 4px;">🪑 Tavolo 2</div>
                <div style="font-size: 20px; font-weight: 800; color: #fff;">${p.t2}</div>
              </div>
              <div style="background: rgba(255,255,255,0.02); padding: 12px; border-radius: 8px; text-align: center;">
                <div style="font-size: 11px; color: var(--mute); text-transform: uppercase; margin-bottom: 4px;">⚡ Arbitro</div>
                <div style="font-size: 20px; font-weight: 800; color: #fff;">${p.a}</div>
              </div>
              <div style="background: rgba(255,255,255,0.02); padding: 12px; border-radius: 8px; text-align: center;">
                <div style="font-size: 11px; color: var(--mute); text-transform: uppercase; margin-bottom: 4px;">🔑 Aperture (10€)</div>
                <div style="font-size: 20px; font-weight: 800; color: #60a5fa;">${p.ap}</div>
              </div>
              <div style="background: rgba(255,255,255,0.02); padding: 12px; border-radius: 8px; text-align: center;">
                <div style="font-size: 11px; color: var(--mute); text-transform: uppercase; margin-bottom: 4px;">🔒 Chiusure (10€)</div>
                <div style="font-size: 20px; font-weight: 800; color: #f59e0b;">${p.ch}</div>
              </div>
            </div>
          </div>

          <!-- SPACCATO PER MESE -->
          <div style="background: rgba(255,255,255,0.03); border: 1px solid rgba(255,255,255,0.08); border-radius: 12px; padding: 18px;">
            <h3 style="margin: 0 0 14px; font-size: 15px; color: #fff;">Riepilogo Compensi &amp; Incarichi per Mese</h3>
            
            <div style="display: flex; flex-direction: column; gap: 8px;">
              ${sortedMonths.map(mStr => {
                const pM = p.months[mStr] || { t1: 0, t2: 0, a: 0, ap: 0, ch: 0, total: 0, euro: 0 };
                const mDate = new Date(mStr + '-15T12:00');
                const mLabel = mDate.toLocaleDateString('it-IT', { month: 'long', year: 'numeric' });

                return `
                  <div style="display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; padding: 10px 14px; background: rgba(255,255,255,0.02); border-radius: 8px; border: 1px solid rgba(255,255,255,0.04); gap: 10px;">
                    <div>
                      <div style="font-size: 14px; font-weight: 600; color: #fff; text-transform: capitalize;">${mLabel}</div>
                      <div style="font-size: 12px; color: var(--mute); margin-top: 2px;">
                        ${pM.total} gare (🪑 ${pM.t1 + pM.t2} tav • ⚡ ${pM.a} arb)${pM.ap || pM.ch ? ` • 🔑 ${pM.ap} ap / 🔒 ${pM.ch} ch` : ''}
                      </div>
                    </div>
                    <div style="font-size: 15px; font-weight: 800; color: #4ade80;">
                      ${pM.euro.toFixed(2)} €
                    </div>
                  </div>
                `;
              }).join('')}
            </div>
          </div>

          <!-- ELENCO GARE DEL COLLABORATORE -->
          <div style="background: rgba(255,255,255,0.03); border: 1px solid rgba(255,255,255,0.08); border-radius: 12px; padding: 18px;">
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 14px;">
              <h3 style="margin: 0; font-size: 15px; color: #fff;">Tutte le Gare Assegnate</h3>
              <span style="font-size: 12px; color: var(--mute);">${sortedMatches.length} gare</span>
            </div>

            <div style="display: flex; flex-direction: column; gap: 8px;">
              ${sortedMatches.map(item => {
                const m = item.match;
                const res = item.result;
                const hasScore = !!(m.score && m.score.trim());
                const hasFile = !!(m.fileData);

                let badgeHtml = `<span style="background: rgba(255,255,255,0.06); color: var(--mute); border-radius: 4px; padding: 4px 8px; font-size: 12px; font-weight: 700;">-</span>`;
                
                if (item.cancelType === 'annullata') {
                  badgeHtml = `<span style="background: rgba(239,68,68,0.15); color: #f87171; border: 1px solid rgba(239,68,68,0.3); border-radius: 4px; padding: 4px 8px; font-size: 11px; font-weight: 700;">ANNULLATA</span>`;
                } else if (item.cancelType === 'rinviata') {
                  badgeHtml = `<span style="background: rgba(255,255,255,0.08); color: #cbd5e1; border: 1px solid rgba(255,255,255,0.15); border-radius: 4px; padding: 4px 8px; font-size: 11px; font-weight: 700;">RINVIATA</span>`;
                } else if (!item.isClosed) {
                  badgeHtml = `<span style="background: rgba(255,255,255,0.05); color: var(--mute); border-radius: 4px; padding: 4px 8px; font-size: 11px; font-weight: 600;">APERTA</span>`;
                } else if (res.outcome === 'vinta') {
                  badgeHtml = `<span style="background: rgba(34,197,94,0.15); color: #4ade80; border: 1px solid rgba(34,197,94,0.3); border-radius: 4px; padding: 4px 8px; font-size: 12px; font-weight: 700;">V</span>`;
                } else if (res.outcome === 'persa') {
                  badgeHtml = `<span style="background: rgba(239,68,68,0.15); color: #f87171; border: 1px solid rgba(239,68,68,0.3); border-radius: 4px; padding: 4px 8px; font-size: 12px; font-weight: 700;">P</span>`;
                }

                const fileBtnHtml = hasFile
                  ? `<button type="button" class="pill-btn-sm" data-statfile="${m.id}" title="Apri referto allegato" style="padding: 5px 10px; cursor: pointer; background: rgba(59,130,246,0.2); border: 1px solid rgba(59,130,246,0.4); color: #93c5fd; font-size: 14px;">📄 Referto</button>`
                  : `<span style="padding: 5px 10px; opacity: 0.25; font-size: 14px; user-select: none;" title="Nessun referto allegato">📄 Referto</span>`;

                const friendlyBadge = m.friendly
                  ? `<span style="background: rgba(168, 85, 247, 0.15); color: #c084fc; border: 1px solid rgba(168, 85, 247, 0.35); border-radius: 4px; padding: 2px 7px; font-size: 11px; font-weight: 700; margin-left: 8px;" title="Amichevole">A</span>`
                  : '';

                const dateFmt = m.date ? new Date(m.date + 'T12:00').toLocaleDateString('it-IT', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }) : '';
                const roleLabels = { t1: '🪑 Tavolo 1', t2: '🪑 Tavolo 2', arb: '⚡ Arbitro' };
                const roleLabel = roleLabels[item.role] || item.role;

                return `
                  <div style="display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; padding: 10px 14px; background: rgba(255,255,255,0.02); border-radius: 8px; border: 1px solid rgba(255,255,255,0.04); gap: 12px;">
                    <div style="flex: 1 1 300px; min-width: 220px;">
                      <div style="font-size: 14px; font-weight: 600; color: #fff; display: flex; align-items: center; flex-wrap: wrap;">
                        <span>${m.title || 'Partita'}</span>
                        ${friendlyBadge}
                      </div>
                      <div style="display: flex; align-items: center; gap: 10px; flex-wrap: wrap; font-size: 12px; color: var(--mute); margin-top: 4px;">
                        <span>📅 ${dateFmt} ${m.time ? '• ' + m.time : ''}</span>
                        <span>•</span>
                        <span style="color: #60a5fa; font-weight: 600;">${roleLabel}</span>
                        ${m.cat ? `<span>(${m.cat})</span>` : ''}
                      </div>
                    </div>

                    <div style="display: flex; align-items: center; gap: 10px;">
                      ${badgeHtml}
                      <span style="font-size: 13px; font-weight: 700; color: #fff; min-width: 56px; text-align: center;">
                        ${hasScore ? m.score.trim() : (res.outcome !== 'da_giocare' ? res.outcome.toUpperCase() : '<span style="color:var(--mute); font-weight:normal;">Da giocare</span>')}
                      </span>
                    </div>

                    <div style="display: flex; align-items: center; gap: 10px; flex-shrink: 0;">
                      <span style="font-size: 13px; font-weight: 700; color: ${item.payout > 0 ? '#4ade80' : 'var(--mute)'}; min-width: 50px; text-align: right;">
                        ${item.payout > 0 ? `+${item.payout.toFixed(2)} €` : '0.00 €'}
                      </span>
                      ${fileBtnHtml}
                    </div>
                  </div>
                `;
              }).join('')}
            </div>
          </div>

        </div>
      `;
    } else {
      contentHtml = `
        <div style="background: rgba(255,255,255,0.03); border: 1px solid rgba(255,255,255,0.08); border-radius: 12px; padding: 18px;">
          <h3 style="margin: 0 0 14px; font-size: 15px; color: #fff; display: flex; justify-content: space-between;">
            <span>Riepilogo Presenze Collaboratori</span>
            <span style="font-size: 12px; color: var(--mute); font-weight: normal;">Ordinati per compenso totale</span>
          </h3>
          <div style="display: flex; flex-direction: column; gap: 8px;">
            ${sortedPersons.map(([name, s]) => {
              return `
                <div style="display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; padding: 10px 14px; background: rgba(255,255,255,0.02); border-radius: 8px; border: 1px solid rgba(255,255,255,0.04); gap: 10px;">
                  <div>
                    <span style="font-weight: 600; font-size: 14px; color: #fff;">${name}</span>
                    <span style="font-size: 12px; color: var(--mute); margin-left: 8px;">(x${s.molt.toFixed(2)})</span>
                  </div>
                  <div style="display: flex; align-items: center; gap: 14px; font-size: 13px;">
                    <span style="color: var(--mute);">🪑 Tav: <b>${s.t}</b></span>
                    <span style="color: var(--mute);">⚡ Arb: <b>${s.a}</b></span>
                    ${s.ap || s.ch ? `<span style="color: var(--mute);">🔑 ${s.ap} / 🔒 ${s.ch}</span>` : ''}
                    <span style="font-weight: 700; color: #4ade80;">${s.totalEuro.toFixed(2)} €</span>
                    <button type="button" class="pill-btn-sm" data-persondetail="${encodeURIComponent(name)}" style="cursor: pointer;" title="Apri scheda completa">
                      Scheda ➔
                    </button>
                  </div>
                </div>
              `;
            }).join('')}
          </div>
        </div>
      `;
    }
  }

  container.innerHTML = `
    <div style="display: flex; flex-wrap: wrap; gap: 20px; width: 100%; max-width: 1400px; margin: 0 auto; align-items: flex-start; padding-bottom: 80px;">
      
      <!-- MENU LATERALE -->
      <aside style="flex: 0 0 210px; min-width: 190px; display: flex; flex-direction: column; gap: 6px;">
        <div style="font-size: 11px; font-weight: 700; color: var(--mute); text-transform: uppercase; margin-bottom: 4px; padding-left: 8px;">
          Sezioni
        </div>
        <button type="button" class="pill-btn-action" data-navtab="general" style="text-align: left; justify-content: flex-start; width: 100%; padding: 10px 14px; cursor: pointer; border-radius: 8px; ${activeStatsTab === 'general' ? 'background: var(--accent, #3b82f6); color: #fff; font-weight: 600;' : 'background: rgba(255,255,255,0.04); color: var(--ink);'}">
          🌐 Generali
        </button>
        <button type="button" class="pill-btn-action" data-navtab="teams" style="text-align: left; justify-content: flex-start; width: 100%; padding: 10px 14px; cursor: pointer; border-radius: 8px; ${activeStatsTab === 'teams' ? 'background: var(--accent, #3b82f6); color: #fff; font-weight: 600;' : 'background: rgba(255,255,255,0.04); color: var(--ink);'}">
          🏀 Squadre &amp; Categorie
        </button>
        <button type="button" class="pill-btn-action" data-navtab="collaborators" style="text-align: left; justify-content: flex-start; width: 100%; padding: 10px 14px; cursor: pointer; border-radius: 8px; ${activeStatsTab === 'collaborators' ? 'background: var(--accent, #3b82f6); color: #fff; font-weight: 600;' : 'background: rgba(255,255,255,0.04); color: var(--ink);'}">
          👥 Collaboratori
        </button>
      </aside>

      <!-- CONTENUTO PRINCIPALE -->
      <main style="flex: 1; min-width: 320px;">
        ${contentHtml}
      </main>

    </div>
  `;

  // Bind eventi
  container.querySelectorAll('[data-navtab]').forEach(btn => {
    btn.addEventListener('click', () => {
      activeStatsTab = btn.dataset.navtab;
      selectedTeamKey = null;
      selectedPersonName = null;
      renderStatsView();
    });
  });

  container.querySelectorAll('[data-teamdetail]').forEach(btn => {
    btn.addEventListener('click', () => {
      selectedTeamKey = decodeURIComponent(btn.dataset.teamdetail);
      renderStatsView();
    });
  });

  container.querySelectorAll('[data-persondetail]').forEach(btn => {
    btn.addEventListener('click', () => {
      selectedPersonName = decodeURIComponent(btn.dataset.persondetail);
      renderStatsView();
    });
  });

  document.getElementById('editMultiplierBtn')?.addEventListener('click', () => {
    if (!selectedPersonName) return;
    const current = getPersonMultiplier(selectedPersonName);
    showMultiplierModal(selectedPersonName, current, newVal => {
      setPersonMultiplier(selectedPersonName, newVal);
      renderStatsView();
    });
  });

  container.querySelectorAll('[data-statfile]').forEach(btn => {
    btn.addEventListener('click', e => {
      e.stopPropagation();
      const matchId = btn.dataset.statfile;
      const it = (state.items || []).find(x => x.id === matchId);
      if (it && it.fileData) {
        window.open(it.fileData, '_blank');
      }
    });
  });

  document.getElementById('teamBackBtn')?.addEventListener('click', () => {
    selectedTeamKey = null;
    renderStatsView();
  });

  document.getElementById('personBackBtn')?.addEventListener('click', () => {
    selectedPersonName = null;
    renderStatsView();
  });
}
