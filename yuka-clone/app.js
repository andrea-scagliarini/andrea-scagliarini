(() => {
'use strict';
const $ = s => document.querySelector(s);
const OFF = 'https://world.openfoodfacts.org';
const OBF = 'https://world.openbeautyfacts.org';
const FIELDS = 'code,product_name,brands,quantity,image_front_small_url,image_front_url,nutriscore_grade,nutriscore_score,nutrition_grades,nova_group,nutriments,additives_tags,labels_tags,categories_tags,categories,ingredients_text,ingredients_text_it,countries_tags';
const store = {
  get: (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } },
  set: (k, v) => localStorage.setItem(k, JSON.stringify(v)),
};
let current = null, stream = null, scanning = false, lastView = 'scan';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function toast(m) { const t = $('#toast'); t.textContent = m; t.classList.add('show'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('show'), 2400); }

// ---------- navigation ----------
const titles = { scan: 'Scansiona', search: 'Cerca', history: 'Cronologia', favs: 'Preferiti', product: 'Prodotto' };
function show(v) {
  document.querySelectorAll('.view').forEach(e => e.classList.toggle('active', e.id === 'view-' + v));
  document.querySelectorAll('#tabs button').forEach(b => b.classList.toggle('on', b.dataset.view === v));
  $('#title').textContent = titles[v];
  $('#backBtn').hidden = $('#favBtn').hidden = v !== 'product';
  if (v !== 'product') lastView = v;
  if (v !== 'scan') stopCam();
  if (v === 'history') renderHistory();
  if (v === 'favs') renderFavs();
  window.scrollTo(0, 0);
}
document.querySelectorAll('#tabs button').forEach(b => b.onclick = () => show(b.dataset.view));
$('#backBtn').onclick = () => show(lastView);

// ---------- camera / barcode ----------
async function startCam() {
  if (scanning) return;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false });
  } catch (e) { $('#scanMsg').textContent = 'Fotocamera non disponibile: usa l\'inserimento manuale.'; return; }
  const v = $('#video'); v.srcObject = stream; await v.play();
  scanning = true; $('#camBtn').hidden = true; $('#scanMsg').textContent = 'Cerco un codice a barre…';
  let detect;
  if ('BarcodeDetector' in window) {
    const d = new BarcodeDetector({ formats: ['ean_13', 'ean_8', 'upc_a', 'upc_e'] });
    detect = () => d.detect(v).then(r => r[0]?.rawValue);
  } else {
    try {
      const { BrowserMultiFormatReader } = await import('https://cdn.jsdelivr.net/npm/@zxing/browser@0.1.5/+esm');
      const reader = new BrowserMultiFormatReader();
      const c = document.createElement('canvas');
      detect = async () => {
        c.width = v.videoWidth; c.height = v.videoHeight; c.getContext('2d').drawImage(v, 0, 0);
        try { return reader.decodeFromCanvas(c).getText(); } catch { return null; }
      };
    } catch { $('#scanMsg').textContent = 'Scanner non supportato: usa l\'inserimento manuale.'; stopCam(); return; }
  }
  (async function loop() {
    while (scanning) {
      try { const code = await detect(); if (code) { navigator.vibrate?.(60); stopCam(); lookup(code); return; } } catch {}
      await new Promise(r => setTimeout(r, 250));
    }
  })();
}
function stopCam() {
  scanning = false; stream?.getTracks().forEach(t => t.stop()); stream = null;
  $('#camBtn').hidden = false;
}
$('#camBtn').onclick = startCam;
$('#manualForm').onsubmit = e => { e.preventDefault(); const c = $('#manualCode').value.trim(); if (/^\d{6,14}$/.test(c)) lookup(c); else toast('Codice non valido'); };

