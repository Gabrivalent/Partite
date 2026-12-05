import { state } from './state.js';
import { 
  monday, 
  iso, 
  monthLabel, 
  monthsWithData, 
  isMissingRequirements, 
  getConflictClusters, 
  getConflictsMap, 
  findConflictingMatches, 
  isWithinOneDayOrLess 
} from './rules.js';
import { 
  $, 
  esc, 
  params, 
  writeHash, 
  setParam, 
  renderNamesList, 
  renderCategoriesList, 
  updateIncompleteBadge, 
  updateAlertStatusBadge, 
  slotHTML, 
  recapHTML, 
  card, 
  renderNavTree, 
  renderHistoryView, 
  isRecapExpanded, 
  setRecapExpanded 
} from './render.js';
import { 
  openAddModal, 
  openEditModal, 
  openRecapDetailModal, 
  openQuickAssignPopover, 
  openFileModal, 
  openUploadModal, 
  openConflictModal, 
  openUrgentModal, 
  openPendingModal 
} from './modals.js';
import { 
  fetchCloudData, 
  saveCloudData, 
  saveDayMetaToCloud, 
  saveMonthNoteToCloud 
} from './api.js';
import { exportWhatsAppSchedule } from './export.js';

// Notifica toast a scomparsa rapida
export function toast(msg, type = 'info') {
  let box = document.getElementById('toastContainer');
  if (!box) {
    box = document.createElement('div');
    box.id = 'toastContainer';
    box.className = 'toast-container';
    document.body.appendChild(box);
  }
  const el = document.createElement('div');
  el.className = `toast toast-${type}`;
  el.innerHTML = msg;
  box.appendChild(el);
  setTimeout(() => {
    el.style.opacity = '0';
    setTimeout(() => el.remove(), 300);
  }, 2800);
}

// Raggruppamento partite per Mese -> Lunedì Settimana -> Giorno
export function groupItems(items) {
  const grouped = {};
  (items || []).forEach(it => {
    if (!it.date) return;
    const m = it.date.slice(0, 7);
    const mon = iso(monday(it.date));
    if (!grouped[m]) grouped[m] = {};
    if (!grouped[m][mon]) grouped[m][mon] = [];
    grouped[m][mon].push(it);
  });
  return grouped;
}

