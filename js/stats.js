import { state } from './state.js';
import { isRefereeNeeded } from './rules.js';

let activeStatsTab = 'general'; // 'general' | 'teams' | 'collaborators'
let selectedTeamKey = null;
let selectedPersonName = null;

// Estrae solo la squadra di casa (prima del trattino o vs)
function extractHomeTeam(rawTitle) {
  if (!rawTitle) return 'Altro';
  let title = rawTitle.replace(/\s+/g, ' ').trim();
  const parts = title.split(/\s*(?:[-–—]|\bvs\b|\bv\b)\s*/i);
  return parts[0]?.trim() || 'Altro';
}

// Normalizza i nomi con controllo su state.names o Title Case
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

// Calcolo esito e punteggio
function parseScore(scoreStr) {
  if (!scoreStr || typeof scoreStr !== 'string') return null;
  const match = scoreStr.match(/(\d+)\s*[-–—:]\s*(\d+)/);
  if (!match) return null;

  const home = parseInt(match[1], 10);
  const away = parseInt(match[2], 10);

  if (isNaN(home) || isNaN(away)) return null;
  let outcome = 'pareggio';
  if (home > away) outcome = 'vinta';
  else if (home < away) outcome = 'persa';

  return { home, away, outcome };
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

// Calcolo compenso unitario per partita
function getMatchPayout(item, role, multiplier = 1) {
  if (item.friendly) return 0; // Le amichevoli non generano gettone standard
  let base = 0;
  if (role === 'arb') {
    base = 15;
  } else if (role === 't1' || role === 't2') {
    base = 10;
  }
  return base * multiplier;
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

  // Mappa aperture e chiusure per collaboratore
  const ocCounts = {};
  Object.entries(dayMeta).forEach(([dateStr, meta]) => {
    const mKey = dateStr.slice(0, 7);
    if (meta.ap === 'si' && meta.apNome) {
      const name = cleanName(meta.apNome);
      if (name) {
        ocCounts[name] ??= { ap: 0, ch: 0, months: {} };
        ocCounts[name].ap++;
        (ocCounts[name].months[mKey] ??= { ap: 0, ch: 0 }).ap++;
      }
    }
    if (meta.ch === 'si' && meta.chNome) {
      const name = cleanName(meta.chNome);
      if (name) {
        ocCounts[name] ??= { ap: 0, ch: 0, months: {} };
        ocCounts[name].ch++;
        (ocCounts[name].months[mKey] ??= { ap: 0, ch: 0 }).ch++;
      }
    }
  });

  items.forEach(m => {
    const isFriendly = !!m.friendly;
    if (isFriendly) friendlyCount++;

    const cat = (m.cat || 'Altro').trim();
    catStats[cat] = (catStats[cat] || 0) + 1;

    const t1 = cleanName(m.t1);
    const t2 = cleanName(m.t2);
    const arb = cleanName(m.arb);

    const needRef = isRefereeNeeded(m.cat, isFriendly);
    const isIncomplete = !t1 || !t2 || (needRef && !arb);

    if (m.score && m.score.trim() && !isFriendly) withScore++;
    if (isIncomplete && !isFriendly) incompleteCount++;

    const mKey = (m.date || '').slice(0, 7);

    // Registrazione Ruoli Collaboratori
    const registerPersonRole = (name, role) => {
      if (!name) return;
      const molt = parseFloat(state.molt?.[name] || 1) || 1;
      const payout = getMatchPayout(m, role, molt);

      personStats[name] ??= {
        name,
        t1: 0,
        t2: 0,
        t: 0,
        a: 0,
        total: 0,
        totalEuro: 0,
        months: {},
        matches: []
      };

      const p = personStats[name];
      if (role === 't1') { p.t1++; p.t++; }
      if (role === 't2') { p.t2++; p.t++; }
      if (role === 'arb') { p.a++; }
      p.total++;
      p.totalEuro += payout;

      // Aggregazione mensile
      p.months[mKey] ??= { t1: 0, t2: 0, a: 0, total: 0, euro: 0 };
      if (role === 't1') p.months[mKey].t1++;
      if (role === 't2') p.months[mKey].t2++;
      if (role === 'arb') p.months[mKey].a++;
      p.months[mKey].total++;
      p.months[mKey].euro += payout;

      p.matches.push({ match: m, role, payout });
    };

    registerPersonRole(t1, 't1');
    registerPersonRole(t2, 't2');
    registerPersonRole(arb, 'arb');

    // STATISTICHE SQUADRA: no amichevoli
    if (!isFriendly) {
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
      g.matches.push(m);

      const parsed = parseScore(m.score);
      if (parsed) {
        if (parsed.outcome === 'vinta') g.vinte++;
        else if (parsed.outcome === 'persa') g.perse++;
        g.ptsFatti += parsed.home;
        g.ptsSubiti += parsed.away;
      }

      if (isIncomplete) g.incomplete++;

      if (t1) g.t1Counts[t1] = (g.t1Counts[t1] || 0) + 1;
      if (t2) g.t2Counts[t2] = (g.t2Counts[t2] || 0) + 1;
      if (arb) g.arbCounts[arb] = (g.arbCounts[arb] || 0) + 1;
    }
  });

  const sortedPersons = Object.entries(personStats).sort((a, b) => b[1].total - a[1].total);
  const sortedCats = Object.entries(catStats).sort((a, b) => b[1] - a[1]);
  const sortedTeams = Object.values(teamGroups).sort((a, b) => b.total - a.total);

  let contentHtml = '';

  // 1. PANORAMICA GENERALE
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
            <div style="font-size: 11px; color: var(--mute); text-transform: uppercase; margin-top: 2px;">Ufficiali con Risultato</div>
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
              <span style="font-size: 12px; color: var(--mute); font-weight: normal;">🪑 Tav / ⚡ Arb</span>
            </h3>
            <div style="display: flex; flex-direction: column; gap: 6px;">
              ${sortedPersons.slice(0, 10).map(([name, s]) => `
                <div style="display: flex; align-items: center; justify-content: space-between; padding: 7px 10px; background: rgba(255,255,255,0.02); border-radius: 6px;">
                  <span style="font-weight: 500; font-size: 13px;">${name}</span>
                  <div style="display: flex; align-items: center; gap: 8px; font-size: 12px;">
                    <span style="color: var(--mute);">🪑 ${s.t}</span>
                    <span style="color: var(--mute);">⚡ ${s.a}</span>
                    <span style="font-weight: 700; color: #fff;">${s.total}</span>
                  </div>
                </div>
              `).join('')}
            </div>
          </div>
        </div>
      </div>
    `;
  }
  // 2. SQUADRE & CATEGORIE
  else if (activeStatsTab === 'teams') {
    if (selectedTeamKey && teamGroups[selectedTeamKey]) {
      const g = teamGroups[selectedTeamKey];
      const topT1 = getTop3(g.t1Counts);
      const topT2 = getTop3(g.t2Counts);
      const topArb = getTop3(g.arbCounts);

      const sortedMatches = [...g.matches].sort((a, b) => {
        const dCmp = (a.date || '').localeCompare(b.date || '');
        if (dCmp !== 0) return dCmp;
        return (a.time || '').localeCompare(b.time || '');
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
              ${sortedMatches.map(m => {
                const parsed = parseScore(m.score);
                const hasScore = !!(m.score && m.score.trim());
                const hasFile = !!(m.fileData);

                let badgeHtml = `<span style="background: rgba(255,255,255,0.06); color: var(--mute); border-radius: 4px; padding: 4px 8px; font-size: 12px; font-weight: 700;">-</span>`;
                if (parsed) {
                  if (parsed.outcome === 'vinta') {
                    badgeHtml = `<span style="background: rgba(34,197,94,0.15); color: #4ade80; border: 1px solid rgba(34,197,94,0.3); border-radius: 4px; padding: 4px 8px; font-size: 12px; font-weight: 700;">V</span>`;
                  } else if (parsed.outcome === 'persa') {
                    badgeHtml = `<span style="background: rgba(239,68,68,0.15); color: #f87171; border: 1px solid rgba(239,68,68,0.3); border-radius: 4px; padding: 4px 8px; font-size: 12px; font-weight: 700;">P</span>`;
                  }
                }

                const fileBtnHtml = hasFile
                  ? `<button type="button" class="pill-btn-sm" data-statfile="${m.id}" title="Apri referto allegato" style="padding: 5px 10px; cursor: pointer; background: rgba(59,130,246,0.2); border: 1px solid rgba(59,130,246,0.4); color: #93c5fd; font-size: 14px;">📄 Referto</button>`
                  : `<span style="padding: 5px 10px; opacity: 0.25; font-size: 14px; user-select: none;" title="Nessun referto allegato">📄 Referto</span>`;

                const dateFmt = m.date ? new Date(m.date + 'T12:00').toLocaleDateString('it-IT', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }) : '';

                const t1Str = cleanName(m.t1);
                const t2Str = cleanName(m.t2);
                const arbStr = cleanName(m.arb);

                return `
                  <div style="display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; padding: 10px 14px; background: rgba(255,255,255,0.02); border-radius: 8px; border: 1px solid rgba(255,255,255,0.04); gap: 12px;">
                    <div style="flex: 1 1 300px; min-width: 220px;">
                      <div style="font-size: 14px; font-weight: 600; color: #fff;">
                        ${m.title || 'Partita'}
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
                        ${hasScore ? m.score.trim() : '<span style="color:var(--mute); font-weight:normal;">Da giocare</span>'}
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
  // 3. COLLABORATORI (Lista + Dettaglio singolo collaboratore)
  else if (activeStatsTab === 'collaborators') {
    if (selectedPersonName && personStats[selectedPersonName]) {
      const p = personStats[selectedPersonName];
      const oc = ocCounts[selectedPersonName] || { ap: 0, ch: 0, months: {} };
      const molt = parseFloat(state.molt?.[selectedPersonName] || 1) || 1;

      // Unisci tutti i mesi in cui il collaboratore ha gare o aperture/chiusure
      const allMonthsSet = new Set([...Object.keys(p.months), ...Object.keys(oc.months)]);
      const sortedMonths = Array.from(allMonthsSet).sort().reverse();

      // Ordina le partite dal passato al futuro (cronologico)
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
              <div>
                <h2 style="margin: 0; font-size: 22px; font-weight: 800; color: #fff;">${p.name}</h2>
                <div style="font-size: 13px; color: var(--mute); margin-top: 4px;">
                  Moltiplicatore attivo: <b style="color: #60a5fa;">x${molt.toFixed(2)}</b> • Totale presenze: <b>${p.total}</b>
                </div>
              </div>

              <!-- Badge Totale Compensi -->
              <div style="text-align: right; background: rgba(34,197,94,0.1); border: 1px solid rgba(34,197,94,0.25); border-radius: 10px; padding: 10px 18px;">
                <div style="font-size: 11px; text-transform: uppercase; color: var(--mute); font-weight: 700;">Totale Compensi</div>
                <div style="font-size: 24px; font-weight: 800; color: #4ade80;">${p.totalEuro.toFixed(2)} €</div>
              </div>
            </div>

            <!-- Griglia Metriche Ruoli & Struttura -->
            <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(140px, 1fr)); gap: 12px; margin-top: 16px;">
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
                <div style="font-size: 11px; color: var(--mute); text-transform: uppercase; margin-bottom: 4px;">🔑 Aperture</div>
                <div style="font-size: 20px; font-weight: 800; color: #60a5fa;">${oc.ap}</div>
              </div>
              <div style="background: rgba(255,255,255,0.02); padding: 12px; border-radius: 8px; text-align: center;">
                <div style="font-size: 11px; color: var(--mute); text-transform: uppercase; margin-bottom: 4px;">🔒 Chiusure</div>
                <div style="font-size: 20px; font-weight: 800; color: #f59e0b;">${oc.ch}</div>
              </div>
            </div>
          </div>

          <!-- SPACCATO PER MESE -->
          <div style="background: rgba(255,255,255,0.03); border: 1px solid rgba(255,255,255,0.08); border-radius: 12px; padding: 18px;">
            <h3 style="margin: 0 0 14px; font-size: 15px; color: #fff;">Riepilogo Compensi &amp; Turni per Mese</h3>
            
            <div style="display: flex; flex-direction: column; gap: 8px;">
              ${sortedMonths.map(mStr => {
                const pM = p.months[mStr] || { t1: 0, t2: 0, a: 0, total: 0, euro: 0 };
                const ocM = oc.months[mStr] || { ap: 0, ch: 0 };
                const mDate = new Date(mStr + '-15T12:00');
                const mLabel = mDate.toLocaleDateString('it-IT', { month: 'long', year: 'numeric' });

                return `
                  <div style="display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; padding: 10px 14px; background: rgba(255,255,255,0.02); border-radius: 8px; border: 1px solid rgba(255,255,255,0.04); gap: 10px;">
                    <div>
                      <div style="font-size: 14px; font-weight: 600; color: #fff; text-transform: capitalize;">${mLabel}</div>
                      <div style="font-size: 12px; color: var(--mute); margin-top: 2px;">
                        ${pM.total} gare (🪑 ${pM.t1 + pM.t2} tav • ⚡ ${pM.a} arb)${ocM.ap || ocM.ch ? ` • 🔑 ${ocM.ap} ap / 🔒 ${ocM.ch} ch` : ''}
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

          <!-- ELENCO CRONOLOGICO PARTITE DEL COLLABORATORE -->
          <div style="background: rgba(255,255,255,0.03); border: 1px solid rgba(255,255,255,0.08); border-radius: 12px; padding: 18px;">
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 14px;">
              <h3 style="margin: 0; font-size: 15px; color: #fff;">Tutte le Gare Assegnate</h3>
              <span style="font-size: 12px; color: var(--mute);">${sortedMatches.length} gare</span>
            </div>

            <div style="display: flex; flex-direction: column; gap: 8px;">
              ${sortedMatches.map(item => {
                const m = item.match;
                const parsed = parseScore(m.score);
                const hasScore = !!(m.score && m.score.trim());
                const hasFile = !!(m.fileData);

                let badgeHtml = `<span style="background: rgba(255,255,255,0.06); color: var(--mute); border-radius: 4px; padding: 4px 8px; font-size: 12px; font-weight: 700;">-</span>`;
                if (parsed) {
                  if (parsed.outcome === 'vinta') {
                    badgeHtml = `<span style="background: rgba(34,197,94,0.15); color: #4ade80; border: 1px solid rgba(34,197,94,0.3); border-radius: 4px; padding: 4px 8px; font-size: 12px; font-weight: 700;">V</span>`;
                  } else if (parsed.outcome === 'persa') {
                    badgeHtml = `<span style="background: rgba(239,68,68,0.15); color: #f87171; border: 1px solid rgba(239,68,68,0.3); border-radius: 4px; padding: 4px 8px; font-size: 12px; font-weight: 700;">P</span>`;
                  }
                }

                const fileBtnHtml = hasFile
                  ? `<button type="button" class="pill-btn-sm" data-statfile="${m.id}" title="Apri referto allegato" style="padding: 5px 10px; cursor: pointer; background: rgba(59,130,246,0.2); border: 1px solid rgba(59,130,246,0.4); color: #93c5fd; font-size: 14px;">📄 Referto</button>`
                  : `<span style="padding: 5px 10px; opacity: 0.25; font-size: 14px; user-select: none;" title="Nessun referto allegato">📄 Referto</span>`;

                const dateFmt = m.date ? new Date(m.date + 'T12:00').toLocaleDateString('it-IT', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }) : '';
                
                const roleLabels = { t1: '🪑 Tavolo 1', t2: '🪑 Tavolo 2', arb: '⚡ Arbitro' };
                const roleLabel = roleLabels[item.role] || item.role;

                return `
                  <div style="display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; padding: 10px 14px; background: rgba(255,255,255,0.02); border-radius: 8px; border: 1px solid rgba(255,255,255,0.04); gap: 12px;">
                    
                    <div style="flex: 1 1 300px; min-width: 220px;">
                      <div style="font-size: 14px; font-weight: 600; color: #fff;">
                        ${m.title || 'Partita'}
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
                        ${hasScore ? m.score.trim() : '<span style="color:var(--mute); font-weight:normal;">Da giocare</span>'}
                      </span>
                    </div>

                    <div style="display: flex; align-items: center; gap: 10px; flex-shrink: 0;">
                      <span style="font-size: 13px; font-weight: 700; color: #4ade80; min-width: 50px; text-align: right;">
                        +${item.payout.toFixed(2)} €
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
            <span style="font-size: 12px; color: var(--mute); font-weight: normal;">Clicca per visualizzare la scheda</span>
          </h3>
          <div style="display: flex; flex-direction: column; gap: 8px;">
            ${sortedPersons.map(([name, s]) => {
              const molt = parseFloat(state.molt?.[name] || 1) || 1;
              return `
                <div style="display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; padding: 10px 14px; background: rgba(255,255,255,0.02); border-radius: 8px; border: 1px solid rgba(255,255,255,0.04); gap: 10px;">
                  <div>
                    <span style="font-weight: 600; font-size: 14px; color: #fff;">${name}</span>
                    <span style="font-size: 12px; color: var(--mute); margin-left: 8px;">(x${molt.toFixed(2)})</span>
                  </div>
                  <div style="display: flex; align-items: center; gap: 14px; font-size: 13px;">
                    <span style="color: var(--mute);">🪑 Tav: <b>${s.t}</b></span>
                    <span style="color: var(--mute);">⚡ Arb: <b>${s.a}</b></span>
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

  // Layout contenitore a tutta larghezza con padding di respiro in fondo
  container.innerHTML = `
    <div style="display: flex; flex-wrap: wrap; gap: 20px; width: 100%; max-width: 1400px; margin: 0 auto; align-items: flex-start; padding-bottom: 80px;">
      
      <!-- MENU COLONNA LATERALE -->
      <aside style="flex: 0 0 210px; min-width: 190px; display: flex; flex-direction: column; gap: 6px; position: sticky; top: 16px;">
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

  // Listener navigazione schede laterali
  container.querySelectorAll('[data-navtab]').forEach(btn => {
    btn.addEventListener('click', () => {
      activeStatsTab = btn.dataset.navtab;
      selectedTeamKey = null;
      selectedPersonName = null;
      renderStatsView();
    });
  });

  // Listener apertura squadra
  container.querySelectorAll('[data-teamdetail]').forEach(btn => {
    btn.addEventListener('click', () => {
      selectedTeamKey = decodeURIComponent(btn.dataset.teamdetail);
      renderStatsView();
    });
  });

  // Listener apertura collaboratore
  container.querySelectorAll('[data-persondetail]').forEach(btn => {
    btn.addEventListener('click', () => {
      selectedPersonName = decodeURIComponent(btn.dataset.persondetail);
      renderStatsView();
    });
  });

  // Listener apertura referto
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

  // Listener pulsanti indietro
  document.getElementById('teamBackBtn')?.addEventListener('click', () => {
    selectedTeamKey = null;
    renderStatsView();
  });

  document.getElementById('personBackBtn')?.addEventListener('click', () => {
    selectedPersonName = null;
    renderStatsView();
  });
}
