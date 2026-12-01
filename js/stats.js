import { state } from './state.js';
import { isRefereeNeeded } from './rules.js';

export function renderStatsView() {
  const container = document.getElementById('statsContainer');
  if (!container) return;

  const items = state.items || [];
  const totalMatches = items.length;

  // 1. Conteggi generali
  let withScore = 0;
  let friendlyCount = 0;
  let incompleteCount = 0;

  // 2. Statistiche per Categoria
  const catStats = {};

  // 3. Statistiche per Persona (Tavolo vs Arbitro)
  const personStats = {};

  items.forEach(m => {
    if (m.score && m.score.trim()) withScore++;
    if (m.friendly) friendlyCount++;

    const cat = m.cat || 'Altro';
    catStats[cat] = (catStats[cat] || 0) + 1;

    const needRef = isRefereeNeeded(m.cat, m.friendly);
    const isIncomplete = !m.t1 || !m.t2 || (needRef && !m.arb);
    if (isIncomplete) incompleteCount++;

    // Conteggio presenze ruoli
    if (m.t1) {
      personStats[m.t1] ??= { t: 0, a: 0, total: 0 };
      personStats[m.t1].t++;
      personStats[m.t1].total++;
    }
    if (m.t2) {
      personStats[m.t2] ??= { t: 0, a: 0, total: 0 };
      personStats[m.t2].t++;
      personStats[m.t2].total++;
    }
    if (m.arb) {
      personStats[m.arb] ??= { t: 0, a: 0, total: 0 };
      personStats[m.arb].a++;
      personStats[m.arb].total++;
    }
  });

  const sortedPersons = Object.entries(personStats)
    .sort((a, b) => b[1].total - a[1].total);

  const sortedCats = Object.entries(catStats)
    .sort((a, b) => b[1] - a[1]);

  container.innerHTML = `
    <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(140px, 1fr)); gap: 12px; margin-bottom: 20px;">
      <div style="background: rgba(255,255,255,0.04); border: 1px solid rgba(255,255,255,0.08); border-radius: 10px; padding: 14px; text-align: center;">
        <div style="font-size: 26px; font-weight: 700; color: #fff;">${totalMatches}</div>
        <div style="font-size: 12px; color: var(--mute); text-transform: uppercase;">Gare Totali</div>
      </div>
      <div style="background: rgba(255,255,255,0.04); border: 1px solid rgba(255,255,255,0.08); border-radius: 10px; padding: 14px; text-align: center;">
        <div style="font-size: 26px; font-weight: 700; color: #4ade80;">${withScore}</div>
        <div style="font-size: 12px; color: var(--mute); text-transform: uppercase;">Con Risultato</div>
      </div>
      <div style="background: rgba(255,255,255,0.04); border: 1px solid rgba(255,255,255,0.08); border-radius: 10px; padding: 14px; text-align: center;">
        <div style="font-size: 26px; font-weight: 700; color: #f87171;">${incompleteCount}</div>
        <div style="font-size: 12px; color: var(--mute); text-transform: uppercase;">Incomplete</div>
      </div>
      <div style="background: rgba(255,255,255,0.04); border: 1px solid rgba(255,255,255,0.08); border-radius: 10px; padding: 14px; text-align: center;">
        <div style="font-size: 26px; font-weight: 700; color: #60a5fa;">${friendlyCount}</div>
        <div style="font-size: 12px; color: var(--mute); text-transform: uppercase;">Amichevoli</div>
      </div>
    </div>

    <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(280px, 1fr)); gap: 16px;">
      <!-- Presenze per Persona -->
      <div style="background: rgba(255,255,255,0.03); border: 1px solid rgba(255,255,255,0.08); border-radius: 12px; padding: 16px;">
        <h3 style="margin: 0 0 14px; font-size: 15px; color: #fff; display: flex; justify-content: space-between;">
          <span>Classifica Presenze</span>
          <span style="font-size: 12px; color: var(--mute); font-weight: normal;">Tavolo / Arbitro</span>
        </h3>
        <div style="display: flex; flex-direction: column; gap: 8px;">
          ${sortedPersons.map(([name, s]) => `
            <div style="display: flex; align-items: center; justify-content: space-between; padding: 6px 10px; background: rgba(255,255,255,0.02); border-radius: 6px;">
              <span style="font-weight: 500; font-size: 14px;">${name}</span>
              <div style="display: flex; align-items: center; gap: 8px; font-size: 13px;">
                <span style="color: var(--mute);" title="Tavolo">🪑 ${s.t}</span>
                <span style="color: var(--mute);" title="Arbitro">⚡ ${s.a}</span>
                <span style="font-weight: 700; color: #fff; min-width: 24px; text-align: right;">${s.total}</span>
              </div>
            </div>
          `).join('')}
        </div>
      </div>

      <!-- Partite per Categoria -->
      <div style="background: rgba(255,255,255,0.03); border: 1px solid rgba(255,255,255,0.08); border-radius: 12px; padding: 16px;">
        <h3 style="margin: 0 0 14px; font-size: 15px; color: #fff;">Partite per Categoria</h3>
        <div style="display: flex; flex-direction: column; gap: 8px;">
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
    </div>
  `;
}