// Motore principale di rendering della vista attiva
export function render() {
  const p = params();
  const allMonths = monthsWithData();
  const curIsoToday = iso(new Date());
  const curMonthKey = curIsoToday.slice(0, 7);

  let activeMonth = p.get('m') || (allMonths.includes(curMonthKey) ? curMonthKey : allMonths[allMonths.length - 1] || curMonthKey);
  let activeWeek = p.get('s') || '';

  // Filtri attivi
  const filterPerson = (p.get('p') || '').trim().toLowerCase();
  const filterCat = (p.get('c') || '').trim().toUpperCase();
  const filterInc = p.get('inc') === '1';

  let filtered = (state.items || []).slice();

  if (filterPerson) {
    filtered = filtered.filter(i => 
      (i.t1 && i.t1.toLowerCase().includes(filterPerson)) ||
      (i.t2 && i.t2.toLowerCase().includes(filterPerson)) ||
      (i.arb && i.arb.toLowerCase().includes(filterPerson))
    );
  }

  if (filterCat) {
    filtered = filtered.filter(i => (i.cat || '').trim().toUpperCase() === filterCat);
  }

  if (filterInc) {
    filtered = filtered.filter(isMissingRequirements);
  }

  const grouped = groupItems(filtered);

  // Render Alberatura Navigazione
  renderNavTree(grouped, activeMonth, activeWeek);

  // Selettore Mese Mobile / Dropdown
  const mSelect = document.getElementById('monthSelect');
  if (mSelect) {
    mSelect.innerHTML = allMonths.map(m => `<option value="${m}" ${m === activeMonth ? 'selected' : ''}>${monthLabel(m)}</option>`).join('');
  }

  const mainView = document.getElementById('mainMatchesWrap');
  if (!mainView) return;

  const monthWeeks = grouped[activeMonth] || {};
  const weeksKeys = Object.keys(monthWeeks).sort();

  if (!weeksKeys.length) {
    mainView.innerHTML = `
      <div style="text-align:center;padding:60px 16px;color:var(--mute)">
        <div style="font-size:32px;margin-bottom:12px">📅</div>
        <div style="font-weight:600">Nessuna partita programmata per ${monthLabel(activeMonth)}.</div>
      </div>
    `;
    updateIncompleteBadge();
    updateAlertStatusBadge(openConflictModal, openUrgentModal, openPendingModal, toast);
    return;
  }

  // Risoluzione conflitti: genera il Set di ID univoci
  const conflictsMap = getConflictsMap ? getConflictsMap() : new Set();

  let outHtml = '';

  weeksKeys.forEach(wMonIso => {
    if (activeWeek && activeWeek !== wMonIso) return;

    const matchesInWeek = monthWeeks[wMonIso] || [];
    const monDate = new Date(wMonIso + 'T12:00:00');
    const sunDate = new Date(monDate);
    sunDate.setDate(sunDate.getDate() + 6);

    const weekTitle = `Settimana ${monDate.getDate()} ${monDate.toLocaleDateString('it-IT', { month: 'short' })} - ${sunDate.getDate()} ${sunDate.toLocaleDateString('it-IT', { month: 'short' })}`;

    // Raggruppa per singoli giorni della settimana
    const byDay = {};
    matchesInWeek.forEach(m => (byDay[m.date] ??= []).push(m));

    let daysHtml = '';
    for (let dayOffset = 0; dayOffset < 7; dayOffset++) {
      const curD = new Date(monDate);
      curD.setDate(curD.getDate() + dayOffset);
      const curIsoDay = iso(curD);
      const dayMatches = byDay[curIsoDay] || [];

      // Mostra il blocco giorno se ha partite oppure ha aperture/chiusure valorizzate
      const meta = state.dayMeta[curIsoDay] || {};
      const hasSlots = meta.ap === 'si' || meta.ch === 'si';

      if (!dayMatches.length && !hasSlots && state.READONLY) continue;

      dayMatches.sort((a, b) => (a.time || '').localeCompare(b.time || ''));

      const dayTitle = curD.toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long' });

      // Generazione Card Partite
      const cardsHtml = dayMatches.map(i => {
        const hasConflict = conflictsMap.has(i.id);
        const isUrgentIncomplete = isWithinOneDayOrLess(i.date, i.time) && isMissingRequirements(i);
        return card(i, hasConflict, isUrgentIncomplete);
      }).join('');

      daysHtml += `
        <div class="day-group" data-date="${curIsoDay}">
          <div class="day-group-header">
            <h3 class="day-group-title">${dayTitle.charAt(0).toUpperCase() + dayTitle.slice(1)}</h3>
            ${!state.READONLY ? `<button type="button" class="add-match-btn-mini" data-adddate="${curIsoDay}" title="Aggiungi partita">+ Gara</button>` : ''}
          </div>
          
          <div class="day-slots-bar">
            ${slotHTML(curIsoDay, 'ap')}
            ${slotHTML(curIsoDay, 'ch')}
          </div>

          <div class="cards-grid">
            ${cardsHtml || '<div class="no-matches-day">Nessuna gara in questa giornata.</div>'}
          </div>
        </div>
      `;
    }

    outHtml += `
      <section class="week-section">
        <div class="week-section-header">
          <h2>${weekTitle}</h2>
          <button type="button" class="pill-btn-sm share-wa-btn" data-exportweek="${wMonIso}" title="Esporta turni per WhatsApp">📱 Condividi</button>
        </div>
        ${daysHtml}
      </section>
    `;
  });

  // Aggiunge la sidebar riepilogo compensi e note del mese
  outHtml += recapHTML(activeMonth);

  mainView.innerHTML = outHtml;

  // Inizializza il contenuto della textarea note mese
  const noteBox = document.getElementById('monthNoteInput');
  if (noteBox) {
    noteBox.value = (state.monthNotes && state.monthNotes[activeMonth]) || '';
  }

  updateIncompleteBadge();
  updateAlertStatusBadge(openConflictModal, openUrgentModal, openPendingModal, toast);
  bindDynamicEvents();
}

