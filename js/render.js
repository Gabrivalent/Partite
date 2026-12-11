import { state } from './state.js';
import { 
  monday, 
  iso, 
  isMissingRequirements, 
  isRefereeNeeded, 
  getMatchOutcome, 
  getCategoryFipUrl, 
  computeRecapRows
} from './rules.js';

export const $ = s => document.querySelector(s);
export const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

const CAT_PALETTE = [
  { bg: 'rgba(37, 99, 235, 0.2)', text: '#93c5fd', border: 'rgba(59, 130, 246, 0.38)' },
  { bg: 'rgba(16, 185, 129, 0.2)', text: '#6ee7b7', border: 'rgba(16, 185, 129, 0.38)' },
  { bg: 'rgba(245, 158, 11, 0.2)', text: '#fcd34d', border: 'rgba(245, 158, 11, 0.38)' },
  { bg: 'rgba(168, 85, 247, 0.2)', text: '#d8b4fe', border: 'rgba(168, 85, 247, 0.38)' },
  { bg: 'rgba(236, 72, 153, 0.2)', text: '#f9a8d4', border: 'rgba(236, 72, 153, 0.38)' },
  { bg: 'rgba(6, 182, 212, 0.2)', text: '#67e8f9', border: 'rgba(6, 182, 212, 0.38)' },
  { bg: 'rgba(249, 115, 22, 0.2)', text: '#fdba74', border: 'rgba(249, 115, 22, 0.38)' },
  { bg: 'rgba(132, 204, 22, 0.2)', text: '#bef264', border: 'rgba(132, 204, 22, 0.38)' }
];

export function getCatBadgeStyle(cat) {
  if (!cat) return '';
  const clean = cat.trim().toUpperCase();
  const known = {
    'U19': 0, 'U17': 1, 'U15': 2, 'U14': 3, 'U13': 4, 'ESO': 5, '2016': 6, '2017': 7
  };
  let idx = known[clean];
  if (idx === undefined) {
    let hash = 0;
    for (let i = 0; i < clean.length; i++) {
      hash = clean.charCodeAt(i) + ((hash << 5) - hash);
    }
    idx = Math.abs(hash) % CAT_PALETTE.length;
  }
  const p = CAT_PALETTE[idx];
  return `background:${p.bg};color:${p.text};border-color:${p.border}`;
}

export function params() { 
  return new URLSearchParams(state.mem !== null ? state.mem : location.hash.slice(1)); 
}

export function writeHash(p) {
  const s = p.toString();
  const searchPart = window.location.search || '';
  try {
    history.replaceState(null, '', location.pathname + searchPart + (s ? '#' + s : ''));
    state.mem = null;
  } catch(e) {
    state.mem = s;
  }
}

export function setParam(k, v, onRender) {
  const p = params();
  v ? p.set(k, v) : p.delete(k);
  writeHash(p);
  if (onRender) onRender();
}

export function renderNamesList() {
  const dl = document.getElementById('namesList');
  if (dl) dl.innerHTML = state.names.map(n => `<option value="${esc(n)}">`).join('');
}

export function renderCategoriesList() {
  const dl = document.getElementById('categoriesList');
  if (dl) dl.innerHTML = state.categories.map(c => `<option value="${esc(c)}">${esc(c)}</option>`).join('');
  const sel = document.getElementById('filterCat');
  if (sel) {
    const cur = sel.value;
    sel.innerHTML = '<option value="">Tutte le categorie</option>' + state.categories.map(c => `<option value="${esc(c)}">${esc(c)}</option>`).join('');
    sel.value = state.categories.includes(cur) ? cur : '';
  }
}

export function updateIncompleteBadge() {
  const b = document.getElementById('incCount');
  if (!b) return;
  const count = state.items.filter(isMissingRequirements).length;
  b.textContent = count ? `(${count})` : '';
}

