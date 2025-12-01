/*
Core logic for Pistolskytte PWA
- Supports Precision (5 shots), Rapid (5 shots), Field (6-shot style with 3 values per series)
- Numeric keypad 0-10 + X, with X highlighted
- Buttons: Rensa (clear last), Tillbaka (remove last), Färdigt (save series), END (save all and prompt download)
- Export to .xlsx using SheetJS (browser), fallback CSV
- LocalStorage for last-used fields and saved series
- Image capture via mediaDevices.getUserMedia and canvas -> saved as blob and downloadable
*/

// ----- helpers -----
const $ = id => document.getElementById(id);
const todayIso = () => new Date().toISOString().slice(0,10);

// Populate selects and restore last
const weapons = ['.22LR', '.32SW', '9mm', 'Annat'];
const calibers = ['.22LR', '.32SW', '9mm', 'Annat'];

function populateSelect(selId, arr) {
  const sel = $(selId);
  sel.innerHTML = '';
  arr.forEach(v=>{ const o = document.createElement('option'); o.value=v; o.textContent=v; sel.appendChild(o); });
}
populateSelect('weaponSelect', weapons);
populateSelect('caliberSelect', calibers);
$('date').value = todayIso();

$('weaponSelect').addEventListener('change', e=>{
  if (e.target.value === 'Annat') $('weaponOther').style.display = 'block'; else {$('weaponOther').style.display='none';}
});
$('caliberSelect').addEventListener('change', e=>{
  if (e.target.value === 'Annat') $('caliberOther').style.display = 'block'; else {$('caliberOther').style.display='none';}
});

// Storage keys
const STORAGE = 'pistolskytte_v1';
function loadState(){ try { return JSON.parse(localStorage.getItem(STORAGE))||{} } catch(e){ return {}; } }
function saveState(s){ localStorage.setItem(STORAGE, JSON.stringify(s)); }
let state = loadState();

// default containers
state.meta = state.meta || {};
state.series = state.series || { precision:[], rapid:[], field:[] };
state.current = state.current || { shots:[], field:{targets:0,total:0,points:0} };

// restore last used if present
if (state.last) {
  $('name').value = state.last.name || '';
  $('card').value = state.last.card || '';
  $('birth').value = state.last.birth || '';
  $('place').value = state.last.place || '';
  $('group').value = state.last.group || '';
  $('weaponSelect').value = state.last.weapon || '.22LR';
  $('caliberSelect').value = state.last.caliber || '.22LR';
}

$('restoreLast').addEventListener('click', ()=>{
  if (state.last) {
    $('name').value = state.last.name||''; $('card').value = state.last.card||''; $('birth').value = state.last.birth||''; $('place').value = state.last.place||''; $('group').value = state.last.group||''; $('weaponSelect').value = state.last.weapon||'.22LR'; $('caliberSelect').value = state.last.caliber||'.22LR';
    alert('Senaste uppgifter återställda');
  }
});

// UI re-render
function renderSeries(){
  const container = $('seriesList'); container.innerHTML = '';
  const disc = $('discipline').value;
  const addSeriesRow = (s, i, type) => {
    const div = document.createElement('div'); div.className='series';
    const left = document.createElement('div'); left.className='shots';
    if (type==='field'){
      left.textContent = `Tavlor: ${s.targets} | Träffar: ${s.total} | Poäng: ${s.points}`;
    } else {
      s.shots.forEach(sh=>{ const b=document.createElement('div'); b.className='shotBox'; b.textContent=sh; left.appendChild(b); });
      const sum = s.shots.map(x=> x==='X'?10:parseInt(x||0)).reduce((a,b)=>a+b,0);
      left.appendChild(document.createTextNode(' Sum: '+sum));
    }
    div.appendChild(left);
    const right = document.createElement('div');
    if (s.saved) { const sp = document.createElement('span'); sp.className='savedIcon'; sp.textContent='✓ Sparad'; right.appendChild(sp); }
    const del = document.createElement('button'); del.textContent='Ta bort'; del.onclick = ()=>{ state.series[type].splice(i,1); saveState(state); renderSeries(); };
    right.appendChild(del);
    div.appendChild(right);
    container.appendChild(div);
  }

  if (disc==='precision'){ state.series.precision.forEach((s,i)=>addSeriesRow(s,i,'precision')); addSeriesRow(state.current,'curr','precision'); }
  if (disc==='rapid'){ state.series.rapid.forEach((s,i)=>addSeriesRow(s,i,'rapid')); addSeriesRow(state.current,'curr','rapid'); }
  if (disc==='field'){ state.series.field.forEach((s,i)=>addSeriesRow(s,i,'field')); addSeriesRow(state.current,'curr','field'); }
}