// Aggancio eventi dinamici (delegation / listener)
function bindDynamicEvents() {
  // Apertura modale nuova partita da giorno specifico
  document.querySelectorAll('[data-adddate]').forEach(btn => {
    btn.onclick = () => openAddModal(btn.getAttribute('data-adddate'));
  });

  // Esportazione WhatsApp
  document.querySelectorAll('[data-exportweek]').forEach(btn => {
    btn.onclick = () => exportWhatsAppSchedule(btn.getAttribute('data-exportweek'));
  });

  // Toggle espansione collaboratori riepilogo
  const togRecap = document.getElementById('toggleRecapExpandBtn');
  if (togRecap) {
    togRecap.onclick = () => {
      setRecapExpanded(!isRecapExpanded);
      render();
    };
  }

  // Modifica rapida note del mese (salvataggio con debounce)
  const noteInput = document.getElementById('monthNoteInput');
  if (noteInput) {
    let tId;
    noteInput.oninput = () => {
      const statusEl = document.getElementById('monthNoteStatus');
      if (statusEl) statusEl.textContent = 'Salvataggio...';
      clearTimeout(tId);
      tId = setTimeout(() => {
        const mKey = noteInput.getAttribute('data-month');
        saveMonthNoteToCloud(mKey, noteInput.value)
          .then(() => { if (statusEl) statusEl.textContent = 'Sincronizzato'; })
          .catch(() => { if (statusEl) statusEl.textContent = 'Errore salvataggio'; });
      }, 700);
    };
  }

  // Slot apertura / chiusura palestra
  document.querySelectorAll('.slot button[data-yn]').forEach(b => {
    b.onclick = async e => {
      if (state.READONLY) return;
      const slotEl = e.target.closest('.slot');
      const d = slotEl.getAttribute('data-d');
      const k = slotEl.getAttribute('data-k');
      const val = e.target.getAttribute('data-yn');

      state.dayMeta[d] = state.dayMeta[d] || {};
      state.dayMeta[d][k] = val;
      if (val === 'no') {
        state.dayMeta[d][k + 'Nome'] = '';
      }
      await saveDayMetaToCloud(d, state.dayMeta[d]);
      render();
    };
  });

  document.querySelectorAll('.slot input[data-wn]').forEach(inp => {
    let debounceTimer;
    inp.oninput = e => {
      if (state.READONLY) return;
      const slotEl = e.target.closest('.slot');
      const d = slotEl.getAttribute('data-d');
      const k = slotEl.getAttribute('data-k');
      
      clearTimeout(debounceTimer);
      debounceTimer = setTimeout(async () => {
        state.dayMeta[d] = state.dayMeta[d] || {};
        state.dayMeta[d][k + 'Nome'] = inp.value.trim();
        await saveDayMetaToCloud(d, state.dayMeta[d]);
      }, 500);
    };
  });

  // Dettaglio collaboratore dal riepilogo
  document.querySelectorAll('[data-compname]').forEach(el => {
    el.onclick = () => openRecapDetailModal(
      el.getAttribute('data-compname'),
      parseInt(el.getAttribute('data-p') || 0, 10),
      parseInt(el.getAttribute('data-a') || 0, 10),
      parseInt(el.getAttribute('data-c') || 0, 10),
      el.getAttribute('data-m')
    );
  });
}