export function updateAlertStatusBadge(openConflicts, openUrgent, openPending, toast) {
  const btn = document.getElementById('conflictAlertBtn');
  const bNavIcon = document.getElementById('bNavAlertIcon');
  if (!btn) return;

  import('./rules.js').then(({ getConflictClusters, getUrgentIncompleteMatches, getPendingPostponedMatches }) => {
    const clusters = getConflictClusters();
    const clusterCount = clusters.length;
    const urgentIncomplete = getUrgentIncompleteMatches();
    const pendingPostponed = getPendingPostponedMatches();

    if (clusterCount > 0) {
      btn.className = 'alert-btn-standalone status-conflict';
      btn.textContent = `❗ ${clusterCount}`;
      btn.title = `${clusterCount} gruppo/i di partite in conflitto di orario! Clicca per risolvere.`;
      btn.onclick = openConflicts;
      if (bNavIcon) bNavIcon.textContent = `❗ ${clusterCount}`;
      return;
    }

    if (urgentIncomplete.length > 0) {
      btn.className = 'alert-btn-standalone status-urgent-incomplete';
      btn.textContent = `⚠️ ${urgentIncomplete.length}`;
      btn.title = `${urgentIncomplete.length} gara/e a meno di un giorno ancora con turni incompleti!`;
      btn.onclick = openUrgent;
      if (bNavIcon) bNavIcon.textContent = `⚠️ ${urgentIncomplete.length}`;
      return;
    }

    if (pendingPostponed.length > 0) {
      btn.className = 'alert-btn-standalone status-pending';
      btn.textContent = `⏳ ${pendingPostponed.length}`;
      btn.title = `${pendingPostponed.length} partita/e rinviata/e senza data di recupero. Clicca per gestire.`;
      btn.onclick = openPending;
      if (bNavIcon) bNavIcon.textContent = `⏳ ${pendingPostponed.length}`;
      return;
    }

    btn.className = 'alert-btn-standalone status-ok';
    btn.textContent = `✓`;
    btn.title = `Nessun conflitto o urgenza rilevata. Calendario regolare.`;
    btn.onclick = () => toast('Calendario regolare: nessun conflitto.');
    if (bNavIcon) bNavIcon.textContent = '✓';
  });
}

export function slotHTML(d, k) {
  const label = k === 'ap' ? 'Apertura' : 'Chiusura', wk = state.dayMeta[d] || {}, v = wk[k] || '';
  const nomeVal = wk[k+'Nome'] || '';
  return `<div class="slot" data-d="${d}" data-k="${k}"><span class="sl">${label}:</span>
    <div class="yn" role="group"><button data-yn="si" aria-pressed="${v === 'si'}">Sì</button><button data-yn="no" aria-pressed="${v === 'no'}">No</button></div>
    ${v === 'si' ? (state.READONLY ? `<span class="val clickable-person" data-quickperson="${esc(nomeVal)}" title="Filtra impegni di ${esc(nomeVal)}">${esc(nomeVal) || '—'}</span>` : `<input data-wn list="namesList" value="${esc(nomeVal)}" placeholder="Nome">`) : ''}</div>`;
}

export let isRecapExpanded = false;
export function setRecapExpanded(val) {
  isRecapExpanded = val;
}