// ---------- API ----------
async function getJSON(url) { const r = await fetch(url); if (!r.ok) throw new Error(r.status); return r.json(); }
async function fetchProduct(code) {
  try { const j = await getJSON(`${OFF}/api/v2/product/${code}.json?fields=${FIELDS}`); if (j.status === 1) return j.product; } catch {}
  try { const j = await getJSON(`${OBF}/api/v2/product/${code}.json`); if (j.status === 1) { j.product.__beauty = true; return j.product; } } catch {}
  return null;
}
async function lookup(code) {
  show('product'); $('#product').innerHTML = '<div class="spin">Analisi in corso…</div>';
  const p = await fetchProduct(code);
  if (!p) { $('#product').innerHTML = `<div class="card"><h3>Prodotto non trovato</h3><p>Il codice <b>${esc(code)}</b> non è presente nel database Open Food Facts. Puoi aggiungerlo su <a href="https://world.openfoodfacts.org/cgi/product.pl?code=${esc(code)}" target="_blank" rel="noopener">openfoodfacts.org</a>.</p></div>`; return; }
  p.code = p.code || code; renderProduct(p, true);
}

// ---------- rendering ----------
const levelText = { ex: 'Ottimo', good: 'Buono', med: 'Medio', bad: 'Elevato', na: '' };
function critRow(c) {
  const lvl = c.kind === 'neg' ? c.level : (c.level === 'na' ? 'med' : c.level);
  const cls = { ex: 'c-ex', good: 'c-good', med: 'c-med', bad: 'c-bad' }[lvl];
  const txt = c.kind === 'neg' ? ({ ex: 'Molto basso', good: 'Basso', med: 'Moderato', bad: 'Troppo alto' }[c.level]) : ({ ex: 'Ottimo apporto', good: 'Buon apporto', na: 'Poco presente' }[c.level]);
  return `<div class="crit ${cls}"><span class="dot"></span><div class="t"><b>${esc(c.label)}</b><small>${txt}</small></div><div class="v">${(+c.value).toFixed(c.value < 10 ? 1 : 0)} ${c.unit}/100g</div></div>`;
}
function renderProduct(p, save) {
  current = p;
  const e = Score.evaluate(p);
  const cls = 'c-' + e.rating.id;
  const img = p.image_front_url || p.image_front_small_url || '';
  const hist = store.get('history', []);
  if (save) { const entry = { code: p.code, name: p.product_name || 'Prodotto senza nome', brand: p.brands || '', img: p.image_front_small_url || '', score: e.score, t: Date.now() }; store.set('history', [entry, ...hist.filter(h => h.code !== p.code)].slice(0, 100)); }
  updateFav();
  if (e.cosmetic) return renderCosmetic(p, e, cls, img);
  let html = `<div class="card ${cls}"><div class="hero">${img ? `<img src="${esc(img)}" alt="">` : ''}<div><h2>${esc(p.product_name || 'Prodotto senza nome')}</h2><p>${esc(p.brands || '')} ${p.quantity ? '· ' + esc(p.quantity) : ''}</p>
    <div class="big"><span class="dot" style="width:18px;height:18px"></span><span class="n">${e.score ?? '–'}</span><span>${e.score != null ? '/100 · ' : ''}${e.rating.label}</span></div></div></div>
    ${e.score != null ? `<div class="bar"><i style="width:${e.score}%"></i></div>` : ''}</div>`;
  if (e.score == null) html += `<div class="card"><p>Dati nutrizionali insufficienti per calcolare un punteggio${p.__beauty ? ' (prodotto cosmetico: analisi INCI non ancora supportata)' : ''}.</p></div>`;
  else html += `<div class="card"><h3>Come è calcolato</h3>
    ${scoreLine('Qualità nutrizionale', 60, e.nut, Score.rating(e.nut).id)}
    ${scoreLine('Additivi', 30, e.addScore, Score.rating(e.addScore).id)}
    ${scoreLine('Biologico', 10, e.organic ? 100 : 0, e.organic ? 'ex' : 'na')}</div>`;
  const neg = e.criteria.filter(c => c.kind === 'neg' && (c.level === 'med' || c.level === 'bad'));
  const pos = e.criteria.filter(c => (c.kind === 'neg' && (c.level === 'ex' || c.level === 'good')) || (c.kind === 'pos' && c.level !== 'na'));
  if (neg.length) html += `<div class="card"><h3>Punti negativi</h3>${neg.map(critRow).join('')}</div>`;
  if (pos.length) html += `<div class="card"><h3>Punti positivi</h3>${pos.map(critRow).join('')}</div>`;
  const nova = p.nova_group;
  html += `<div class="card"><h3>Additivi</h3>${e.additives.length ? e.additives.map(a => `<div class="crit ${{ high: 'c-bad', mod: 'c-med', low: 'c-good' }[a.risk]}"><span class="dot"></span><div class="t"><b>${esc(a.code)}</b><small>${{ high: 'Rischio elevato', mod: 'Rischio moderato', low: 'Rischio limitato' }[a.risk]}</small></div></div>`).join('') : '<div class="crit c-ex"><span class="dot"></span><div class="t"><b>Nessun additivo</b></div></div>'}</div>`;
  if (nova) html += `<div class="card"><h3>Grado di trasformazione (NOVA ${nova})</h3><small>${['', 'Alimento non trasformato', 'Ingrediente culinario', 'Alimento trasformato', 'Alimento ultra-trasformato'][nova] || ''}</small></div>`;
  const ing = p.ingredients_text_it || p.ingredients_text;
  if (ing) html += `<div class="card"><h3>Ingredienti</h3><small>${esc(ing)}</small></div>`;
  html += `<div class="card"><h3>Alternative migliori</h3><div id="alts" class="alt"><div class="spin">Ricerca…</div></div></div>
  <p class="note">Dati: Open Food Facts (licenza ODbL). Punteggio indicativo, non è un parere medico. Progetto didattico non affiliato a Yuka.</p>`;
  $('#product').innerHTML = html;
  show('product');
  if (e.score != null) loadAlternatives(p, e.score);
  else $('#alts').innerHTML = '<small>Non disponibili.</small>';
}
function renderCosmetic(p, e, cls, img) {
  let html = `<div class="card ${cls}"><div class="hero">${img ? `<img src="${esc(img)}" alt="">` : ''}<div><h2>${esc(p.product_name || 'Prodotto senza nome')}</h2><p>${esc(p.brands || '')} ${p.quantity ? '· ' + esc(p.quantity) : ''}</p>
    <div class="big"><span class="dot" style="width:18px;height:18px"></span><span class="n">${e.score ?? '–'}</span><span>${e.score != null ? '/100 · ' : ''}${e.rating.label}</span></div></div></div>${e.score != null ? `<div class="bar"><i style="width:${e.score}%"></i></div>` : ''}</div>`;
  if (e.noData) html += '<div class="card"><p>Lista ingredienti (INCI) non disponibile per questo prodotto: impossibile calcolare il punteggio.</p></div>';
  else {
    const groups = [['high', 'Rischio elevato', 'c-bad'], ['mod', 'Rischio moderato', 'c-med'], ['low', 'Rischio limitato', 'c-good']];
    groups.forEach(([k, t, c]) => { const l = e.ingredients.filter(i => i.risk === k); if (l.length) html += `<div class="card"><h3>${t} (${l.length})</h3>${l.map(i => `<div class="crit ${c}"><span class="dot"></span><div class="t"><b>${esc(i.name)}</b><small>${esc(i.note)}</small></div></div>`).join('')}</div>`; });
    const ok = e.ingredients.filter(i => i.risk === 'none');
    if (ok.length) html += `<div class="card"><h3>Nessun rischio noto (${ok.length})</h3><small>${ok.map(i => esc(i.name)).join(', ')}</small></div>`;
  }
  html += '<p class="note">Analisi indicativa degli ingredienti (INCI) con un elenco compilato a mano: non è un parere medico o regolatorio. Dati: Open Beauty Facts (ODbL). Progetto didattico non affiliato a Yuka.</p>';
  $('#product').innerHTML = html;
  show('product');
}
function scoreLine(label, w, v, id) {
  return `<div class="crit c-${id}"><span class="dot"></span><div class="t"><b>${label} <small>(${w}%)</small></b><div class="bar"><i style="width:${v ?? 0}%"></i></div></div><div class="v">${v ?? '–'}/100</div></div>`;
}
async function loadAlternatives(p, score) {
  const box = $('#alts');
  try {
    const cats = p.categories_tags || [];
    // categoria più specifica = ultima; prova le ultime tre
    for (const cat of cats.slice(-3).reverse()) {
      const j = await getJSON(`${OFF}/api/v2/search?categories_tags=${encodeURIComponent(cat)}&nutrition_grades_tags=a,b&page_size=24&sort_by=unique_scans_n&fields=${FIELDS}`);
      const alts = (j.products || []).filter(x => x.code !== p.code && x.product_name).map(x => ({ x, e: Score.evaluate(x) })).filter(a => a.e.score != null && a.e.score > score).sort((a, b) => b.e.score - a.e.score).slice(0, 4);
      if (alts.length) { box.innerHTML = ''; alts.forEach(a => box.appendChild(itemEl({ code: a.x.code, name: a.x.product_name, brand: a.x.brands, img: a.x.image_front_small_url, score: a.e.score }, a.x))); return; }
    }
    box.innerHTML = '<small>Nessuna alternativa migliore trovata.</small>';
  } catch { box.innerHTML = '<small>Impossibile caricare le alternative.</small>'; }
}