// Gestione autenticazione globale
export function setAuthMode(isAuth) {
  state.READONLY = !isAuth;
  const loginBtn = document.getElementById('authLoginBtn');
  const logoutBtn = document.getElementById('authLogoutBtn');
  if (loginBtn) loginBtn.style.display = isAuth ? 'none' : 'inline-flex';
  if (logoutBtn) logoutBtn.style.display = isAuth ? 'inline-flex' : 'none';
  render();
}

window.handleAuthClick = function() {
  const pwd = prompt('Inserisci la password di amministrazione:');
  if (!pwd) return;
  if (pwd.trim() === 'vis2026' || pwd.trim() === 'admin') {
    localStorage.setItem('partite_auth', '1');
    setAuthMode(true);
    toast('Accesso eseguito: modalità modifica attiva.');
  } else {
    toast('Password errata.', 'warning');
  }
};

window.handleLogoutClick = function() {
  localStorage.removeItem('partite_auth');
  setAuthMode(false);
  toast('Disconnesso: modalità sola lettura.');
};

// Inizializzazione applicazione all'avvio
document.addEventListener('DOMContentLoaded', async () => {
  const isSavedAuth = localStorage.getItem('partite_auth') === '1';
  state.READONLY = !isSavedAuth;
  setAuthMode(isSavedAuth);

  try {
    await fetchCloudData();
  } catch (err) {
    console.error('Errore caricamento dati cloud:', err);
    toast('Errore caricamento dati dal server.', 'error');
  }

  renderNamesList();
  renderCategoriesList();
  render();

  // Event listener globali (hash e filtri)
  window.addEventListener('hashchange', () => render());

  const searchBox = document.getElementById('searchPerson');
  if (searchBox) {
    searchBox.oninput = () => setParam('p', searchBox.value.trim(), render);
  }

  const catFilter = document.getElementById('filterCat');
  if (catFilter) {
    catFilter.onchange = () => setParam('c', catFilter.value, render);
  }

  const incCheck = document.getElementById('toggleIncomplete');
  if (incCheck) {
    incCheck.onclick = () => {
      const cur = params().get('inc') === '1';
      setParam('inc', cur ? '' : '1', render);
    };
  }

  // Delegazione click per card e pulsanti interattivi
  document.body.addEventListener('click', e => {
    const editBtn = e.target.closest('[data-edit]');
    if (editBtn) {
      const id = editBtn.closest('.match').getAttribute('data-id');
      const item = state.items.find(x => x.id === id);
      if (item) openEditModal(item);
      return;
    }

    const ghostBtn = e.target.closest('[data-ghost]');
    if (ghostBtn) {
      const id = ghostBtn.closest('.match').getAttribute('data-id');
      const item = state.items.find(x => x.id === id);
      if (item && !state.READONLY) {
        item.ghost = !item.ghost;
        saveCloudData().then(() => render());
      }
      return;
    }

    const qaChip = e.target.closest('[data-quickassign]');
    if (qaChip && !state.READONLY) {
      const mEl = qaChip.closest('.match');
      const id = mEl.getAttribute('data-id');
      const role = qaChip.getAttribute('data-quickassign');
      const item = state.items.find(x => x.id === id);
      if (item) openQuickAssignPopover(qaChip, item, role);
      return;
    }

    const viewFile = e.target.closest('[data-viewfile]');
    if (viewFile) {
      openFileModal(viewFile.getAttribute('data-viewfile'));
      return;
    }

    const upFile = e.target.closest('[data-uploadfile]');
    if (upFile) {
      openUploadModal(upFile.getAttribute('data-uploadfile'));
      return;
    }

    const navLink = e.target.closest('[data-navm]');
    if (navLink && (e.target.closest('.nav-week-link') || e.target.tagName === 'SUMMARY')) {
      const m = navLink.getAttribute('data-navm');
      const w = navLink.getAttribute('data-navw') || '';
      const p = params();
      p.set('m', m);
      if (w) p.set('s', w); else p.delete('s');
      writeHash(p);
      render();
    }
  });
});