export function recapHTML(m) {
  if (state.READONLY) return '';

  const rows = computeRecapRows(m).map(r => {
    const v = Object.assign({ p: 10, a: 10, c: 10 }, state.molt[r.n.toLowerCase()]);
    const tot = (r.p * v.p) + (r.a * v.a) + (r.c * v.c);
    return { ...r, tot };
  });

  // Ordina per compenso decrescente, e a parità in ordine alfabetico
  rows.sort((a, b) => (b.tot - a.tot) || a.n.localeCompare(b.n));

  const totalRows = rows.length;
  const visibleRows = isRecapExpanded ? rows : rows.slice(0, 5);
  const remainingCount = totalRows - 5;

  const itemsHtml = visibleRows.map(r => {
    const subText = `${r.p} part. • ${r.a + r.c} ap/ch`;
    
    return `<div class="recap-item-compact" data-compname="${esc(r.n)}" data-p="${r.p}" data-a="${r.a}" data-c="${r.c}" data-m="${m}" title="Clicca per aprire dettaglio">
      <div class="recap-item-left">
        <span class="recap-item-name">${esc(r.n)}</span>
        <span class="recap-item-sub">${subText}</span>
      </div>
      <span class="recap-item-amount">${r.tot}€</span>
    </div>`;
  }).join('');

  return `<aside class="recap" data-m="${m}">
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px">
      <h4>Riepilogo del mese</h4>
      <span style="font-size:11px;color:var(--mute)">${totalRows} collaboratori</span>
    </div>

    ${totalRows ? `<div class="recap-list-wrap">${itemsHtml}</div>` : '<p style="color:var(--mute);font-size:12px;margin:8px 0;">Nessun dato (partite con check ✓).</p>'}

    ${totalRows > 5 ? `
      <button type="button" id="toggleRecapExpandBtn" class="pill-btn-sm" style="width:100%;margin-top:8px;padding:6px 0;font-size:11px;font-weight:600;background:rgba(255,255,255,0.04);border:1px solid rgba(255,255,255,0.08);color:var(--ink);cursor:pointer;border-radius:6px;">
        ${isRecapExpanded ? 'Mostra meno ▴' : `Mostra tutti (altri ${remainingCount}) ▾`}
      </button>
    ` : ''}

    <div class="month-notes-box" style="margin-top:14px;padding-top:12px;border-top:1px solid rgba(255,255,255,0.08);display:flex;flex-direction:column;gap:6px;">
      <div style="display:flex;justify-content:space-between;align-items:center;">
        <span style="font-size:11px;font-weight:700;color:var(--mute);text-transform:uppercase;">📝 Note Mese</span>
        <span id="monthNoteStatus" style="font-size:10px;color:var(--mute);">Sincronizzato</span>
      </div>
      <textarea 
        id="monthNoteInput" 
        data-month="${m}"
        rows="3" 
        placeholder="Annotazioni mese (rimborsi, accordi, trasferte)..." 
        style="width:100%;box-sizing:border-box;background:rgba(0,0,0,0.3);border:1px solid rgba(255,255,255,0.12);border-radius:8px;color:#fff;font-size:12px;padding:8px 10px;outline:none;resize:vertical;font-family:inherit;line-height:1.4;"
      ></textarea>
    </div>
  </aside>`;
}