// Keypad creation
function buildKeypad(){
  const kp = $('keypad'); kp.innerHTML='';
  const rows = [['10','9','8'],['7','6','5'],['4','3','2'],['1','0','X']];
  rows.forEach(r=>{
    const row = document.createElement('div'); r.forEach(k=>{ const b=document.createElement('button'); b.className='key'; b.textContent=k; if (k==='X') b.style.background='#ffd54f'; b.onclick = ()=>onKey(k); row.appendChild(b); }); kp.appendChild(row);
  });
}

// shot input logic
function onKey(k){
  const disc = $('discipline').value;
  if (k==='Rensa' || k==='Tillbaka' || k==='Färdigt' || k==='END') return; // handled by buttons
  if (disc==='field'){
    // For field, we expect user to input via small modal (targets,total,points) — but allow quick append to points of current.field via numeric
    // Simpler: open prompt for three values when pressing any number while discipline==field
    const targets = prompt('Ange antal träffade tavlor i serien (ruta 1):','0');
    if (targets===null) return;
    const total = prompt('Ange tot antal träffar i serien (ruta 2):','0');
    if (total===null) return;
    const points = prompt('Ange antal poäng i serien (ruta 3):','0');
    if (points===null) return;
    const tI = parseInt(targets||'0'); const totI = parseInt(total||'0'); const ptsI = parseInt(points||'0');
    if (totI < tI){ alert('Antal träffar (ruta 2) kan inte vara lägre än antal träffade tavlor (ruta 1).'); return; }
    state.series.field.push({targets:tI,total:totI,points:ptsI,saved:true}); saveState(state); renderSeries(); return;
  }

  // precision/rapid, max 5 shots per series
  const maxShots = 5;
  if (!Array.isArray(state.current.shots)) state.current.shots = [];
  if (state.current.shots.length >= maxShots){ alert('Serien är full — tryck Färdigt för att avsluta serien.'); return; }
  // allow numbers 0-10 or X
  if (k==='X' || (/^\d+$/.test(k) && parseInt(k)>=0 && parseInt(k)<=10)){
    state.current.shots.push(k);
    saveState(state); renderSeries();
  }
}

// Buttons
$('clearBtn').addEventListener('click', ()=>{ if (state.current.shots && state.current.shots.length>0) { state.current.shots.pop(); saveState(state); renderSeries(); } });
$('backBtn').addEventListener('click', ()=>{ if (state.current.shots && state.current.shots.length>0) { state.current.shots.pop(); saveState(state); renderSeries(); } });
$('doneBtn').addEventListener('click', ()=>{
  const disc = $('discipline').value;
  // if first shot in current (empty) and pressed -> end series saving all
  if ((!state.current.shots || state.current.shots.length===0) && disc!=='field'){
    exportAll(); return; // save all
  }
  if (disc==='precision'){
    // only mark gold series in precision
    if (state.current.shots.length>0){ state.series.precision.push({shots:state.current.shots.slice(), saved:true}); state.current.shots=[]; saveState(state); renderSeries(); }
  } else if (disc==='rapid'){
    if (state.current.shots.length>0){ state.series.rapid.push({shots:state.current.shots.slice(), saved:true}); state.current.shots=[]; saveState(state); renderSeries(); }
  } else if (disc==='field'){
    // done in onKey prompt path
    alert('I fältskytte: använd uppmaning som dyker upp när du matar in en serie.');
  }
});
$('endBtn').addEventListener('click', ()=>{ // save all and prompt download
  if (state.current.shots && state.current.shots.length>0){
    const disc = $('discipline').value;
    if (disc==='precision') state.series.precision.push({shots:state.current.shots.slice(), saved:true});
    if (disc==='rapid') state.series.rapid.push({shots:state.current.shots.slice(), saved:true});
  }
  state.current.shots = [];
  saveState(state); renderSeries();
  exportAll(true);
});

$('savePrefs').addEventListener('click', ()=>{
  state.last = {
    name:$('name').value, card:$('card').value, birth:$('birth').value, place:$('place').value,
    group:$('group').value, weapon:$('weaponSelect').value, caliber:$('caliberSelect').value
  };
  saveState(state);
  alert('Sparat som senaste.');
});

// Export logic - CSV fallback & xlsx via SheetJS
function buildExportRows(){
  const rows = [];
  const meta = {
    name:$('name').value, card:$('card').value, birth:$('birth').value, date:$('date').value, place:$('place').value,
    weapon: $('weaponSelect').value === 'Annat' ? $('weaponOther').value : $('weaponSelect').value,
    caliber: $('caliberSelect').value === 'Annat' ? $('caliberOther').value : $('caliberSelect').value,
    discipline:$('discipline').value, group:$('group').value
  };
  rows.push(['Name','Card','Birth','Date','Place','Weapon','Caliber','Discipline','Group']);
  rows.push([meta.name, meta.card, meta.birth, meta.date, meta.place, meta.weapon, meta.caliber, meta.discipline, meta.group]);
  rows.push([]);
  rows.push(['SeriesType','SeriesIndex','Data...']);
  let idx=1;
  state.series.precision.forEach((s,i)=>{ rows.push(['Precision', i+1, s.shots.join('|') ]); });
  state.series.rapid.forEach((s,i)=>{ rows.push(['Rapid', i+1, s.shots.join('|') ]); });
  state.series.field.forEach((s,i)=>{ rows.push(['Field', i+1, `${s.targets}|${s.total}|${s.points}`]); });
  return {rows,meta};
}

