import { state } from './state.js';
import { isRefereeNeeded } from './rules.js';

let activeStatsTab = 'general'; // 'general' | 'teams' | 'collaborators'
let selectedTeamKey = null;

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

// Calcolo robusto esito: parsa stringhe punteggio tipo "78-65", "78 - 65", "78:65"
function determineOutcome(scoreStr) {
  if (!scoreStr || typeof scoreStr !== 'string') return null;
  const match = scoreStr.match(/(\d+)\s*[-–—:]\s*(\d+)/);
  if (!match) return null;

  const homeScore = parseInt(match[1], 10);
  const awayScore = parseInt(match[2], 10);

  if (isNaN(homeScore) || isNaN(awayScore)) return null;
  if (homeScore > awayScore) return 'vinta';
  if (homeScore < awayScore) return 'persa';
  return 'pareggio';
}

function renderPieChartSVG(vinte, perse, incomplete, size = 56) {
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

    [t1, t2].forEach(name => {
      if (name) {
        personStats[name] ??= { t: 0, a: 0, total: 0 };
        personStats[name].t++;
        personStats[name].total++;
      }
    });
    if (arb) {
      personStats[arb] ??= { t: 0, a: 0, total: 0 };
      personStats[arb].a++;
      personStats[arb].total++;
    }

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
          t1Counts: {},
          t2Counts: {},
          arbCounts: {},
          matches: []
        };
      }

      const g = teamGroups[groupKey];
      g.total++;
      g.matches.push(m);

      const outcome = determineOutcome(m.score);
      if (outcome === 'vinta') g.vinte++;
      else if (outcome === 'persa') g.perse++;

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

  if (activeStatsTab === 'general') {
    contentHtml = `
      <div style="display: flex; flex-direction: column; gap: 16px;">
        <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(130px, 1fr)); gap: 10px;">
          <div style="background: rgba(255,255,255,0.03); border: 1px solid rgba(255,255,255,0.07); border-radius: 10px; padding: 12px; text-align: center;">
            <div style="font-size: 24px; font-weight: 800; color: #fff;">${totalMatches}</div>
            <div style="font-size: 11px; color: var(--mute); text-transform: uppercase;">Gare Totali</div>
          </div>
          <div style="background: rgba(255,255,255,0.03); border: 1px solid rgba(255,255,255,0.07); border-radius: 10px; padding: 12px; text-align: center;">
            <div style="font-size: 24px; font-weight: 800; color: #4ade80;">${withScore}</div>
            <div style="font-size: 11px; color: var(--mute); text-transform: uppercase;">Ufficiali con Risultato</div>
          </div>
          <div style="background: rgba(255,255,255,0.03); border: 1px solid rgba(255,255,255,0.07); border-radius: 10px; padding: 12px; text-align: center;">
            <div style="font-size: 24px; font-weight: 800; color: #f87171;">${incompleteCount}</div>
            <div style="font-size: 11px; color: var(--mute); text-transform: uppercase;">Ufficiali Incomplete</div>
          </div>
          <div style="background: rgba(255,255,255,0.03); border: 1px solid rgba(255,255,255,0.07); border-radius: 10px; padding: 12px; text-align: center;">
            <div style="font-size: 24px; font-weight: 800; color: #60a5fa;">${friendlyCount}</div>
            <div style="font-size: 11px; color: var(--mute); text-transform: uppercase;">Amichevoli</div>
          </div>
        </div>

        <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(280px, 1fr)); gap: 16px;">
          <div style="background: rgba(255,255,255,0.03); border: 1px solid rgba(255,255,255,0.08); border-radius: 12px; padding: 16px;">
            <h3 style="margin: 0 0 14px; font-size: 14px; color: #fff;">Distribuzione Categorie</h3>
            <div style="display: flex; flex-direction: column; gap: 10px; max-height: 480px; overflow-y: auto; padding-right: 4px;">
              ${sortedCats.map(([cat, count]) => {
                const pct = Math.round((count / (totalMatches || 1)) * 100);
                return `
                  <div>
                    <div style="display: flex; justify-content: space-between; font-size: 12px; margin-bottom: 4px;">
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
            <h3 style="margin: 0 0 14px; font-size: 14px; color: #fff; display: flex; justify-content: space-between;">
              <span>Classifica Collaboratori</span>
              <span style="font-size: 11px; color: var(--mute); font-weight: normal;">🪑 Tav / ⚡ Arb</span>
            </h3>
            <div style="display: flex; flex-direction: column; gap: 6px; max-height: 480px; overflow-y: auto; padding-right: 4px;">
              ${sortedPersons.map(([name, s]) => `
                <div style="display: flex; align-items: center; justify-content: space-between; padding: 6px 10px; background: rgba(255,255,255,0.02); border-radius: 6px;">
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
  } else if (activeStatsTab === 'teams') {
    if (selectedTeamKey && teamGroups[selectedTeamKey]) {
      const g = teamGroups[selectedTeamKey];
      const topT1 = getTop3(g.t1Counts);
      const topT2 = getTop3(g.t2Counts);
      const topArb = getTop3(g.arbCounts);

      // Ordina le partite per data decrescente (dalla più recente)
      const sortedMatches = [...g.matches].sort((a, b) => (b.date || '').localeCompare(a.date || ''));

      contentHtml = `
        <div style="display: flex; flex-direction: column; gap: 14px;">
          <button type="button" id="teamBackBtn" class="pill-btn-action" style="align-self: flex-start; cursor: pointer;">
            ← Tutte le squadre
          </button>

          <!-- Card Riepilogo Squadra -->
          <div style="background: rgba(255,255,255,0.03); border: 1px solid rgba(255,255,255,0.08); border-radius: 12px; padding: 18px;">
            <div style="display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 14px; border-bottom: 1px solid rgba(255,255,255,0.06); padding-bottom: 14px;">
              <div>
                <h3 style="margin: 0; font-size: 18px; color: #fff;">${g.name}</h3>
                <div style="font-size: 12px; color: var(--mute); margin-top: 3px;">${g.total} gare ufficiali (casa)</div>
              </div>

              <div style="display: flex; align-items: center; gap: 14px;">
                <div style="display: flex; gap: 6px;">
                  <span style="background: rgba(34,197,94,0.15); color: #4ade80; border: 1px solid rgba(34,197,94,0.3); border-radius: 6px; padding: 5px 8px; font-size: 12px; font-weight: 700;">
                    ${g.vinte} V
                  </span>
                  <span style="background: rgba(239,68,68,0.15); color: #f87171; border: 1px solid rgba(239,68,68,0.3); border-radius: 6px; padding: 5px 8px; font-size: 12px; font-weight: 700;">
                    ${g.perse} P
                  </span>
                  <span style="background: rgba(245,158,11,0.15); color: #fbbf24; border: 1px solid rgba(245,158,11,0.3); border-radius: 6px; padding: 5px 8px; font-size: 12px; font-weight: 700;">
                    ${g.incomplete} Inc.
                  </span>
                </div>
                ${renderPieChartSVG(g.vinte, g.perse, g.incomplete, 52)}
              </div>
            </div>

            <!-- Top Ruoli -->
            <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 12px; margin-top: 14px;">
              <div style="background: rgba(255,255,255,0.02); padding: 10px; border-radius: 8px;">
                <div style="color: var(--mute); font-weight: 600; font-size: 12px; margin-bottom: 6px;">🪑 Top Tavolo 1</div>
                ${topT1.length ? topT1.map(([n, c]) => `
                  <div style="display: flex; justify-content: space-between; font-size: 12px; margin-bottom: 3px;">
                    <span>${n}</span><b>${c}</b>
                  </div>
                `).join('') : '<span style="color: var(--mute); font-size: 11px;">Nessuno</span>'}
              </div>

              <div style="background: rgba(255,255,255,0.02); padding: 10px; border-radius: 8px;">
                <div style="color: var(--mute); font-weight: 600; font-size: 12px; margin-bottom: 6px;">🪑 Top Tavolo 2</div>
                ${topT2.length ? topT2.map(([n, c]) => `
                  <div style="display: flex; justify-content: space-between; font-size: 12px; margin-bottom: 3px;">
                    <span>${n}</span><b>${c}</b>
                  </div>
                `).join('') : '<span style="color: var(--mute); font-size: 11px;">Nessuno</span>'}
              </div>

              <div style="background: rgba(255,255,255,0.02); padding: 10px; border-radius: 8px;">
                <div style="color: var(--mute); font-weight: 600; font-size: 12px; margin-bottom: 6px;">⚡ Top Arbitro</div>
                ${topArb.length ? topArb.map(([n, c]) => `
                  <div style="display: flex; justify-content: space-between; font-size: 12px; margin-bottom: 3px;">
                    <span>${n}</span><b>${c}</b>
                  </div>
                `).join('') : '<span style="color: var(--mute); font-size: 11px;">Nessuno</span>'}
              </div>
            </div>
          </div>

          <!-- LISTA PARTITE DELLA SQUADRA (con scroll rotella) -->
          <div style="background: rgba(255,255,255,0.03); border: 1px solid rgba(255,255,255,0.08); border-radius: 12px; padding: 16px;">
            <h3 style="margin: 0 0 12px; font-size: 15px; color: #fff; display: flex; justify-content: space-between;">
              <span>Elenco Gare</span>
              <span style="font-size: 12px; color: var(--mute); font-weight: normal;">${sortedMatches.length} partite</span>
            </h3>

            <div style="display: flex; flex-direction: column; gap: 6px; max-height: 420px; overflow-y: auto; padding-right: 6px;">
              ${sortedMatches.map(m => {
                const outcome = determineOutcome(m.score);
                const hasScore = !!(m.score && m.score.trim());
                const hasFile = !!(m.fileData);

                let badgeHtml = `<span style="background: rgba(255,255,255,0.06); color: var(--mute); border-radius: 4px; padding: 3px 6px; font-size: 11px; font-weight: 700;">-</span>`;
                if (outcome === 'vinta') {
                  badgeHtml = `<span style="background: rgba(34,197,94,0.15); color: #4ade80; border: 1px solid rgba(34,197,94,0.3); border-radius: 4px; padding: 3px 6px; font-size: 11px; font-weight: 700;">V</span>`;
                } else if (outcome === 'persa') {
                  badgeHtml = `<span style="background: rgba(239,68,68,0.15); color: #f87171; border: 1px solid rgba(239,68,68,0.3); border-radius: 4px; padding: 3px 6px; font-size: 11px; font-weight: 700;">P</span>`;
                }

                const fileBtnHtml = hasFile
                  ? `<button type="button" class="pill-btn-sm" data-statfile="${m.id}" title="Apri referto allegato" style="padding: 4px 8px; cursor: pointer; background: rgba(59,130,246,0.2); border: 1px solid rgba(59,130,246,0.4); color: #93c5fd;">📄</button>`
                  : `<span style="padding: 4px 8px; opacity: 0.2; font-size: 14px; user-select: none;" title="Nessun referto">📄</span>`;

                const dateFmt = m.date ? new Date(m.date + 'T12:00').toLocaleDateString('it-IT', { day: '2-digit', month: '2-digit', year: '2-digit' }) : '';

                return `
                  <div style="display: flex; align-items: center; justify-content: space-between; padding: 8px 12px; background: rgba(255,255,255,0.02); border-radius: 8px; border: 1px solid rgba(255,255,255,0.04); gap: 10px;">
                    
                    <!-- Dettagli Titolo e Data -->
                    <div style="flex: 1; min-width: 0;">
                      <div style="font-size: 13px; font-weight: 600; color: #eee; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">
                        ${m.title || 'Partita'}
                      </div>
                      <div style="font-size: 11px; color: var(--mute); margin-top: 2px;">
                        ${dateFmt} ${m.time ? '• ' + m.time : ''}
                      </div>
                    </div>

                    <!-- Esito e Punteggio -->
                    <div style="display: flex; align-items: center; gap: 8px; flex-shrink: 0;">
                      ${badgeHtml}
                      <span style="font-size: 12px; font-weight: 600; color: #fff; min-width: 48px; text-align: center;">
                        ${hasScore ? m.score.trim() : '<span style="color:var(--mute); font-weight:normal;">-</span>'}
                      </span>
                    </div>

                    <!-- Icona Referto -->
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
        <div style="display: flex; flex-direction: column; gap: 8px; max-height: calc(100vh - 160px); overflow-y: auto; padding-right: 6px;">
          ${sortedTeams.map(t => `
            <div style="display: flex; align-items: center; justify-content: space-between; padding: 10px 14px; background: rgba(255,255,255,0.03); border: 1px solid rgba(255,255,255,0.06); border-radius: 10px;">
              <div>
                <div style="font-size: 15px; font-weight: 600; color: #fff;">${t.name}</div>
                <div style="font-size: 12px; color: var(--mute); margin-top: 2px;">${t.total} gare totali (${t.vinte}V - ${t.perse}P)</div>
              </div>
              <button type="button" class="pill-btn-sm" data-teamdetail="${encodeURIComponent(t.key)}" style="cursor: pointer; display: flex; align-items: center; gap: 4px;" title="Vedi grafici e Top 3">
                <span>Grafici</span> ➔
              </button>
            </div>
          `).join('')}
        </div>
      `;
    }
  } else if (activeStatsTab === 'collaborators') {
    contentHtml = `
      <div style="background: rgba(255,255,255,0.03); border: 1px solid rgba(255,255,255,0.08); border-radius: 12px; padding: 16px;">
        <h3 style="margin: 0 0 12px; font-size: 15px; color: #fff; display: flex; justify-content: space-between;">
          <span>Riepilogo Presenze Collaboratori</span>
          <span style="font-size: 12px; color: var(--mute); font-weight: normal;">🪑 Tavolo / ⚡ Arbitro</span>
        </h3>
        <div style="display: flex; flex-direction: column; gap: 6px; max-height: calc(100vh - 210px); overflow-y: auto; padding-right: 6px;">
          ${sortedPersons.map(([name, s]) => `
            <div style="display: flex; align-items: center; justify-content: space-between; padding: 8px 12px; background: rgba(255,255,255,0.02); border-radius: 8px;">
              <span style="font-weight: 500; font-size: 13px;">${name}</span>
              <div style="display: flex; align-items: center; gap: 10px; font-size: 12px;">
                <span style="color: var(--mute);">🪑 Tav: <b>${s.t}</b></span>
                <span style="color: var(--mute);">⚡ Arb: <b>${s.a}</b></span>
                <span style="font-weight: 700; color: #fff; min-width: 28px; text-align: right;">Tot: ${s.total}</span>
              </div>
            </div>
          `).join('')}
        </div>
      </div>
    `;
  }

  container.innerHTML = `
    <div style="display: flex; flex-wrap: wrap; gap: 20px; max-width: 1080px; margin: 0 auto; align-items: flex-start;">
      
      <!-- MENU COLONNA LATERALE -->
      <aside style="flex: 0 0 200px; min-width: 180px; display: flex; flex-direction: column; gap: 6px; position: sticky; top: 12px;">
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
      <main style="flex: 1; min-width: 290px;">
        ${contentHtml}
      </main>

    </div>
  `;

  // Listener per cambio tab laterale
  container.querySelectorAll('[data-navtab]').forEach(btn => {
    btn.addEventListener('click', () => {
      activeStatsTab = btn.dataset.navtab;
      selectedTeamKey = null;
      renderStatsView();
    });
  });

  // Listener apertura dettaglio squadra
  container.querySelectorAll('[data-teamdetail]').forEach(btn => {
    btn.addEventListener('click', () => {
      selectedTeamKey = decodeURIComponent(btn.dataset.teamdetail);
      renderStatsView();
    });
  });

  // Listener apertura referto PDF / immagine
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

  // Listener tasto "← Tutte le squadre"
  document.getElementById('teamBackBtn')?.addEventListener('click', () => {
    selectedTeamKey = null;
    renderStatsView();
  });
}