export function card(i, hasConflict, isUrgentIncomplete) {
  const isCancelled = i.status === 'annullata';
  const isPostponed = i.status === 'rinviata';
  const ghostOn = !state.READONLY && (!!i.ghost || isCancelled || isPostponed);
  const missingReq = isMissingRequirements(i);

  const cleanCat = (i.cat || '').trim().toUpperCase();
  const isFem = cleanCat === 'FEM';
  const isU15Csi = cleanCat === 'U15CSI';
  const isU13Csi = cleanCat === 'U13CSI';
  const isU12Csi = cleanCat === 'U12CSI';

  const t1Val = (i.t1 && i.t1.trim()) 
    ? `<span class="clickable-person" data-quickperson="${esc(i.t1.trim())}">${esc(i.t1.trim())}</span>`
    : '<span class="empty-req">Manca</span>';

  const t2Required = !i.friendly;
  let t2Val;
  if (isFem) {
    t2Val = '<span class="empty-opt">CSI</span>';
  } else if (i.t2 && i.t2.trim()) {
    t2Val = `<span class="clickable-person" data-quickperson="${esc(i.t2.trim())}">${esc(i.t2.trim())}</span>`;
  } else {
    t2Val = t2Required ? '<span class="empty-req">Manca</span>' : '<span class="empty-opt">—</span>';
  }

  const arbNeeded = isRefereeNeeded(i.cat, i.friendly);
  let arbVal;
  if (isFem || isU15Csi || isU13Csi || isU12Csi) {
    arbVal = '<span class="empty-opt">CSI</span>';
  } else if (i.arb && i.arb.trim()) {
    arbVal = `<span class="clickable-person" data-quickperson="${esc(i.arb.trim())}">${esc(i.arb.trim())}</span>`;
  } else {
    arbVal = arbNeeded ? '<span class="empty-req">Manca</span>' : '<span class="empty-opt">FIP</span>';
  }

  const catHtml = i.cat ? `<span class="cat-pill" style="${getCatBadgeStyle(i.cat)}">${esc(i.cat)}</span>` : '';
  const friendlyHtml = i.friendly ? `<span class="friendly-badge" title="Amichevole">A</span>` : '';

  // Badge Palestra: compatto, in linea senza andare a capo
  const gymVal = (i.gym || 'Piscine').trim();
  const gymBadgeHtml = gymVal 
    ? `<span class="gym-badge" style="background: rgba(20, 184, 166, 0.16); color: #2dd4bf; border: 1px solid rgba(20, 184, 166, 0.38); border-radius: 6px; padding: 2px 7px; font-size: 11px; font-weight: 700; white-space: nowrap; line-height: 1.2; display: inline-flex; align-items: center; letter-spacing: 0.3px;" title="Palestra: ${esc(gymVal)}">${esc(gymVal)}</span>` 
    : '';

  const outcome = getMatchOutcome(i);
  const scoreHtml = outcome ? `<span class="score-pill ${outcome.type}">${esc(outcome.label)}</span>` : '';

  // Niente link FIP per le amichevoli
  const fipUrl = getCategoryFipUrl(i.cat);
  const fipBtnHtml = (fipUrl && !i.friendly) 
    ? `<a href="${esc(fipUrl)}" target="_blank" rel="noopener noreferrer" class="fipBtn" title="Risultati FIP">🌐</a>` 
    : '';

  const hasFile = !!(i.fileData);
  const fileBtnHtml = hasFile
    ? `<button class="reportBtn has-file" data-viewfile="${i.id}" type="button" title="Visualizza Referto Gara">📄</button>`
    : `<button class="reportBtn no-file" data-uploadfile="${i.id}" type="button" title="Carica Referto Gara">📄</button>`;

  let badgeHtml = '';
  if (isCancelled) badgeHtml = `<div class="cancelled-badge">❌ CANCELLATA</div>`;
  else if (isPostponed) badgeHtml = `<div class="postponed-badge">🔄 RINVIATA ${i.postponedDate ? '➔ ' + i.postponedDate : '(Da def.)'}</div>`;
  else if (hasConflict && !state.READONLY) badgeHtml = `<div class="conflict-badge">⚠️ CONFLITTO</div>`;
  else if (isUrgentIncomplete && !state.READONLY) badgeHtml = `<div class="urgent-badge">⏰ INCOMPLETA</div>`;

  return `<div class="match${isCancelled ? ' cancelled' : (isPostponed ? ' postponed' : (ghostOn ? ' ghost' : ''))}${missingReq && !state.READONLY ? ' missing-t1' : ''}${hasConflict && !state.READONLY ? ' conflict-match' : ''}${isUrgentIncomplete && !state.READONLY ? ' urgent-incomplete' : ''}" data-id="${i.id}">
    ${badgeHtml}
    <div class="m-card-header">
      <div style="display:flex;align-items:center;gap:6px;min-width:0;overflow:hidden">
        <span class="m-time-pill">${i.time || '--:--'}</span>
        ${catHtml}
        ${friendlyHtml}
        ${gymBadgeHtml}
      </div>
      <div class="m-actions">
        ${fileBtnHtml}
        ${fipBtnHtml}
        ${scoreHtml}
        ${!state.READONLY && !isCancelled ? `<button class="ghostBtn" data-ghost aria-pressed="${!!i.ghost}" title="Esito / Check">✓</button>` : ''}
        ${!state.READONLY && !i.ghost && !isCancelled && !isPostponed ? `<button class="editBtn" data-edit title="Modifica">✏️</button>` : ''}
      </div>
    </div>
    
    <div class="m-title" title="${esc(i.title)}">${esc(i.title) || 'Partita senza titolo'}</div>

    <div class="m-roster-grid">
      <div class="m-roster-chip" data-quickassign="t1" title="Clicca per assegnare Tavolo 1">
        <span class="chip-lbl">Tavolo 1</span>
        <span class="chip-val">${t1Val}</span>
      </div>
      <div class="m-roster-chip"${isFem ? '' : ' data-quickassign="t2" title="Clicca per assegnare Tavolo 2"'}>
        <span class="chip-lbl">Tavolo 2</span>
        <span class="chip-val">${t2Val}</span>
      </div>
      <div class="m-roster-chip"${(isFem || isU15Csi) ? '' : ' data-quickassign="arb" title="Clicca per assegnare Arbitro"'}>
        <span class="chip-lbl">Arbitro</span>
        <span class="chip-val">${arbVal}</span>
      </div>
    </div>
  </div>`;
}