function exportCsv(){
  const {rows,meta} = buildExportRows();
  const csv = rows.map(r=>r.map(c=> '"'+String(c||'').replace(/"/g,'""')+'"').join(';')).join('\r\n');
  const blob = new Blob([csv],{type:'text/csv;charset=utf-8;'});
  const date = new Date(); const yy = String(date.getFullYear()).slice(-2); const mm = String(date.getMonth()+1).padStart(2,'0'); const dd=String(date.getDate()).padStart(2,'0');
  const fname = `${yy}${mm}${dd}_${meta.place||'plats'}.csv`;
  const link = document.createElement('a'); link.href = URL.createObjectURL(blob); link.download = fname; link.click(); URL.revokeObjectURL(link.href);
}

function exportXlsx(){
  const {rows,meta} = buildExportRows();
  const ws = XLSX.utils.aoa_to_sheet(rows);
  const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, 'Resultat');
  const date = new Date(); const yy = String(date.getFullYear()).slice(-2); const mm = String(date.getMonth()+1).padStart(2,'0'); const dd=String(date.getDate()).padStart(2,'0');
  const fname = `${yy}${mm}${dd}_${meta.place||'plats'}.xlsx`;
  XLSX.writeFile(wb, fname);
}

$('exportBtn').addEventListener('click', ()=>{ exportXlsx(); });
$('exportCsvBtn').addEventListener('click', ()=>{ exportCsv(); });

function exportAll(end=false){
  // If end==true, we want to trigger download immediately
  exportXlsx();
  if (end) alert('Resultaten sparade och appen kan stängas (i PWA: stäng fliken).');
}

// Photo capture (guldserie) - uses camera and saves blob
$('takePhoto').addEventListener('click', async ()=>{
  try{
    const stream = await navigator.mediaDevices.getUserMedia({video:true});
    const video = document.createElement('video'); video.autoplay=true; video.srcObject = stream; document.body.appendChild(video);
    alert('Kameran startad. Tryck OK för att ta bild (du måste ge kamera-tillstånd).');
    await new Promise(r=>setTimeout(r,500));
    const canvas = document.createElement('canvas'); canvas.width = video.videoWidth || 1280; canvas.height = video.videoHeight || 720; const ctx = canvas.getContext('2d'); ctx.drawImage(video,0,0,canvas.width,canvas.height);
    canvas.toBlob(blob=>{
      const date = new Date(); const yy = String(date.getFullYear()).slice(-2); const mm = String(date.getMonth()+1).padStart(2,'0'); const dd=String(date.getDate()).padStart(2,'0');
      const fname = `${yy}${mm}${dd}_${$('place').value||'plats'}_guld.jpg`;
      const link = document.createElement('a'); link.href = URL.createObjectURL(blob); link.download = fname; link.click(); URL.revokeObjectURL(link.href);
    }, 'image/jpeg', 0.9);
    // stop tracks
    stream.getTracks().forEach(t=>t.stop()); video.remove();
  }catch(e){ alert('Kunde inte öppna kamera: '+e.message); }
});

// Gold-series logic (precision only) - function to determine thresholds
function isGoldSeries(shots, birthYear, caliber){
  if (!shots || shots.length===0) return false;
  const age = birthYear ? (new Date().getFullYear() - parseInt(birthYear)) : 0;
  const sum = shots.map(x=> x==='X'?10:parseInt(x||0)).reduce((a,b)=>a+b,0);
  // thresholds by age group
  const cal = caliber;
  let thresholds = { '.22LR': [46,45,44], '.32SW': [45,44,43], '9mm':[43,42,41] };
  // mapping: [age<=54, 55-64, 65+]
  let idx = age>=65 ? 2 : (age>=55?1:0);
  const key = (cal==='Annat' ? '.22LR' : cal);
  const thr = thresholds[key] || thresholds['.22LR'];
  return sum >= thr[idx];
}

// Show gold badges on render for precision
function annotateGold(){
  const birth = $('birth').value;
  const cal = $('caliberSelect').value === 'Annat' ? $('caliberOther').value : $('caliberSelect').value;
  // iterate precision series
  state.series.precision.forEach((s,i)=>{
    const gold = isGoldSeries(s.shots, birth, cal);
    if (gold) s.gold = true; else s.gold = false;
  });
  saveState(state);
}

// init
buildKeypad(); renderSeries();

// attach keypad numbers to handler
// Already wired in buildKeypad onclick -> onKey

// periodic annotate
setInterval(()=>{ annotateGold(); renderSeries(); }, 2000);