// ---------- lists ----------
function itemEl(it, full) {
  const r = Score.rating(it.score);
  const li = document.createElement('li');
  li.className = 'item c-' + r.id;
  li.innerHTML = `${it.img ? `<img src="${esc(it.img)}" alt="" loading="lazy">` : '<div class="ph"></div>'}<div class="t"><b>${esc(it.name)}</b><small>${esc(it.brand || '')}</small></div><span class="score"><span class="dot"></span>${it.score ?? '–'}</span>`;
  li.onclick = () => full ? (full.code = full.code || it.code, renderProduct(full, true)) : lookup(it.code);
  return li;
}
function renderHistory() { const h = store.get('history', []), ul = $('#historyList'); ul.innerHTML = ''; h.forEach(i => ul.appendChild(itemEl(i))); $('#historyEmpty').hidden = h.length > 0; $('#clearHistory').hidden = !h.length; }
$('#clearHistory').onclick = () => { if (confirm('Cancellare la cronologia?')) { store.set('history', []); renderHistory(); } };
function renderFavs() { const f = store.get('favs', []), ul = $('#favList'); ul.innerHTML = ''; f.forEach(i => ul.appendChild(itemEl(i))); $('#favEmpty').hidden = f.length > 0; }
function updateFav() { const on = store.get('favs', []).some(f => f.code === current?.code); $('#favBtn').textContent = on ? '★' : '☆'; }
$('#favBtn').onclick = () => {
  if (!current) return; let f = store.get('favs', []);
  if (f.some(x => x.code === current.code)) { f = f.filter(x => x.code !== current.code); toast('Rimosso dai preferiti'); }
  else { const e = Score.evaluate(current); f.unshift({ code: current.code, name: current.product_name || 'Prodotto', brand: current.brands || '', img: current.image_front_small_url || '', score: e.score }); toast('Aggiunto ai preferiti'); }
  store.set('favs', f); updateFav();
};

// ---------- search ----------
$('#searchForm').onsubmit = async e => {
  e.preventDefault(); const q = $('#searchQ').value.trim(); if (!q) return;
  const ul = $('#searchList'); ul.innerHTML = '<li class="spin">Ricerca…</li>';
  try {
    const qs = `search_terms=${encodeURIComponent(q)}&search_simple=1&action=process&json=1&page_size=15&fields=${FIELDS}`;
    const [f, b] = await Promise.all([getJSON(`${OFF}/cgi/search.pl?${qs}`).catch(() => ({})), getJSON(`${OBF}/cgi/search.pl?${qs}`).catch(() => ({}))]);
    const j = { products: [...(f.products || []), ...(b.products || []).map(x => (x.__beauty = true, x))] };
    ul.innerHTML = '';
    j.products.filter(x => x.product_name).forEach(x => ul.appendChild(itemEl({ code: x.code, name: x.product_name, brand: x.brands, img: x.image_front_small_url, score: Score.evaluate(x).score }, x)));
    if (!ul.children.length) ul.innerHTML = '<li class="hint">Nessun risultato.</li>';
  } catch { ul.innerHTML = '<li class="hint">Errore di rete.</li>'; }
};

if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js').catch(() => {});
})();