export function renderNavTree(groupedData, activeMonth, activeWeek) {
  const treeEl = document.getElementById('navTree');
  if (!treeEl) return;

  const data = groupedData || {};
  const years = {};
  Object.keys(data).sort().forEach(m => {
    const y = m.slice(0, 4);
    (years[y] ??= []).push(m);
  });

  const fmtMonth = mStr => new Date(mStr + '-15T12:00').toLocaleDateString('it-IT', { month: 'long' });

  let html = '';
  Object.keys(years).sort().forEach(y => {
    const monthsArr = years[y];
    const isYearOpen = monthsArr.includes(activeMonth);

    let monthsHtml = monthsArr.map(m => {
      const weeksMap = data[m] || {};
      const isCurMonth = m === activeMonth;
      const totGareMese = Object.values(weeksMap).reduce((acc, arr) => acc + arr.length, 0);

      const weeksHtml = Object.keys(weeksMap).sort().map(w => {
        const a = monday(w), b = new Date(a); b.setDate(b.getDate() + 6);
        const wCount = weeksMap[w].length;
        const isCurW = w === activeWeek;
        const wLabel = `${a.getDate()}/${a.getMonth() + 1} - ${b.getDate()}/${b.getMonth() + 1}`;

        return `<button type="button" class="nav-week-link${isCurW ? ' active-week' : ''}" data-navm="${m}" data-navw="${w}">
          <span>Sett. ${wLabel}</span>
          <span class="nav-badge-count">(${wCount})</span>
        </button>`;
      }).join('');

      return `<details class="nav-month${isCurMonth ? ' active-month' : ''}" data-navm="${m}" ${isCurMonth ? 'open' : ''}>
        <summary data-pickm="${m}">
          <span>${fmtMonth(m)}</span>
          <span class="nav-badge-count" style="margin-left:auto">(${totGareMese})</span>
        </summary>
        <div class="nav-weeks-list">
          ${weeksHtml}
        </div>
      </details>`;
    }).join('');

    html += `<details class="nav-year" ${isYearOpen ? 'open' : ''}>
      <summary><span>${y}</span></summary>
      <div>${monthsHtml}</div>
    </details>`;
  });

  treeEl.innerHTML = html;
}

export function renderHistoryView(filterQuery = '') {
  const wrap = document.getElementById('historyListWrap');
  if (!wrap) return;

  const q = filterQuery.toLowerCase().trim();
  const list = (state.history || []).filter(e => !q || (e.text || '').toLowerCase().includes(q));

  if (!list.length) {
    wrap.innerHTML = '<p style="color:var(--mute);text-align:center;padding:48px 16px;font-weight:600">Nessuna modifica registrata.</p>';
    return;
  }

  const icons = {
    add: '➕',
    edit: '✏️',
    status: '🏁',
    del: '🗑️',
    import: '📥'
  };

  const groups = {};
  list.forEach(item => {
    const d = new Date(item.ts);
    const dayKey = d.toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
    (groups[dayKey] ??= []).push(item);
  });

  wrap.innerHTML = Object.keys(groups).map(day => `
    <div class="history-day-group">
      <div class="history-day-title">${day.charAt(0).toUpperCase() + day.slice(1)}</div>
      ${groups[day].map(item => {
        const timeStr = new Date(item.ts).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });
        return `
          <div class="history-entry-row">
            <div class="history-entry-left">
              <span class="history-badge-icon">${icons[item.type] || '📝'}</span>
              <span>${esc(item.text)}</span>
            </div>
            <div class="history-entry-right">${timeStr}</div>
          </div>
        `;
      }).join('')}
    </div>
  `).join('');
}
