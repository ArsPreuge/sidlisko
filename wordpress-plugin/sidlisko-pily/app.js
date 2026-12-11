(function(){
mapboxgl.accessToken = "pk.eyJ1IjoidG9taW45IiwiYSI6ImNtdXM1cXlyaDA0NWgyd3NkeGJxa2FxbmkifQ.Mtr05xfu9-Hs9MHACeMCzg";

const SUPABASE_URL = "https://admpgeethrgplvtjsfmc.supabase.co";
const SUPABASE_KEY = "sb_publishable_XZ8zk7nHCCwavnBPFlwCWg_y44o5TTh";
const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
const STORAGE_BUCKET = "sidlisko-pily";

const DATA = { budovy: [], motivy: [], umelci: [] };

// Údaje sú vo WordPresse (plugin ich sprístupňuje cez REST API). Supabase sa
// použije len vtedy, keď ešte neboli prenesené, alebo v samostatnej verzii (index.html).
const WP = window.SIDLISKO_PILY_WP || null;
const WP_DATA = !!(WP && WP.importovane);
const MOZE_UPRAVOVAT = WP ? !!WP.mozeUpravovat : false;

async function fetchAllRows(){
  if(WP_DATA){
    const r = await fetch(WP.rest + "data", {credentials:"same-origin", cache:"no-store"});
    if(!r.ok) throw new Error("server odpovedal " + r.status);
    const d = await r.json();
    if(d.importovane){
      const byName = (k)=> (a,b)=> String(a[k]||"").localeCompare(String(b[k]||""), "sk");
      return [
        {data: d.budovy||[]}, {data: d.priecelia||[]}, {data: d.vyskyty||[]},
        {data: (d.motivy||[]).sort(byName("nazov"))}, {data: (d.umelci||[]).sort(byName("meno"))}
      ];
    }
  }
  return Promise.all([
    sb.from("budovy").select("*"),
    sb.from("priecelia").select("*"),
    sb.from("vyskyty").select("*"),
    sb.from("motivy").select("*").order("nazov"),
    sb.from("umelci").select("*").order("meno")
  ]);
}

async function loadFromSupabase(){
  const [
    {data: budovyRows, error: e1},
    {data: prieceliaRows, error: e2},
    {data: vyskytyRows, error: e3},
    {data: motivyRows, error: e4},
    {data: umelciRows, error: e5}
  ] = await fetchAllRows();
  if(e1 || e2 || e3 || e4 || e5){
    alert("Nepodarilo sa načítať dáta z databázy: " + ((e1&&e1.message)||(e2&&e2.message)||(e3&&e3.message)||(e4&&e4.message)||(e5&&e5.message)));
    return;
  }
  DATA.umelci = (umelciRows||[]).map(r=>({ id: r.id, meno: r.meno||"", genitiv: r.genitiv||"", popis: r.popis||"", cislo: cisloOf(r.cislo) }));
  DATA.motivy = (motivyRows||[]).map(r=>({
    id: r.id, nazov: r.nazov||"", farba: r.farba||"#8d939a", popis: r.popis||"", umelecId: r.umelec_id||"", fotoUrl: r.foto_url||"", cislo: cisloOf(r.cislo)
  }));
  DATA.budovy = (budovyRows||[]).map(row=>({
    id: row.id, kod: row.kod, nazov: row.nazov||"", adresa: row.adresa||"",
    rok: row.rok||"", etapa: row.etapa||"", oznacenie: row.oznacenie||"", typ: row.typ||"bytový dom",
    zateplenie: normalizeZateplenie(row.zateplenie), stav: row.stav||"",
    // dom môže mať viac umelcov; umelecId = prvý (kvôli starším údajom a predvoľbám)
    umelecIds: (Array.isArray(row.umelec_ids) && row.umelec_ids.length ? row.umelec_ids : (row.umelec_id ? [row.umelec_id] : [])).filter(Boolean),
    get umelecId(){ return this.umelecIds[0] || ""; },
    popis: row.popis||"", odovzdanie: row.odovzdanie||"", pramen: row.pramen||"", poly: row.poly, podklady: row.podklady||[],
    priecelia: (prieceliaRows||[]).filter(f=>f.budova_id===row.id).map(f=>({
      id: f.id, edgeIndex: f.edge_index, smer: f.smer, dlzka: f.dlzka,
      nazov: f.nazov||"", popis: f.popis||"", vyzdoba: f.vyzdoba||"",
      autor: f.autor||"", rok: f.rok||"", stav: f.stav||"", podklady: f.podklady||[],
      fotoUrl: f.foto_url||"", cislo: cisloOf(f.cislo),
      edgeLL: (f.edge_lng1!=null && f.edge_lat1!=null && f.edge_lng2!=null && f.edge_lat2!=null)
        ? [[f.edge_lng1, f.edge_lat1],[f.edge_lng2, f.edge_lat2]]
        : null,
      vyskyty: (vyskytyRows||[]).filter(v=>v.priecelie_id===f.id).map(v=>({
        id: v.id, motivId: v.motiv_id||"", nazov: v.nazov||"", x: v.x, y: v.y,
        velkost: v.velkost||"", vrstvy: v.vrstvy||"", stav: v.stav||"",
        popis: v.popis||"", podklady: v.podklady||[], fotoUrl: v.foto_url||"", cislo: cisloOf(v.cislo)
      }))
    }))
  }));
}

// Staršie a prázdne hodnoty sa zobrazia v novom tvare,
// kým ich neprevedie migrácia 008 v databáze.
const ZATEPLENIE_PREVOD = {
  "": "nezateplené",
  "nezateplené – neuvažuje sa": "nezateplené",
  "príprava zateplenia": "nezateplené: 1 úvaha",
  "v procese: 1 úvaha": "nezateplené: 1 úvaha",
  "v procese: 2 rozhodnuté": "v procese: 3 schválenie obnovy a úveru",
  "v procese: 3 projekt": "nezateplené: 2 projekt"
};
function normalizeZateplenie(v){
  // Dom bez vyplneného stavu je nezateplený.
  v = (v || "").trim();
  return Object.prototype.hasOwnProperty.call(ZATEPLENIE_PREVOD, v) ? ZATEPLENIE_PREVOD[v] : v;
}
/* ---------- ČÍSLOVANIE (pasportizácia) ----------
   Dielo:  dom.priečelie.dielo   napr. 001.2.7  – pridelí sa pri označení a nemení sa
   Motív:  umelec.motív          napr. 4.3      – neznámy autor = 0
   Zobrazenie: „001.2.7 · motív 4.3“. Raz pridelené číslo sa už nemení; po zmazaní ostane medzera. */
function cisloOf(v){ const n = parseInt(v, 10); return Number.isFinite(n) && n > 0 ? n : 0; }
function maxCislo(arr){ return arr.reduce((mx, x)=> Math.max(mx, x.cislo||0), 0); }
function dalsieCisloUmelca(){ return maxCislo(DATA.umelci) + 1; }
function dalsieCisloMotivu(umelecId, okremId){
  // najnižšie voľné číslo – po zmazaní motívu sa medzera znova využije
  return najmensieVolne(DATA.motivy.filter(m=> (m.umelecId||"") === (umelecId||"") && m.id !== okremId));
}
function dalsieCisloPriecelia(b){ return maxCislo(b.priecelia) + 1; }
function dalsieCisloDiela(f){ return maxCislo(f.vyskyty) + 1; }
// prepísanie čísla motívu = zmena poradia motívov umelca
function wireCisloMotivu(m, el){
  if(!el) return;
  el.onchange = ()=>{
    const n = parseInt(el.value, 10);
    if(!(n >= 1)){ el.value = m.cislo || ""; return; }
    if(n === m.cislo) return;
    // motív sa presunie na zadané miesto, ostatné motívy umelca sa plynulo prečíslujú
    precislujMotivy(m.umelecId, m, n);
    render();
  };
}
function zmenUmelcaMotivu(m, umelecId){
  if((m.umelecId||"") === (umelecId||"")) return;
  const povodny = m.umelecId || "";
  m.umelecId = umelecId || "";
  m.cislo = dalsieCisloMotivu(m.umelecId, m.id); // číslo motívu patrí k umelcovi
  precislujMotivy(povodny);
}
// motívy umelca vždy plynulo 1, 2, 3 … (po zmazaní či presune sa ostatné posunú)
// poradie = doterajšie čísla; voliteľne sa motív „m“ presunie na miesto „naMiesto“
function precislujMotivy(umelecId, m, naMiesto, ulozit){
  const k = umelecId || "";
  let list = DATA.motivy.filter(x=> (x.umelecId||"") === k && x !== m)
    .sort((a,b)=> ((a.cislo||9999) - (b.cislo||9999)) || String(a.id).localeCompare(String(b.id)));
  if(m) list.splice(Math.max(0, Math.min(list.length, (naMiesto||1) - 1)), 0, m);
  const zmenene = [];
  list.forEach((x,i)=>{ if(x.cislo !== i+1){ x.cislo = i+1; zmenene.push(x); } });
  if(ulozit !== false) zmenene.forEach(x=> saveMotiv(x));
  return zmenene;
}
// Doplní čísla tam, kde ešte chýbajú (staršie údaje), a zoradí podľa nich.
function najmensieVolne(arr){
  const pouzite = new Set(arr.map(x=>x.cislo).filter(Boolean));
  let n = 1; while(pouzite.has(n)) n++;
  return n;
}
function doplnCisla(){
  const zmeny = []; // {op, tabulka, row}
  const byId = (a,b)=> String(a.id).localeCompare(String(b.id));
  DATA.umelci.slice().sort((a,b)=> (a.meno||"").localeCompare(b.meno||"", "sk")).forEach(u=>{
    if(!u.cislo){ u.cislo = najmensieVolne(DATA.umelci); zmeny.push({op:"upsert", tabulka:"umelci", row:umelecRow(u)}); }
  });
  DATA.motivy.slice().sort((a,b)=> (a.nazov||"").localeCompare(b.nazov||"", "sk")).forEach(m=>{
    if(!m.cislo){ m.cislo = najmensieVolne(DATA.motivy.filter(x=>(x.umelecId||"")===(m.umelecId||""))); zmeny.push({op:"upsert", tabulka:"motivy", row:motivRow(m)}); }
  });
  // medzery v číslach motívov (po starom mazaní) sa zatiahnu: 1, 2, 3 …
  [...new Set(DATA.motivy.map(m=>m.umelecId||""))].forEach(k=>{
    precislujMotivy(k, null, null, false).forEach(m=>{
      const i = zmeny.findIndex(z=> z.tabulka==="motivy" && z.row.id===m.id);
      if(i >= 0) zmeny.splice(i, 1);
      zmeny.push({op:"upsert", tabulka:"motivy", row:motivRow(m)});
    });
  });
  DATA.budovy.forEach(b=>{
    b.priecelia.slice().sort(byId).forEach(f=>{
      if(!f.cislo){ f.cislo = najmensieVolne(b.priecelia); zmeny.push({op:"upsert", tabulka:"priecelia", row:prieceliaRow(f, b.id)}); }
    });
    b.priecelia.sort((x,y)=> x.cislo - y.cislo);
    b.priecelia.forEach(f=>{
      f.vyskyty.slice().sort(byId).forEach(v=>{
        if(!v.cislo){ v.cislo = najmensieVolne(f.vyskyty); zmeny.push({op:"upsert", tabulka:"vyskyty", row:vyskytRow(v, f.id)}); }
      });
      f.vyskyty.sort((x,y)=> x.cislo - y.cislo);
    });
  });
  // natrvalo ich uloží len prihlásený, ktorý môže upravovať (ostatní ich vidia rovnako)
  // – jednou dávkovou požiadavkou
  if(MOZE_UPRAVOVAT && WP_DATA && zmeny.length){
    wpPost("zapis-davka", {ops: zmeny}).then(chyba=>{
      if(chyba) console.error("Uloženie čísel zlyhalo:", chyba); // skúsi sa znova pri ďalšom otvorení
    });
  }
}
function umelecCislo(umelecId){
  const u = DATA.umelci.find(x=>x.id===umelecId);
  return u ? (u.cislo||0) : 0;
}
function motivKod(m){ return m ? `${umelecCislo(m.umelecId)}.${m.cislo||"?"}` : ""; }
function budovaRow(b){
  // poly (tvar budovy) sa v appke nikdy needituje, preto sa zámerne neposiela pri
  // bežnom ukladaní — inak by zastaraná verzia v pamäti prehliadača mohla ticho
  // prepísať tvar, ktorý bol medzičasom spresnený/zmenený inak (napr. importom).
  return { id:b.id, kod:b.kod, nazov:b.nazov, adresa:b.adresa, rok:b.rok, etapa:b.etapa||"",
    oznacenie:b.oznacenie, typ:b.typ, zateplenie:b.zateplenie, umelec_id:(b.umelecIds||[])[0]||null, umelec_ids:(b.umelecIds||[]).slice(),
    stav:b.stav, popis:b.popis, odovzdanie:b.odovzdanie||"", pramen:b.pramen||"", podklady:b.podklady,
    updated_at:new Date().toISOString() };
}
function prieceliaRow(f, budovaId){
  const ll = f.edgeLL || [[null,null],[null,null]];
  return { id:f.id, budova_id:budovaId, edge_index:f.edgeIndex, smer:f.smer, dlzka:f.dlzka,
    nazov:f.nazov, popis:f.popis, vyzdoba:f.vyzdoba, autor:f.autor, rok:f.rok, stav:f.stav,
    podklady:f.podklady, foto_url:f.fotoUrl||"", cislo:f.cislo||null,
    edge_lng1: ll[0][0], edge_lat1: ll[0][1], edge_lng2: ll[1][0], edge_lat2: ll[1][1],
    updated_at:new Date().toISOString() };
}
function motivRow(m){
  return { id:m.id, nazov:m.nazov, farba:m.farba, popis:m.popis, umelec_id:m.umelecId||null, foto_url:m.fotoUrl||"", cislo:m.cislo||null, updated_at:new Date().toISOString() };
}
function umelecRow(u){
  return { id:u.id, meno:u.meno, genitiv:u.genitiv||"", popis:u.popis, cislo:u.cislo||null, updated_at:new Date().toISOString() };
}
function vyskytRow(v, prieceleId){
  return { id:v.id, priecelie_id:prieceleId, motiv_id:v.motivId||null, nazov:v.nazov, x:v.x, y:v.y,
    velkost:v.velkost, vrstvy:v.vrstvy, stav:v.stav, popis:v.popis, podklady:v.podklady,
    foto_url:v.fotoUrl||"", cislo:v.cislo||null, updated_at:new Date().toISOString() };
}
function makeKeyedDebounce(fn, ms){
  const timers = {};
  return (key, ...args) => {
    clearTimeout(timers[key]);
    timers[key] = setTimeout(()=>fn(...args), ms);
  };
}
// POST na WordPress; pri preťažení (429 – hosting obmedzuje počet požiadaviek) to skúsi znova o chvíľu.
async function wpPost(cesta, telo){
  for(let pokus = 0; ; pokus++){
    try{
      const r = await fetch(WP.rest + cesta, {
        method:"POST", credentials:"same-origin",
        headers:{"Content-Type":"application/json", "X-WP-Nonce": WP.nonce || ""},
        body: JSON.stringify(telo)
      });
      if(r.ok) return null;
      if((r.status === 429 || r.status >= 502) && pokus < 5){
        await new Promise(res=>setTimeout(res, 1500 * (pokus + 1)));
        continue;
      }
      const j = await r.json().catch(()=>({}));
      return j.message || ("chyba " + r.status);
    }catch(err){
      if(pokus < 3){ await new Promise(res=>setTimeout(res, 1500 * (pokus + 1))); continue; }
      return err.message;
    }
  }
}
// Jeden spoločný zápis: do WordPressu (len prihlásený s právom upravovať), inak do Supabase.
let zapisChybaHlasena = false;
async function dbWrite(op, tabulka, row, id){
  let chyba = null;
  if(WP_DATA){
    chyba = await wpPost("zapis", {op, tabulka, row: row||null, id: id || (row && row.id)});
  } else {
    let q = sb.from(tabulka);
    const res = op==="delete" ? await q.delete().eq("id", id)
              : op==="update" ? await q.update(row).eq("id", row.id)
              : await q.upsert(row);
    if(res.error) chyba = res.error.message;
  }
  if(chyba){
    console.error("Zápis do databázy zlyhal (" + tabulka + "):", chyba);
    if(!zapisChybaHlasena){
      zapisChybaHlasena = true;
      alert("Zmenu sa nepodarilo uložiť: " + chyba + "\nSkontroluj, či si prihlásený vo WordPresse, a obnov stránku.");
    }
  }
  return !chyba;
}
async function saveBudova(b){
  // update (nie upsert): budovy sa v appke nikdy nevytvárajú, len upravujú.
  // Riadok zámerne neobsahuje "poly" (pozri budovaRow) – tvar domu sa nemení.
  await dbWrite("update", "budovy", budovaRow(b));
}
async function savePriecelie(f, budovaId){ await dbWrite("upsert", "priecelia", prieceliaRow(f, budovaId)); }
async function saveMotiv(m){ await dbWrite("upsert", "motivy", motivRow(m)); }
async function saveUmelec(u){ await dbWrite("upsert", "umelci", umelecRow(u)); }
async function saveVyskyt(v, prieceleId){ await dbWrite("upsert", "vyskyty", vyskytRow(v, prieceleId)); }
function clearMotivFromVyskyty(motivId){
  DATA.budovy.forEach(b=> b.priecelia.forEach(f=> f.vyskyty.forEach(v=>{
    if(v.motivId===motivId){ v.motivId=""; saveVyskyt(v, f.id); }
  })));
}
const saveBudovaDebounced = makeKeyedDebounce(saveBudova, 700);
const savePrieceliaDebounced = makeKeyedDebounce(savePriecelie, 700);
const saveMotivDebounced = makeKeyedDebounce(saveMotiv, 500);
const saveVyskytDebounced = makeKeyedDebounce(saveVyskyt, 700);
const saveUmelecDebounced = makeKeyedDebounce(saveUmelec, 500);
async function deletePrieceliaRemote(id){ await dbWrite("delete", "priecelia", null, id); }
async function deleteMotivRemote(id){ await dbWrite("delete", "motivy", null, id); }
async function deleteUmelecRemote(id){ await dbWrite("delete", "umelci", null, id); }
async function deleteVyskytRemote(id){ await dbWrite("delete", "vyskyty", null, id); }
async function uploadToStorage(file){
  if(WP_DATA){
    // fotka / súbor ide do knižnice médií WordPressu
    const fd = new FormData();
    fd.append("file", file, file.name);
    const r = await fetch(WP.rest + "subor", {method:"POST", credentials:"same-origin", headers:{"X-WP-Nonce": WP.nonce || ""}, body: fd});
    const j = await r.json().catch(()=>({}));
    if(!r.ok || !j.url) throw new Error(j.message || ("nahratie zlyhalo (" + r.status + ")"));
    return j.url;
  }
  const ext = ((file.name.split(".").pop()||"jpg").toLowerCase().replace(/[^a-z0-9]/g,"")) || "jpg";
  const id = (window.crypto && crypto.randomUUID) ? crypto.randomUUID() : (Date.now().toString(36)+Math.random().toString(36).slice(2));
  const path = id + "." + ext;
  const {error} = await sb.storage.from(STORAGE_BUCKET).upload(path, file, {upsert:false, contentType: file.type || undefined});
  if(error) throw error;
  const {data} = sb.storage.from(STORAGE_BUCKET).getPublicUrl(path);
  return data.publicUrl;
}

/* =========================================================================
   GEOMETRIA
   ========================================================================= */
const SMERY = ["S","SV","V","JV","J","JZ","Z","SZ"];
const SMER_NAZOV = {S:"severné",SV:"severovýchodné",V:"východné",JV:"juhovýchodné",
                    J:"južné",JZ:"juhozápadné",Z:"západné",SZ:"severozápadné"};
const R_EARTH = 6371000;

function localXY(lng, lat, refLng, refLat){
  const x = (lng-refLng)*Math.PI/180*R_EARTH*Math.cos(refLat*Math.PI/180);
  const y = (lat-refLat)*Math.PI/180*R_EARTH;
  return [x,y];
}
function toLocalPoly(poly){
  const [refLng, refLat] = poly[0];
  return poly.map(([lng,lat])=>localXY(lng,lat,refLng,refLat));
}
function inPoly(pt, poly){
  let c = false;
  for(let i=0, j=poly.length-1; i<poly.length; j=i++){
    const [xi,yi]=poly[i], [xj,yj]=poly[j];
    if(((yi>pt[1])!==(yj>pt[1])) && (pt[0] < (xj-xi)*(pt[1]-yi)/(yj-yi)+xi)) c=!c;
  }
  return c;
}
function edgeInfo(polyLL, i){
  const local = toLocalPoly(polyLL);
  const a = local[i], b = local[(i+1)%local.length];
  const dx = b[0]-a[0], dy = b[1]-a[1];
  const len = Math.hypot(dx,dy) || 1;
  const mid = [(a[0]+b[0])/2, (a[1]+b[1])/2];
  let n = [dy/len, -dx/len];
  if(inPoly([mid[0]+n[0]*2, mid[1]+n[1]*2], local)) n = [-n[0], -n[1]];
  let deg = (Math.atan2(n[0], n[1]) * 180/Math.PI + 360) % 360;
  const smer = SMERY[Math.round(deg/45) % 8];
  return {smer, deg: Math.round(deg), lenM: Math.round(len)};
}
function edgeLLOf(poly, i){
  return [poly[i], poly[(i+1)%poly.length]];
}
function llDistanceMeters(p1, p2, refLng, refLat){
  const [x1,y1] = localXY(p1[0], p1[1], refLng, refLat);
  const [x2,y2] = localXY(p2[0], p2[1], refLng, refLat);
  return Math.hypot(x2-x1, y2-y1);
}
function findMatchingEdge(poly, edgeLL, refLng, refLat){
  if(!edgeLL) return null;
  const [sa, sc] = edgeLL;
  let best = null, bestDist = Infinity;
  for(let i=0;i<poly.length;i++){
    const a = poly[i], c = poly[(i+1)%poly.length];
    const d1 = llDistanceMeters(a, sa, refLng, refLat) + llDistanceMeters(c, sc, refLng, refLat);
    const d2 = llDistanceMeters(a, sc, refLng, refLat) + llDistanceMeters(c, sa, refLng, refLat);
    const d = Math.min(d1, d2);
    if(d < bestDist){ bestDist = d; best = i; }
  }
  // Prísna tolerancia: má chytiť iba zaokrúhľovanie pri prenose súradníc,
  // nie skutočne odlišné (aj keď blízke) steny — pri cik-cakovitých domoch
  // s množstvom krátkych susediacich úsekov by voľnejšia tolerancia vedela
  // priečelie omylom priradiť na susednú stenu.
  return bestDist <= 0.3 ? best : null;
}
function syncPriecelia(b){
  const stare = b.priecelia || [];
  const [refLng, refLat] = b.poly[0];
  const toSave = [];
  const result = [];
  stare.forEach(s=>{
    let ei = s.edgeIndex;
    if(ei === undefined || ei === null){
      const m = String(s.id||"").match(/^f(\d+)$/);
      ei = m ? +m[1] : null;
    }
    let changed = false;
    const matched = findMatchingEdge(b.poly, s.edgeLL, refLng, refLat);
    if(matched !== null && matched !== ei){
      console.warn("Priečelie preradené na inú stranu (podľa uloženej geometrie steny):", {budova: b.kod||b.id, priecelieId: s.id, staryIndex: ei, novyIndex: matched});
      ei = matched;
      changed = true;
    }
    const valid = Number.isInteger(ei) && ei >= 0 && ei < b.poly.length;
    if(!valid){
      console.warn("Priečelie sa nedá spoľahlivo umiestniť na aktuálny tvar budovy — zostáva v zozname ako nepriradené:", {budova: b.kod||b.id, priecelieId: s.id, edgeIndex: ei, pocetVrcholovPoly: b.poly.length});
      result.push({
        id: s.id, edgeIndex: null, smer: s.smer || "", dlzka: s.dlzka || 0,
        nazov: s.nazov || "", popis: s.popis || "", vyzdoba: s.vyzdoba || "",
        autor: s.autor || "", rok: s.rok || "", stav: s.stav || "",
        podklady: s.podklady || [], fotoUrl: s.fotoUrl || "",
        edgeLL: s.edgeLL || null, unresolved: true,
        vyskyty: s.vyskyty || []
      });
      return;
    }
    const e = edgeInfo(b.poly, ei);
    if(!s.edgeLL) changed = true;
    const nf = {
      id: s.id || ("f"+Date.now().toString(36)+Math.random().toString(36).slice(2,6)), edgeIndex: ei,
      smer: e.smer, dlzka: e.lenM,
      nazov: s.nazov || "", popis: s.popis || "", vyzdoba: s.vyzdoba || "",
      autor: s.autor || "", rok: s.rok || "", stav: s.stav || "",
      podklady: s.podklady || [], fotoUrl: s.fotoUrl || "",
      edgeLL: edgeLLOf(b.poly, ei), unresolved: false,
      vyskyty: s.vyskyty || []
    };
    result.push(nf);
    if(changed) toSave.push(nf);
  });
  b.priecelia = result;
  toSave.forEach(nf=> savePriecelie(nf, b.id));
  return b;
}
function findFacadeByEdge(b, edgeIndex){
  return b.priecelia.find(f=>f.edgeIndex===edgeIndex);
}
function toggleEdge(b, edgeIndex){
  const existing = findFacadeByEdge(b, edgeIndex);
  if(existing){ go(b.id, existing.id); return; }
  if(!S.editMode) return; // nové priečelie len v režime editovania
  const e = edgeInfo(b.poly, edgeIndex);
  const nf = {
    id: "f"+Date.now().toString(36)+Math.random().toString(36).slice(2,6), edgeIndex, smer:e.smer, dlzka:e.lenM,
    nazov:"", popis:"", vyzdoba:"", autor:"", rok:"", stav:"", podklady:[],
    fotoUrl:"", vyskyty:[], edgeLL: edgeLLOf(b.poly, edgeIndex), unresolved:false
  };
  nf.cislo = dalsieCisloPriecelia(b);
  b.priecelia.push(nf);
  savePriecelie(nf, b.id);
  if(map.getSource("facades")) map.getSource("facades").setData(facadesFC());
  go(b.id, nf.id);
}
/* Úprava strán domu v pôdoryse (režim Editovať):
   rozdelenie strany = vloží sa nový bod obrysu, spojenie strán = bod obrysu sa odstráni.
   Priečelia sa posunú na nové strany; čísla priečelí (P1…) a diel sa nemenia,
   okrem diel presunutých pri spájaní dvoch priečelí (dostanú ďalšie voľné čísla). */
function ulozTvarDomu(b, novyPoly, mapujStranu){
  b.poly = novyPoly;
  b.priecelia.forEach(f=>{
    if(f.edgeIndex===null || f.edgeIndex===undefined || f.unresolved) return;
    f.edgeIndex = mapujStranu(f.edgeIndex);
    const e = edgeInfo(novyPoly, f.edgeIndex);
    f.smer = e.smer; f.dlzka = e.lenM;
    f.edgeLL = edgeLLOf(novyPoly, f.edgeIndex);
    savePriecelie(f, b.id);
  });
  dbWrite("update", "budovy", { id:b.id, poly:novyPoly, updated_at:new Date().toISOString() });
  S.planNastroj = null;
  if(map && map.getSource && map.getSource("buildings")) map.getSource("buildings").setData(buildingsFC());
  if(map && map.getSource && map.getSource("facades")) map.getSource("facades").setData(facadesFC());
  render();
}
function rozdelStranu(b, i, t){
  const poly = b.poly, n = poly.length;
  const a = poly[i], c = poly[(i+1)%n];
  const bod = [a[0]+(c[0]-a[0])*t, a[1]+(c[1]-a[1])*t];
  const novy = poly.slice(0, i+1).concat([bod], poly.slice(i+1));
  // priečelie na rozrezanej strane ostane na dlhšej časti
  ulozTvarDomu(b, novy, j => j < i ? j : j > i ? j+1 : (t >= 0.5 ? i : i+1));
}
function spojStrany(b, k){
  const poly = b.poly, n = poly.length;
  if(n <= 3){ alert("Dom musí mať aspoň tri strany."); return; }
  const e1 = (k-1+n)%n, e2 = k;               // strany pred a za bodom
  const spojena = k > 0 ? k-1 : n-2;          // index spojenej strany v novom obryse
  const A = b.priecelia.find(f=>f.edgeIndex===e1 && !f.unresolved);
  const B = b.priecelia.find(f=>f.edgeIndex===e2 && !f.unresolved);
  if(A && B){
    // ponechá sa priečelie s viac dielami (pri zhode to s nižším číslom)
    const [ponechat, zrusit] = (B.vyskyty.length > A.vyskyty.length || (B.vyskyty.length===A.vyskyty.length && (B.cislo||99) < (A.cislo||99))) ? [B, A] : [A, B];
    const lbl = f => "P" + (f.cislo || "?");
    let otazka = `Spojiť ${lbl(ponechat)} a ${lbl(zrusit)} do jedného priečelia ${lbl(ponechat)}?`;
    if(zrusit.vyskyty.length) otazka += `\n\n${pDiel(zrusit.vyskyty.length)} z ${lbl(zrusit)} sa presunie pod ${lbl(ponechat)} a dostanú nové čísla.` + (zrusit.fotoUrl && ponechat.fotoUrl ? ` Ich body sú zakreslené na fotke ${lbl(zrusit)}, preto ich na fotke ${lbl(ponechat)} skontroluj.` : "");
    if(!confirm(otazka)) return;
    if(!ponechat.fotoUrl && zrusit.fotoUrl) ponechat.fotoUrl = zrusit.fotoUrl;
    ["nazov","popis","vyzdoba","autor","rok","stav"].forEach(k2=>{ if(!ponechat[k2] && zrusit[k2]) ponechat[k2] = zrusit[k2]; });
    ponechat.podklady = (ponechat.podklady||[]).concat(zrusit.podklady||[]);
    zrusit.vyskyty.forEach(v=>{
      v.cislo = dalsieCisloDiela(ponechat);
      ponechat.vyskyty.push(v);
      saveVyskyt(v, ponechat.id);
    });
    zrusit.vyskyty = [];
    b.priecelia = b.priecelia.filter(f=>f!==zrusit);
    deletePrieceliaRemote(zrusit.id);
    if(S.route.priecelie===zrusit.id) S.route = {...S.route, priecelie:ponechat.id, vyskyt:null, motiv:null};
  }
  const novy = poly.filter((_,i)=>i!==k);
  ulozTvarDomu(b, novy, j => (j===e1 || j===e2) ? spojena : (j > k ? j-1 : j));
}
function centroidLL(poly){
  let lng=0, lat=0;
  poly.forEach(p=>{lng+=p[0]; lat+=p[1];});
  return [lng/poly.length, lat/poly.length];
}
function bboxLL(poly){
  const lngs=poly.map(p=>p[0]), lats=poly.map(p=>p[1]);
  return [[Math.min(...lngs),Math.min(...lats)],[Math.max(...lngs),Math.max(...lats)]];
}
// skloňovanie počtov: 1 motív, 2–4 motívy, 0 a 5+ motívov
function pocet(n, tvary){ n = +n||0; return n + " " + (n===1 ? tvary[0] : (n>=2 && n<=4) ? tvary[1] : tvary[2]); }
const pMotivov = n => pocet(n, ["motív","motívy","motívov"]);
const pDiel = n => pocet(n, ["dielo","diela","diel"]);
const pKopii = n => pocet(n, ["kópia","kópie","kópií"]);
const pPriecelia = n => pocet(n, ["priečelie","priečelia","priečelí"]);
const pDomov = n => pocet(n, ["dom","domy","domov"]);
const esc = s => String(s??"").replace(/[&<>"]/g, c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));

/* =========================================================================
   STAV a MAPA
   ========================================================================= */
const S = { route:{budova:null, priecelie:null, vyskyt:null, umelec:null, motiv:null, list:null}, editMode:false, addingVyskyt:null, budovaTab:"zakladne", reassignPriecelie:null };
const UPRAVY = ()=> !!(MOZE_UPRAVOVAT && S.editMode);
// ceruzky sú zrušené: všetky stĺpce sú v režime úprav práve vtedy, keď je zapnutý prepínač „Editovať“ na mape
["budovaEdit","priecelieEdit","motivyEdit","motivDetailEdit","umelciEdit","umelecDetailEdit"].forEach(k=>{
  Object.defineProperty(S, k, { get: ()=> !!(S.editMode && MOZE_UPRAVOVAT), set: ()=>{}, enumerable:true });
});
const panel = document.getElementById("sp-panel");
const appRoot = panel.closest(".sidlisko-pily-app") || document;

const DEFAULT_CENTER = [18.6045, 48.7715];
let map;
// šírka panelov vpravo, ktoré prekrývajú mapu (px) – pri centrovaní sa s ňou počíta
let PANELY_SIRKA = 0;
function mapaPixelRatio(){
  const dpr = window.devicePixelRatio || 1;
  const el = document.getElementById("sp-map");
  const w = (el && el.clientWidth) || window.innerWidth, h = (el && el.clientHeight) || window.innerHeight;
  const maxPix = 5e6; // najviac ~5 miliónov bodov plátna mapy
  return Math.max(1, Math.min(dpr, Math.sqrt(maxPix/(w*h))));
}
function sirkaPanelov(){
  const vp = document.getElementById("sp-viewport");
  if(!vp || window.innerWidth <= 900) return 0;
  const r = vp.getBoundingClientRect();
  const lavy = ["sp-detail","sp-mid","sp-panel"].map(id=>document.getElementById(id))
    .filter(el=> el && el.getBoundingClientRect().width > 0 && getComputedStyle(el).display !== "none")
    // bez posunu animácie (stĺpec sa práve vysúva) – rátame s jeho konečnou polohou
    .map(el=>{ let dx = 0; try{ dx = new DOMMatrixReadOnly(getComputedStyle(el).transform).m41 || 0; }catch(_){} return el.getBoundingClientRect().left - dx; });
  return lavy.length ? Math.max(0, Math.round(r.right - Math.min(...lavy))) : 0;
}
const odsad = p => { const w = sirkaPanelov(); const vp = document.getElementById("sp-viewport");
  // keď je voľnej mapy málo, zmenší sa okraj, aby sa fitBounds nezasekol
  const volne = vp ? vp.clientWidth - w : 1000; const q = Math.max(10, Math.min(p, Math.floor((volne - 80)/2)));
  return {top:q, bottom:q, left:q, right:q + w}; };
let hoveredEdgeIndex = null;

function computeFitBounds(){
  if(!DATA.budovy.length) return null;
  const allLngs = DATA.budovy.flatMap(b=>b.poly.map(p=>p[0]));
  const allLats = DATA.budovy.flatMap(b=>b.poly.map(p=>p[1]));
  return [[Math.min(...allLngs),Math.min(...allLats)],[Math.max(...allLngs),Math.max(...allLats)]];
}

function buildingsFC(){
  return {
    type:"FeatureCollection",
    features: DATA.budovy.map(b=>({
      type:"Feature",
      properties:{ id:b.id, kod:b.kod, farba: ZATEPLENIE_ZOBRAZIT ? zateplenieFarba(b.zateplenie) : ETAPY_ZOBRAZIT ? etapaFarba(b.etapa) : "#14161a" },
      geometry:{ type:"Polygon", coordinates:[[...b.poly, b.poly[0]]] }
    }))
  };
}
function labelsFC(){
  return {
    type:"FeatureCollection",
    features: DATA.budovy.map(b=>({
      type:"Feature",
      properties:{ kod:b.kod },
      geometry:{ type:"Point", coordinates: centroidLL(b.poly) }
    }))
  };
}
function facadesFC(){
  const b = DATA.budovy.find(x=>x.id===S.route.budova);
  if(!b) return {type:"FeatureCollection", features:[]};
  return {
    type:"FeatureCollection",
    features: b.poly.map((_,i)=>{
      const a = b.poly[i], c = b.poly[(i+1)%b.poly.length];
      const f = findFacadeByEdge(b, i);
      return {
        type:"Feature",
        properties:{ edgeIndex:i, isFacade: !!f, active: !!f && f.id===S.route.priecelie, vyber: !!S.route.priecelie, hover: i===hoveredEdgeIndex },
        geometry:{ type:"LineString", coordinates:[a,c] }
      };
    }).filter(ft=> S.editMode || ft.properties.isFacade) // bez editovania len existujúce priečelia
  };
}

async function boot(){
  try{
    await loadFromSupabase();
  }catch(err){
    console.error("Načítanie zo Supabase zlyhalo:", err);
    document.getElementById("sp-mapnote").innerHTML = "Chyba pri načítaní databázy: " + err.message;
    return;
  }
  DATA.budovy.forEach(syncPriecelia);
  doplnCisla();

  const fitBounds = computeFitBounds();
  const initialCenter = fitBounds
    ? [(fitBounds[0][0]+fitBounds[1][0])/2, (fitBounds[0][1]+fitBounds[1][1])/2]
    : DEFAULT_CENTER;

  try{
    map = new mapboxgl.Map({
      container: "sp-map",
      style: "mapbox://styles/tomin9/cmxgot6u1006p01qz0mvd56dq",
      center: initialCenter,
      zoom: 15,
      // veľký monitor s vysokým rozlíšením: mapa sa kreslí v trochu nižšom rozlíšení, aby išla plynulo
      pixelRatio: mapaPixelRatio(),
      fadeDuration: 0 // popisy sa pri priblížení neprelínajú – menej práce pre grafiku
    });
  }catch(err){
    console.error("Vytvorenie mapy zlyhalo:", err);
    document.getElementById("sp-map").innerHTML =
      '<div style="padding:20px;font-family:monospace;color:#d0342c">Mapu sa nepodarilo vytvoriť: ' + err.message + '</div>';
    return;
  }
  map.addControl(new mapboxgl.NavigationControl({showCompass:false}), "bottom-right");
  // podklad Mapbox Standard: body záujmu (obchody, reštaurácie…) vždy skryté,
  // nezávisle od toho, či je štýl v Studiu zverejnený
  // panely vpravo prekrývajú mapu (sú priehľadné) – stred mapy a ovládanie sa posunú do voľnej časti
  const upravOdsadenie = ()=>{
    if(!map) return;
    const sirka = sirkaPanelov();
    if(appRoot.style) appRoot.style.setProperty("--panely", sirka + "px");
    const zmena = sirka !== PANELY_SIRKA;
    PANELY_SIRKA = sirka;
    // otvoril/zavrel sa stĺpec: vybraný dom sa presunie do stredu voľnej časti mapy
    if(zmena && S.route && S.route.budova){
      const posun = ()=>{
        const b = DATA.budovy.find(x=>x.id===S.route.budova);
        const vp = document.getElementById("sp-viewport");
        if(!b || !vp || !map.project) return;
        const bb = bboxLL(b.poly);
        const p = map.project([(bb[0][0]+bb[1][0])/2, (bb[0][1]+bb[1][1])/2]);
        const ciel = [(vp.clientWidth - PANELY_SIRKA)/2, vp.clientHeight/2];
        const dx = p.x - ciel[0], dy = p.y - ciel[1];
        if(Math.abs(dx) > 3 || Math.abs(dy) > 3) map.panBy([dx, dy], {duration:500});
      };
      // počkať, kým dobehne vysúvanie stĺpca – dve animácie naraz staršie počítače trhajú
      const spusti = ()=>{ if(map.isMoving && map.isMoving()) map.once("moveend", posun); else posun(); };
      if(appRoot.querySelector && appRoot.querySelector(".stlpec-umelec.vysun")) setTimeout(spusti, 400); else spusti();
    }
  };
  let odsadenieCaka = false;
  const naplanujOdsadenie = ()=>{ if(odsadenieCaka) return; odsadenieCaka = true; requestAnimationFrame(()=>{ odsadenieCaka = false; upravOdsadenie(); }); };
  window.addEventListener("resize", naplanujOdsadenie);
  window.addEventListener("resize", ()=>{ if(map && map.setPixelRatio){ const r = mapaPixelRatio(); if(Math.abs(r - map.getPixelRatio()) > 0.05) map.setPixelRatio(r); } });
  if(window.MutationObserver && appRoot.nodeType===1) new MutationObserver(naplanujOdsadenie).observe(appRoot, {attributes:true, attributeFilter:["class"]});
  upravOdsadenie();
  map.on("style.load", ()=>{
    try{ if(map.setConfigProperty) map.setConfigProperty("basemap", "showPointOfInterestLabels", false); }
    catch(err){ console.warn("Nastavenie podkladu zlyhalo:", err); }
  });

  map.on("load", ()=>{
  if(fitBounds) map.fitBounds(fitBounds, {padding:odsad(60), duration:0});
  map.addSource("buildings", {type:"geojson", data:buildingsFC()});
  map.addSource("labels", {type:"geojson", data:labelsFC()});
  map.addSource("facades", {type:"geojson", data:facadesFC()});

  map.addLayer({id:"buildings-fill", type:"fill", source:"buildings",
    paint:{"fill-color":["get","farba"], "fill-opacity":0.75}});
  map.addLayer({id:"buildings-line", type:"line", source:"buildings",
    paint:{"line-color":"#14161a", "line-width":1}});
  map.addLayer({id:"buildings-active-fill", type:"fill", source:"buildings",
    filter:["==",["get","id"], "__none__"],
    paint:{"fill-color":["get","farba"], "fill-opacity":1}});
  map.addLayer({id:"buildings-active-line", type:"line", source:"buildings",
    filter:["==",["get","id"], "__none__"],
    paint:{"line-color":"#14161a", "line-width":3}});
  // zvýraznenie domu pri prechode myšou nad riadkom v zozname budov
  map.addLayer({id:"buildings-hover-fill", type:"fill", source:"buildings",
    filter:["==",["get","id"], "__none__"],
    paint:{"fill-color":"#d0342c", "fill-opacity":0.9}});
  renderZateplenieLegend();
  renderEditModeToggle();

  map.addLayer({id:"facades-hit", type:"line", source:"facades",
    paint:{"line-width":18, "line-opacity":0}});
  map.addLayer({id:"facades-line", type:"line", source:"facades",
    paint:{"line-color":["case",
             ["get","active"], "#d0342c",
             ["all", ["get","isFacade"], ["get","vyber"]], "#a0a09f",
             ["get","isFacade"], "#d0342c",
             "#b9b6ae"],
           "line-width":["case",
             ["any",["get","active"],["all",["get","hover"],["get","isFacade"]]], 5,
             ["get","isFacade"], 3.5, 1.3],
           "line-dasharray":["case",["get","isFacade"],["literal",[1]],["literal",[1,1.6]]]}});

  function facadeHitAt(point){
    const tol = 8;
    const bbox = [[point.x-tol, point.y-tol],[point.x+tol, point.y+tol]];
    const feats = map.queryRenderedFeatures(bbox, {layers:["facades-hit"]});
    return feats.length ? feats[0] : null;
  }
  // zisťovanie, nad čím je myš: najviac raz za snímku a nie počas ťahania mapy
  let mysCaka = null;
  map.on("mousemove", e=>{
    if(map.isMoving() || (e.originalEvent && e.originalEvent.buttons)) return;
    const prvy = !mysCaka;
    mysCaka = e;
    if(prvy) requestAnimationFrame(()=>{ const ev = mysCaka; mysCaka = null; if(ev) mysPohyb(ev); });
  });
  const mysPohyb = e=>{
    const b = DATA.budovy.find(x=>x.id===S.route.budova);
    const facadeFeat = b ? facadeHitAt(e.point) : null;
    if(facadeFeat){
      map.getCanvas().style.cursor = "pointer";
      const ei = facadeFeat.properties.edgeIndex;
      if(hoveredEdgeIndex !== ei){
        hoveredEdgeIndex = ei;
        if(map.getSource("facades")) map.getSource("facades").setData(facadesFC());
      }
      return;
    }
    if(hoveredEdgeIndex !== null){
      hoveredEdgeIndex = null;
      if(map.getSource("facades")) map.getSource("facades").setData(facadesFC());
    }
    const bldHits = map.queryRenderedFeatures(e.point, {layers:["buildings-fill"]});
    map.getCanvas().style.cursor = bldHits.length ? "pointer" : "";
  };
  map.on("click", e=>{
    const b = DATA.budovy.find(x=>x.id===S.route.budova);
    if(b){
      const facadeFeat = facadeHitAt(e.point);
      if(facadeFeat){ toggleEdge(b, facadeFeat.properties.edgeIndex); return; }
    }
    const bldHits = map.queryRenderedFeatures(e.point, {layers:["buildings-fill"]});
    if(bldHits.length){ go(bldHits[0].properties.id, null); return; }
    go(null, null);
  });

  render(); note();
  const mml = location.hash.match(/^#\/motivy\/([^/]+)/);
  const mm = location.hash.match(/^#\/motiv\/([^/]+)/);
  const muc = location.hash.match(/^#\/umelci\/([^/]+)(?:\/motiv\/([^/]+))?/);
  const mu = location.hash.match(/^#\/umelec\/([^/]+)/);
  const mdi = location.hash.match(/^#\/diela\/([^/]+)/);
  const ml = location.hash.match(/^#\/(budovy|umelci|motivy|diela|nastavenia)$/);
  const mbu = location.hash.match(/^#\/budova\/([^/]+)\/umelec\/([^/]+)/);
  const m = location.hash.match(/^#\/budova\/([^/]+)(?:\/prieceli\/([^/]+))?(?:\/motiv\/([^/]+))?/);
  if(mml) goMotivDetail(mml[1]);
  else if(mm) goMotiv(mm[1]);
  else if(muc){ goList("umelci"); goUmelec(muc[1]); if(muc[2]) goUmelecMotiv(muc[1], muc[2]); }
  else if(mu) goUmelec(mu[1]);
  else if(mdi) goDielo(mdi[1]);
  else if(mbu){ go(mbu[1], null, null, {noFit:true}); goUmelec(mbu[2]); }
  else if(ml) goList(ml[1]);
  else if(m && m[2] && m[3]) goPrieceliaMotiv(m[1], m[2], m[3]);
  else if(m && m[3]){ go(m[1], null, null); goBudovaMotiv(m[1], m[3]); }
  else if(m) go(m[1], m[2]||null, null, {noFit:true});
  });
}
boot();
wireTabs();

function refreshBuildingColors(){
  if(map && map.getSource("buildings")) map.getSource("buildings").setData(buildingsFC());
  if(map && map.getLayer && map.getLayer("buildings-fill")) map.setPaintProperty("buildings-fill", "fill-opacity", 0.75);
  renderZateplenieLegend();
}
// Legenda farieb domov podľa stavu zateplenia (v ľavom hornom rohu mapy).
// Prepínač „Zateplenie“: vypnutý = všetky domy čierne a legenda skrytá.
let ZATEPLENIE_ZOBRAZIT = false;
// Prepínač „Etapy“: domy podľa etapy výstavby (vylučuje sa so Zateplením).
let ETAPY_ZOBRAZIT = false;
function renderZateplenieLegend(){
  const viewport = document.getElementById("sp-viewport");
  if(!viewport) return;
  let el = document.getElementById("sp-legend");
  if(!el){
    el = document.createElement("div");
    el.id = "sp-legend";
    el.className = "map-legend";
    viewport.appendChild(el);
  }
  const pocet = h => DATA.budovy.filter(b=>b.zateplenie===h).length;
  const neznamych = DATA.budovy.filter(b=>!ZATEPLENIE_MOZNOSTI.includes(b.zateplenie)).length;
  const item = (farba, text, n) => `<li><span class="sw" style="background:${farba}"></span>${esc(text)} <span class="n">${n}</span></li>`;
  const hotovo = ()=>{
    el.querySelector("[data-zat-toggle]").onchange = zateplenieToggle;
    el.querySelector("[data-etapy-toggle]").onchange = etapyToggle_;
  };
  // dve samostatné kolónky pod sebou: Zateplenie a Etapy, každá s vlastnou legendou
  let zat = `<label class="zat-toggle"><input type="checkbox" data-zat-toggle${ZATEPLENIE_ZOBRAZIT?" checked":""}><span class="track"></span>Zateplenie</label>`;
  if(ZATEPLENIE_ZOBRAZIT){
    let skupina = null;
    zat += `<div class="items">`;
    ZATEPLENIE_STAVY.forEach(z=>{
      if(z.skupina !== skupina){
        if(skupina !== null) zat += `</ul>`;
        skupina = z.skupina;
        zat += (skupina ? `<div class="g">${esc(skupina)}</div>` : "") + `<ul>`;
      }
      const text = z.hodnota.replace(/^v procese: /, "").replace(/^nezateplené: /, "nezateplené – ");
      zat += item(z.farba, text, pocet(z.hodnota));
    });
    zat += `</ul>`;
    if(neznamych) zat += `<ul>${item(ZATEPLENIE_NEZNAME_FARBA, "nezistené", neznamych)}</ul>`;
    zat += `</div>`;
  }
  let et = `<label class="zat-toggle"><input type="checkbox" data-etapy-toggle${ETAPY_ZOBRAZIT?" checked":""}><span class="track"></span>Etapy výstavby</label>`;
  if(ETAPY_ZOBRAZIT){
    const bezEtapy = DATA.budovy.filter(b=>!etapaCislo(b.etapa)).length;
    et += `<div class="items"><ul>${ETAPY.map(x=>item(x.farba, x.hodnota, DATA.budovy.filter(b=>etapaCislo(b.etapa)===x.cislo).length)).join("")}</ul>`;
    if(bezEtapy) et += `<ul>${item(ETAPA_NEZNAMA_FARBA, "nezistené", bezEtapy)}</ul>`;
    et += `</div>`;
  }
  el.innerHTML = `<div class="map-box">${zat}</div><div class="map-box">${et}</div>`;
  hotovo();
}
function zateplenieToggle(e){
  ZATEPLENIE_ZOBRAZIT = !!e.target.checked;
  if(ZATEPLENIE_ZOBRAZIT) ETAPY_ZOBRAZIT = false;
  refreshBuildingColors();
}
function etapyToggle_(e){
  ETAPY_ZOBRAZIT = !!e.target.checked;
  if(ETAPY_ZOBRAZIT) ZATEPLENIE_ZOBRAZIT = false;
  refreshBuildingColors();
}
function refreshMapSelection(){
  zvyrazniDom(null);
  map.setFilter("buildings-active-fill", ["==",["get","id"], S.route.budova||"__none__"]);
  map.setFilter("buildings-active-line", ["==",["get","id"], S.route.budova||"__none__"]);
  map.getSource("facades") && map.getSource("facades").setData(facadesFC());
}
/* =========================================================================
   NAVIGÁCIA
   ========================================================================= */
function go(budovaId, prieceleId, vyskytId, opts){
  vyskytId = vyskytId || null;
  opts = opts || {};
  let motivId = null;
  if(vyskytId){
    const b0 = DATA.budovy.find(x=>x.id===budovaId);
    const f0 = b0 && b0.priecelia.find(x=>x.id===prieceleId);
    const v0 = f0 && f0.vyskyty.find(x=>x.id===vyskytId);
    motivId = v0 ? (v0.motivId || null) : null;
  }
  const zmenaBudovy = budovaId !== S.route.budova;
  const zmenaPriecelia = prieceleId !== S.route.priecelie;
  const zmenaMotivu = motivId !== S.route.motiv;
  if(zmenaBudovy){ S.budovaTab = "zakladne"; S.budovaEdit = false; }
  if(zmenaPriecelia){ S.priecelieEdit = false; S.reassignPriecelie = null; }
  if(zmenaMotivu){ S.motivDetailEdit = false; const d=document.getElementById("sp-detail"); if(d) d.scrollTop=0; }
  S.route = {budova:budovaId, priecelie:prieceleId, vyskyt:vyskytId, umelec:null, motiv:motivId, list:null};
  try{
    let h = budovaId ? ("#/budova/"+budovaId) : "#/";
    if(budovaId && prieceleId) h += "/prieceli/"+prieceleId;
    if(budovaId && prieceleId && motivId) h += "/motiv/"+motivId;
    location.hash = h;
  }catch(_){}
  if(map && map.isStyleLoaded()) refreshMapSelection();
  render();
  if(budovaId && zmenaBudovy && !opts.noFit && map){
    const b = DATA.budovy.find(x=>x.id===budovaId);
    if(b) map.fitBounds(bboxLL(b.poly), {padding:odsad(150), maxZoom:18, duration:450});
  }
  panel.scrollTop = 0;
}
function goPrieceliaMotiv(budovaId, prieceleId, motivId){
  const zmenaMotivu = motivId !== S.route.motiv || S.route.vyskyt;
  if(zmenaMotivu){ S.motivDetailEdit = false; const d=document.getElementById("sp-detail"); if(d) d.scrollTop=0; }
  S.route = {budova:budovaId, priecelie:prieceleId, vyskyt:null, umelec:null, motiv:motivId||null, list:null};
  try{
    let h = "#/budova/"+budovaId+"/prieceli/"+prieceleId;
    if(motivId) h += "/motiv/"+motivId;
    location.hash = h;
  }catch(_){}
  if(map && map.isStyleLoaded()) refreshMapSelection();
  render();
}
// motív v rámci domu: detail sa vysunie v druhom stĺpci vedľa záložky Motívy
function goBudovaMotiv(budovaId, motivId){
  if(motivId !== S.route.motiv){ S.motivDetailEdit = false; const d=document.getElementById("sp-detail"); if(d) d.scrollTop=0; }
  S.budovaTab = "motivy";
  S.route = {budova:budovaId, priecelie:null, vyskyt:null, umelec:null, motiv:motivId||null, list:null};
  try{ location.hash = "#/budova/"+budovaId + (motivId ? "/motiv/"+motivId : ""); }catch(_){}
  if(map && map.isStyleLoaded()) refreshMapSelection();
  render();
}
function goMotiv(motivId){
  S.route = {budova:null, priecelie:null, vyskyt:null, umelec:null, motiv:motivId||null, list:null};
  try{ location.hash = motivId ? ("#/motiv/"+motivId) : "#/"; }catch(_){}
  if(map && map.isStyleLoaded()) refreshMapSelection();
  render();
  panel.scrollTop = 0;
}
function goMotivDetail(motivId){
  const zmenaMotivu = motivId !== S.route.motiv || S.route.list !== "motivy";
  if(zmenaMotivu){ S.motivDetailEdit = false; const d=document.getElementById("sp-detail"); if(d) d.scrollTop=0; }
  S.route = {budova:null, priecelie:null, vyskyt:null, umelec:null, motiv:motivId, list:"motivy"};
  try{ location.hash = "#/motivy/"+motivId; }catch(_){}
  if(map && map.isStyleLoaded()) refreshMapSelection();
  render();
}
function goUmelec(umelecId){
  if(umelecId !== S.route.umelec) S.umelecDetailEdit = false;
  if(umelecId && S.route.list==="umelci"){
    S.route = {...S.route, umelec:umelecId, motiv:null};
    try{ location.hash = "#/umelci/"+umelecId; }catch(_){}
  } else if(umelecId && S.route.budova && !S.route.priecelie){
    S.route = {...S.route, umelec:umelecId, motiv:null};
    try{ location.hash = "#/budova/"+S.route.budova+"/umelec/"+umelecId; }catch(_){}
  } else {
    S.route = {budova:null, priecelie:null, vyskyt:null, umelec:umelecId||null, motiv:null, list:null};
    try{ location.hash = umelecId ? ("#/umelec/"+umelecId) : "#/"; }catch(_){}
  }
  if(map && map.isStyleLoaded()) refreshMapSelection();
  render();
  panel.scrollTop = 0;
}
function goUmelecMotiv(umelecId, motivId){
  if(motivId !== S.route.motiv){ S.motivDetailEdit = false; if(detailPanel) detailPanel.scrollTop = 0; }
  S.route = {budova:null, priecelie:null, vyskyt:null, umelec:umelecId, motiv:motivId||null, list:"umelci"};
  try{ location.hash = "#/umelci/" + umelecId + (motivId ? "/motiv/" + motivId : ""); }catch(_){}
  if(map && map.isStyleLoaded()) refreshMapSelection();
  render();
}
function goDielo(vyskytId){
  // záložka Diela bola zrušená – dielo sa otvára v jeho dome a priečelí
  const ctx = findVyskytById(vyskytId);
  if(!ctx) return;
  S.budovaTab = "priecelia";
  go(ctx.b.id, ctx.f.id, vyskytId);
}
// Zavrie vysunutý detailný panel a vráti sa na to, z čoho bol otvorený.
/* Režim editovania: prepínač „Editovať“ v pravom hornom rohu mapy.
   Vypnutý = pasport len na prezeranie (žiadne úpravy, pridávanie ani mazanie). */
function renderEditModeToggle(){
  const viewport = document.getElementById("sp-viewport");
  if(!viewport || !MOZE_UPRAVOVAT) return; // prepínač vidí len prihlásený s právom upravovať
  let el = document.getElementById("sp-editmode");
  if(!el){
    el = document.createElement("div");
    el.id = "sp-editmode";
    el.className = "map-legend map-editmode";
    viewport.appendChild(el);
  }
  el.innerHTML = `<label class="zat-toggle"><input type="checkbox" data-editmode${S.editMode?" checked":""}><span class="track"></span>Editovať</label>`;
  el.querySelector("[data-editmode]").onchange = e => setEditMode(!!e.target.checked);
}
function setEditMode(on){
  S.editMode = on;
  if(!on){
    S.reassignPriecelie = null; S.planNastroj = null; S.addingVyskyt = null;
  }
  hoveredEdgeIndex = null;
  if(map && map.getSource && map.getSource("facades")) map.getSource("facades").setData(facadesFC());
  render();
}
function applyEditMode(){
  // prepínač „Editovať“ ovláda len mapu (pridávanie priečelí);
  // úpravy v paneloch má prihlásený editor dostupné stále
  appRoot.classList.toggle("map-edit-off", !S.editMode);
  // bez zapnutého „Editovať“ je všetko len na čítanie (aj pre prihláseného editora)
  const upravy = !!(MOZE_UPRAVOVAT && S.editMode);
  appRoot.classList.toggle("edit-off", !upravy);
  if(upravy) return;
  [panel, detailPanel, document.getElementById("sp-mid")].filter(Boolean).forEach(root=>{
    root.querySelectorAll("input, textarea, select").forEach(el=>{ if(el.type !== "file") el.disabled = true; });
  });
}
function closeDetail(){
  const r = S.route;
  if(r.list==="umelci" || r.list==="motivy" || r.list==="diela"){ goList(r.list); return; }
  if(r.budova && r.priecelie && (r.vyskyt || r.motiv)){ go(r.budova, r.priecelie, null, {noFit:true}); return; }
  if(r.budova){ go(r.budova, null, null, {noFit:true}); return; }
  goList(null);
}
/* Zväčšenie fotky: ikonka v pravom hornom rohu každej fotky otvorí fotku
   (aj s bodkami diel) veľkú v strede stránky. Zavrie sa krížikom, Esc alebo klikom mimo. */
function pridajZvacsenieFotiek(){
  // klik na fotku mimo bodiek ju zväčší (v režime označovania diel klik pridáva bodku)
  appRoot.querySelectorAll(".photo-wrap").forEach(wrap=>{
    const img = wrap.querySelector("img");
    if(!img || wrap.dataset.zoom) return;
    wrap.dataset.zoom = "1";
    img.addEventListener("click", ()=>{ if(!wrap.classList.contains("adding")) otvorNahlad(wrap); });
  });
}
function zavriNahlad(){
  const el = document.getElementById("sp-lightbox");
  if(el) el.remove();
}
function otvorNahlad(wrap){
  zavriNahlad();
  const box = document.createElement("div");
  box.id = "sp-lightbox";
  box.className = "lightbox";
  const kopia = wrap.cloneNode(true);
  kopia.removeAttribute("id");
  delete kopia.dataset.zoom;
  kopia.classList.remove("adding");
  kopia.querySelectorAll("[id]").forEach(x=>x.removeAttribute("id"));
  // pri Editovať sa bodky vo veľkom náhľade dajú posúvať ťahaním
  const posuvanie = UPRAVY() && wrap.id === "sp-photo";
  if(posuvanie) kopia.classList.add("posuvne");
  // klik na bodku vo veľkom náhľade otvorí dielo (ako na malej fotke)
  kopia.querySelectorAll(".vmark").forEach(d=>{
    if(posuvanie) d.addEventListener("pointerdown", e=>{
      if(e.button !== 0) return;
      e.preventDefault();
      const sx = e.clientX, sy = e.clientY;
      let tahal = false, nx = null, ny = null;
      d.setPointerCapture(e.pointerId);
      const pohyb = ev=>{
        if(!tahal && Math.hypot(ev.clientX-sx, ev.clientY-sy) < 4) return;
        tahal = true;
        const r = kopia.getBoundingClientRect();
        nx = Math.min(1, Math.max(0, (ev.clientX - r.left)/r.width));
        ny = Math.min(1, Math.max(0, (ev.clientY - r.top)/r.height));
        d.style.left = (nx*100).toFixed(3)+"%"; d.style.top = (ny*100).toFixed(3)+"%";
      };
      const koniec = ()=>{
        d.removeEventListener("pointermove", pohyb);
        d.removeEventListener("pointerup", koniec);
        d.removeEventListener("pointercancel", koniec);
        if(!tahal) return;
        d.dataset.tahal = "1";
        let najdene = null;
        DATA.budovy.forEach(b=> b.priecelia.forEach(f=> f.vyskyty.forEach(v=>{ if(v.id===d.dataset.v) najdene = {f, v}; })));
        if(najdene && nx !== null){
          najdene.v.x = nx; najdene.v.y = ny;
          saveVyskyt(najdene.v, najdene.f.id);
          const orig = wrap.querySelector(`.vmark[data-v="${d.dataset.v}"]`);
          if(orig){ orig.style.left = d.style.left; orig.style.top = d.style.top; }
        }
      };
      d.addEventListener("pointermove", pohyb);
      d.addEventListener("pointerup", koniec);
      d.addEventListener("pointercancel", koniec);
    });
    d.addEventListener("click", e=>{
      e.stopPropagation();
      if(d.dataset.tahal){ delete d.dataset.tahal; return; }
      const orig = wrap.querySelector(`.vmark[data-v="${d.dataset.v}"]`);
      zavriNahlad();
      if(orig) orig.click();
    });
  });
  const zavriet = document.createElement("button");
  zavriet.type = "button"; zavriet.className = "detail-close lightbox-close";
  zavriet.title = "Zavrieť"; zavriet.setAttribute("aria-label", "Zavrieť");
  zavriet.innerHTML = '<svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M1 1L11 11M11 1L1 11" stroke="currentColor" stroke-width="1.6" stroke-linecap="square" fill="none"/></svg>';
  zavriet.onclick = zavriNahlad;
  box.appendChild(zavriet);
  box.appendChild(kopia);
  box.addEventListener("click", e=>{ if(e.target === box) zavriNahlad(); });
  appRoot.appendChild(box);
  // veľkosť náhľadu: čo najväčšia fotka, ktorá sa zmestí do okna (bodky ostanú na mieste)
  const img = kopia.querySelector("img");
  const prisposob = ()=>{
    const nw = img.naturalWidth || 4, nh = img.naturalHeight || 3;
    const k = Math.min(window.innerWidth*0.92/nw, window.innerHeight*0.86/nh);
    kopia.style.width = Math.round(nw*k) + "px";
  };
  if(img.complete) prisposob(); else img.onload = prisposob;
}
window.addEventListener("keydown", e=>{
  if(e.key==="Escape" && document.getElementById("sp-lightbox")){ zavriNahlad(); e.stopImmediatePropagation(); }
}, true);
function addDetailCloseButton(){
  if(!appRoot.classList.contains("has-detail")) return;
  if(appRoot.classList.contains("has-mid")) return; // karta diela sa zatvára opätovným klikom na dielo
  if(S.route.budova && S.route.motiv && !S.route.priecelie) return; // motív v dome: zatvára sa opätovným klikom
  if(S.route.list==="umelci" && S.route.umelec) return; // umelec: zatvára sa opätovným klikom v zozname (hore je ceruzka)
  const btn = document.createElement("button");
  btn.className = "detail-close"; btn.type = "button";
  btn.title = "Zavrieť"; btn.setAttribute("aria-label", "Zavrieť");
  btn.innerHTML = '<svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M1 1L11 11M11 1L1 11" stroke="currentColor" stroke-width="1.6" stroke-linecap="square" fill="none"/></svg>';
  btn.onclick = closeDetail;
  detailPanel.prepend(btn);
}
function goList(name){
  if(name==="diela") name = null; // záložka Diela bola zrušená
  S.route = {budova:null, priecelie:null, vyskyt:null, umelec:null, motiv:null, list:name||null};
  try{ location.hash = name ? ("#/"+name) : "#/"; }catch(_){}
  if(map && map.isStyleLoaded()) refreshMapSelection();
  render();
  panel.scrollTop = 0;
}
function activeTab(){
  if(S.route.list==="diela") return "diela";
  if(S.route.list==="budovy" || S.route.budova) return "budovy";
  if(S.route.list==="umelci" || S.route.umelec) return "umelci";
  if(S.route.list==="motivy" || S.route.motiv) return "motivy";
  if(S.route.list==="nastavenia") return "nastavenia";
  return "prehlad";
}
function updateTabs(){
  const at = activeTab();
  appRoot.querySelectorAll("[data-tab]").forEach(btn=>{
    btn.setAttribute("aria-pressed", btn.dataset.tab===at ? "true" : "false");
  });
}
function wireTabs(){
  // Nastavenia vidí len prihlásený editor
  appRoot.querySelectorAll('[data-tab="nastavenia"]').forEach(btn=>{ btn.hidden = !MOZE_UPRAVOVAT; });
  appRoot.querySelectorAll("[data-tab]").forEach(btn=>{
    btn.onclick = ()=> goList(btn.dataset.tab);
  });
}
window.addEventListener("hashchange", ()=>{
  const mml = location.hash.match(/^#\/motivy\/([^/]+)/);
  if(mml){
    if(S.route.motiv !== mml[1] || S.route.list !== "motivy"){
      S.route = {budova:null, priecelie:null, vyskyt:null, umelec:null, motiv:mml[1], list:"motivy"};
      if(map && map.isStyleLoaded()) refreshMapSelection(); render();
    }
    return;
  }
  const mm = location.hash.match(/^#\/motiv\/([^/]+)/);
  if(mm){
    if(S.route.motiv !== mm[1]){
      S.route = {budova:null, priecelie:null, vyskyt:null, umelec:null, motiv:mm[1], list:null};
      if(map && map.isStyleLoaded()) refreshMapSelection(); render();
    }
    return;
  }
  const muc = location.hash.match(/^#\/umelci\/([^/]+)(?:\/motiv\/([^/]+))?/);
  if(muc){
    if(S.route.umelec !== muc[1] || S.route.list !== "umelci" || (S.route.motiv||null) !== (muc[2]||null)){
      S.route = {budova:null, priecelie:null, vyskyt:null, umelec:muc[1], motiv:muc[2]||null, list:"umelci"};
      if(map && map.isStyleLoaded()) refreshMapSelection(); render();
    }
    return;
  }
  const mu = location.hash.match(/^#\/umelec\/([^/]+)/);
  if(mu){
    if(S.route.umelec !== mu[1]){
      S.route = {budova:null, priecelie:null, vyskyt:null, umelec:mu[1], motiv:null, list:null};
      if(map && map.isStyleLoaded()) refreshMapSelection(); render();
    }
    return;
  }
  const mdi = location.hash.match(/^#\/diela\/([^/]+)/);
  if(mdi){
    if(S.route.vyskyt !== mdi[1]) goDielo(mdi[1]); // staré odkazy na zoznam Diela → dom a priečelie diela
    return;
  }
  const mbu = location.hash.match(/^#\/budova\/([^/]+)\/umelec\/([^/]+)/);
  if(mbu){
    if(S.route.budova !== mbu[1] || S.route.umelec !== mbu[2] || S.route.priecelie){
      if(mbu[1] !== S.route.budova){ S.budovaTab = "zakladne"; S.budovaEdit = false; }
      S.route = {budova:mbu[1], priecelie:null, vyskyt:null, umelec:mbu[2], motiv:null, list:null};
      if(map && map.isStyleLoaded()) refreshMapSelection(); render();
    }
    return;
  }
  const ml = location.hash.match(/^#\/(budovy|umelci|motivy|diela|nastavenia)$/);
  if(ml){
    if(S.route.list !== ml[1] || S.route.budova || S.route.umelec){
      S.route = {budova:null, priecelie:null, vyskyt:null, umelec:null, list:ml[1]};
      if(map && map.isStyleLoaded()) refreshMapSelection(); render();
    }
    return;
  }
  const m = location.hash.match(/^#\/budova\/([^/]+)(?:\/prieceli\/([^/]+))?(?:\/motiv\/([^/]+))?/);
  const want = m ? {budova:m[1], priecelie:m[2]||null, vyskyt:null, motiv:m[3]||null, umelec:null, list:null} : {budova:null, priecelie:null, vyskyt:null, motiv:null, umelec:null, list:null};
  if(want.budova!==S.route.budova || want.priecelie!==S.route.priecelie || want.motiv!==S.route.motiv || S.route.umelec || S.route.list){
    if(want.budova !== S.route.budova){ S.budovaTab = "zakladne"; S.budovaEdit = false; }
    if(want.motiv && !want.priecelie) S.budovaTab = "motivy";
    S.route = want; if(map && map.isStyleLoaded()) refreshMapSelection(); render();
  }
});
document.addEventListener("keydown", e=>{
  const t = e.target;
  if(t && (t.tagName==="INPUT" || t.tagName==="TEXTAREA")) return;
  if(e.key==="Escape") go(null,null);
});

/* =========================================================================
   PANEL
   ========================================================================= */
const detailPanel = document.getElementById("sp-detail");
// stredný stĺpec pre náhľad priečelia (vedľa zoznamu priečelí); detail diela sa vysunie ešte vedľa neho
const midPanel = document.getElementById("sp-mid") || (()=>{
  const a = document.createElement("aside"); a.id = "sp-mid";
  detailPanel.parentNode.insertBefore(a, detailPanel);
  return a;
})();
function render(){
  if(S.obrysy && (S.route.list!=="nastavenia" || S.route.budova)) S.obrysy = null;
  [midPanel, detailPanel].forEach(el=> el && el.classList.remove("stlpec-umelec", "vysun"));
  S._umelecPred = S._umelecOtvoreny || null; S._umelecOtvoreny = null;
  let handled = false;
  const predMid = S._midPriecelie || null;
  S._midPriecelie = null;
  appRoot.classList.remove("has-mid");
  if(S.route.motiv && S.route.list==="motivy"){
    const m = DATA.motivy.find(x=>x.id===S.route.motiv);
    if(m){
      appRoot.classList.add("has-detail");
      renderMotivyList();
      renderMotivDetailPanel(m);
      handled = true;
    }
  }
  if(!handled && S.route.umelec && S.route.list==="umelci"){
    const u = DATA.umelci.find(x=>x.id===S.route.umelec);
    if(u){
      appRoot.classList.add("has-detail");
      renderUmelciList();
      const mu = S.route.motiv ? DATA.motivy.find(x=>x.id===S.route.motiv) : null;
      if(mu){
        // zoznam umelcov | umelec v strednom stĺpci | náhľad motívu v treťom stĺpci
        appRoot.classList.add("has-mid");
        renderUmelecDetailPanel(u, midPanel);
        renderMotivDetailPanel(mu);
      } else {
        renderUmelecDetailPanel(u);
      }
      handled = true;
    }
  }
  if(!handled && S.route.list==="diela" && S.route.vyskyt){
    const ctx = findVyskytById(S.route.vyskyt);
    if(ctx){
      appRoot.classList.add("has-detail");
      renderDielaList();
      renderDieloDetailPanel(ctx.b, ctx.f, ctx.v);
      handled = true;
    }
  }
  if(!handled){
    const b = DATA.budovy.find(x=>x.id===S.route.budova);
    if(b){
      const f = b.priecelia.find(x=>x.id===S.route.priecelie);
      if(!f){
        const u = S.route.umelec ? DATA.umelci.find(x=>x.id===S.route.umelec) : null;
        const mb = S.route.motiv ? DATA.motivy.find(x=>x.id===S.route.motiv) : null;
        if(mb){
          appRoot.classList.add("has-detail");
          S.budovaTab = "motivy";
          renderBudova(b);
          renderMotivDetailPanel(mb, null, b);
        } else if(u){
          appRoot.classList.add("has-detail");
          renderBudova(b);
          renderUmelecDetailPanel(u);
        } else {
          appRoot.classList.remove("has-detail"); detailPanel.innerHTML=""; renderBudova(b);
        }
      }
      else {
        const m = S.route.motiv ? DATA.motivy.find(x=>x.id===S.route.motiv) : null;
        const v = S.route.vyskyt ? f.vyskyty.find(x=>x.id===S.route.vyskyt) : null;
        // zoznam priečelí ostane vpravo, náhľad priečelia v strednom stĺpci,
        // detail diela/motívu (ak je vybraný) v treťom stĺpci vedľa
        S.budovaTab = "priecelia";
        appRoot.classList.add("has-mid");
        S._midPriecelie = f.id;
        renderBudova(b);
        renderPriecelie(b, f, (v && v.id) || null, midPanel);
        if(predMid !== f.id) midPanel.scrollTop = 0;
        if(m){
          appRoot.classList.add("has-detail");
          renderMotivDetailPanel(m, v ? {b, f, v} : null);
        } else if(v){
          appRoot.classList.add("has-detail");
          renderAssignMotivPanel(b, f, v);
        } else {
          appRoot.classList.remove("has-detail"); detailPanel.innerHTML="";
        }
      }
      handled = true;
    }
  }
  if(!handled && S.route.motiv){
    const m = DATA.motivy.find(x=>x.id===S.route.motiv);
    if(m){ appRoot.classList.remove("has-detail"); detailPanel.innerHTML=""; renderMotiv(m); handled = true; }
  }
  if(!handled && S.route.umelec){
    const u = DATA.umelci.find(x=>x.id===S.route.umelec);
    if(u){ appRoot.classList.remove("has-detail"); detailPanel.innerHTML=""; renderUmelec(u); handled = true; }
  }
  if(!handled){
    appRoot.classList.remove("has-detail");
    detailPanel.innerHTML="";
    if(S.route.list==="budovy") renderBudovyList();
    else if(S.route.list==="umelci") renderUmelciList();
    else if(S.route.list==="motivy") renderMotivyList();
    else if(S.route.list==="diela") renderDielaList();
    else if(S.route.list==="nastavenia") renderNastavenia();
    else renderPrehlad();
  }
  if(!appRoot.classList.contains("has-mid")) midPanel.innerHTML = "";
  else if(false){ // stĺpec priečelia sa zatvára opätovným klikom na priečelie (krížik Tomáš nechce)
    const btn = document.createElement("button");
    btn.className = "detail-close"; btn.type = "button";
    btn.title = "Zavrieť priečelie"; btn.setAttribute("aria-label", "Zavrieť priečelie");
    btn.innerHTML = '<svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M1 1L11 11M11 1L1 11" stroke="currentColor" stroke-width="1.6" stroke-linecap="square" fill="none"/></svg>';
    btn.onclick = ()=> go(S.route.budova, null, null, {noFit:true});
    midPanel.prepend(btn);
  }
  pridajZvacsenieFotiek();
  addDetailCloseButton();
  applyEditMode();
  updateTabs();
}
function budovaStats(b){
  let diel = 0;
  const motivy = new Set();
  b.priecelia.forEach(f=> f.vyskyty.forEach(v=>{
    diel++;
    if(v.motivId) motivy.add(v.motivId);
  }));
  return { priecelia: b.priecelia.length, motivov: motivy.size, diel };
}
function facadeStats(f){
  const motivy = new Set();
  f.vyskyty.forEach(v=>{ if(v.motivId) motivy.add(v.motivId); });
  return { motivov: motivy.size, diel: f.vyskyty.length };
}
function facadeLabel(b, f){
  return "P" + (f.cislo || "?");
}
function dieloKod(b, f, v){
  return `${b.kod||b.id}.${f.cislo||"?"}.${v.cislo||"?"}`;
}
// „001.2.7 · motív 4.3“ alebo „001.2.7 · bez motívu“
function dieloKodPlny(b, f, v){
  const m = v.motivId ? DATA.motivy.find(x=>x.id===v.motivId) : null;
  return dieloKod(b, f, v) + (m ? " · motív " + motivKod(m) : " · bez motívu");
}
function vyskytTitle(v){
  const m = DATA.motivy.find(x=>x.id===v.motivId);
  if(m) return m.nazov || "bez názvu";
  return v.nazov || "bez názvu";
}
function motivLabel(m){
  if(!m) return "neznámy motív";
  const u = DATA.umelci.find(x=>x.id===m.umelecId);
  const nazov = m.nazov || "bez názvu";
  return `${motivKod(m)} ${nazov}` + (u ? ` – ${u.meno}` : "");
}
function motivyForBudova(b, alwaysIncludeId){
  if(!b.umelecIds || !b.umelecIds.length) return DATA.motivy;
  let list = DATA.motivy.filter(m=>b.umelecIds.includes(m.umelecId));
  if(alwaysIncludeId && !list.some(m=>m.id===alwaysIncludeId)){
    const extra = DATA.motivy.find(m=>m.id===alwaysIncludeId);
    if(extra) list = list.concat(extra);
  }
  return list.length ? list : DATA.motivy;
}
// motívy umelcov priradených k domu (prázdne, keď dom umelca nemá alebo jeho umelci motívy ešte nemajú)
function motivyDomu(b){
  if(!b || !b.umelecIds || !b.umelecIds.length) return [];
  return DATA.motivy.filter(m=>b.umelecIds.includes(m.umelecId));
}
// možnosti pre výber motívu: motívy umelcov domu (dom bez umelca = všetky motívy)
function motivOptionsHtml(b, selectedId, label){
  label = label || motivLabel;
  const opt = m => `<option value="${esc(m.id)}"${m.id===selectedId?" selected":""}>${esc(label(m))}</option>`;
  if(!b || !b.umelecIds || !b.umelecIds.length) return DATA.motivy.map(opt).join("");
  // len motívy umelcov domu; motív iného umelca sa ukáže, len ak ho dielo už má priradený
  const vlastne = motivyDomu(b);
  const vybraty = selectedId && !vlastne.some(m=>m.id===selectedId) ? DATA.motivy.find(m=>m.id===selectedId) : null;
  return vlastne.concat(vybraty ? [vybraty] : []).map(opt).join("");
}
function motivyUmelcaOptions(umelecId, selectedId){
  const list = umelecId ? motivyByUmelec(umelecId) : DATA.motivy.filter(m=>!m.umelecId || !DATA.umelci.some(u=>u.id===m.umelecId));
  const sel = list.some(m=>m.id===selectedId);
  return `${sel ? "" : `<option value="" selected>— vyber motív —</option>`}${list.map(m=>`<option value="${esc(m.id)}"${m.id===selectedId?" selected":""}>${esc(motivKod(m))} ${esc(m.nazov||"bez názvu")}</option>`).join("")}<option value="__novy__">+ Pridať nový motív</option>`;
}
function motivyByUmelec(umelecId){
  return DATA.motivy.filter(m=>m.umelecId===umelecId).sort((a,b)=>(a.cislo||9999)-(b.cislo||9999));
}
function budovyByUmelec(umelecId){
  return DATA.budovy.filter(b=>(b.umelecIds||[]).includes(umelecId));
}
function crumb(parts){
  return `<nav class="crumb">${parts.map((p,i)=>
    (i?'<span>›</span>':'') + (p.go!==undefined
      ? `<a tabindex="0" data-go='${p.go}'${p.red?' style="color:var(--survey)"':''}>${esc(p.t)}</a>`
      : `<span${p.red?' style="color:var(--survey)"':''}>${esc(p.t)}</span>`)).join("")}</nav>`;
}
function motivCountsAll(){
  const counts = {};
  DATA.budovy.forEach(b=> b.priecelia.forEach(f=> f.vyskyty.forEach(v=>{
    const k = v.motivId || "";
    counts[k] = (counts[k]||0)+1;
  })));
  return counts;
}
function motivStats(motivId){
  const budovySet = new Set();
  const prieceliaSet = new Set();
  let diel = 0;
  DATA.budovy.forEach(b=> b.priecelia.forEach(f=> f.vyskyty.forEach(v=>{
    if(v.motivId===motivId){
      budovySet.add(b.id);
      prieceliaSet.add(f.id);
      diel++;
    }
  })));
  return { budov: budovySet.size, priecelia: prieceliaSet.size, diel };
}
function renderPrehlad(){
  const n = DATA.budovy.length;
  const counts = motivCountsAll();
  const totalVyskytov = Object.values(counts).reduce((a,c)=>a+c,0);

  panel.innerHTML = `<div class="pad">
    <p class="eyebrow">Podklad</p>
    <h2 class="title">Sídlisko Píly<br>na reálnej mape</h2>
    <h3 class="sec">Sídlisko v číslach</h3>
    <table class="meta">
      <tr><th>Domy</th><td>${n}</td></tr>
      <tr><th>Umelci</th><td>${DATA.umelci.length}</td></tr>
      <tr><th>Motívy</th><td>${DATA.motivy.length}</td></tr>
      <tr><th>Diela</th><td>${totalVyskytov}</td></tr>
    </table>
  </div>`;
  wire();
}
function renderBudovyList(){
  const n = DATA.budovy.length;
  panel.innerHTML = `<div class="pad">
    <div class="pevna-hlavicka">
    <p class="eyebrow">Katalóg</p>
    <h2 class="title">Budovy <span class="kod">${n}</span></h2>
    <div class="edit-miesto"></div>
    </div>
    ${n ? `<ul class="list">${DATA.budovy.slice().sort((x,y)=>String(x.kod||x.id).localeCompare(String(y.kod||y.id), "sk", {numeric:true, sensitivity:"base"})).map(b=>{
        const kod = b.kod || b.id;
        const s = budovaStats(b);
        const adresa = b.adresa || b.nazov || "";
        return `<li><button class="fitem" data-b="${b.id}">
        <span class="fname fname-budova">${esc(kod)}${adresa ? `<span class="fadresa">${esc(adresa)}</span>` : ""}</span>
        <span class="fdir">${pMotivov(s.motivov)} · ${pDiel(s.diel)}</span>
      </button></li>`;
      }).join("")}</ul>` : `<div class="empty">Zatiaľ žiadne domy.</div>`}
  </div>`;
  rozdelPevnuHlavicku(panel);
  wire();
  panel.querySelectorAll(".list .fitem[data-b]").forEach(el=>{
    el.addEventListener("mouseenter", ()=> zvyrazniDom(el.dataset.b));
    el.addEventListener("mouseleave", ()=> zvyrazniDom(null));
  });
}
function renderNastavenia(){
  if(S.obrysy){ renderObrysyNahlad(); return; }
  panel.innerHTML = `<div class="pad">
    <p class="eyebrow">Pasport</p>
    <h2 class="title">Nastavenia</h2>
    <div class="edit-miesto"></div>
    ${MOZE_UPRAVOVAT ? `
    <h3 class="sec">Prevziať opravené obrysy domov z Mapboxu</h3>
    <p class="hint">Súbor stiahneš v Mapboxe: Data Workbench → Legacy datasets → menu pri datasete s budovami → Download (GeoJSON). Najprv sa ukáže prehľad zmien, uloží sa až po potvrdení.</p>
    <div class="row" style="margin-top:8px">
      <button class="tool" id="sp-obrysy-subor">Zo súboru GeoJSON</button>
      <input type="file" id="sp-obrysy-input" accept=".geojson,.json,application/geo+json,application/json" hidden>
    </div>
    <h3 class="sec">Katalóg všetkých motívov</h3>
    <p class="hint">Zoznam všetkých motívov naraz, aj tých bez priradeného umelca.</p>
    <div class="row" style="margin-top:8px"><button class="tool" id="sp-nast-motivy">Otvoriť katalóg motívov</button></div>` : `<div class="empty">Nastavenia sú dostupné len pre prihláseného editora.</div>`}
  </div>`;
  const nm = panel.querySelector("#sp-nast-motivy");
  if(nm) nm.onclick = ()=> goList("motivy");
  wire();
  const bs = panel.querySelector("#sp-obrysy-subor"), bi = panel.querySelector("#sp-obrysy-input");
  if(bs && bi){
    bs.onclick = ()=> bi.click();
    bi.onchange = async ()=>{
      const file = bi.files[0]; bi.value = "";
      if(!file) return;
      try{ pripravObrysy(obrysyZGeoJSON(JSON.parse(await file.text())), "súbor " + file.name); }
      catch(err){ alert("Súbor sa nepodarilo prečítať: " + (err.message || err)); }
    };
  }
}

/* =========================================================================
   PREVZATIE OBRYSOV DOMOV Z MAPBOXU
   Obrysy v pasporte sú uložené vo WordPresse. Tomáš ich opravuje v Mapboxe
   (vrstva „Budovy_sidliska“ / „budovy pily“) – tu sa dajú prevziať: z vrstvy
   v načítanej mape alebo zo súboru GeoJSON exportovaného z Mapbox Studia.
   ========================================================================= */
const normText = t => String(t||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase();
const normKod = k => normText(k).replace(/\s+/g,"").replace(/(^|[^0-9])0+(?=\d)/g,"$1");
// všetky vonkajšie obrysy (MultiPolygon = viac častí), najväčší prvý
function ringy(geom){
  if(!geom) return [];
  let rings = [];
  if(geom.type==="Polygon") rings = [geom.coordinates[0]];
  else if(geom.type==="MultiPolygon") rings = geom.coordinates.map(p=>p[0]);
  else return [];
  const plocha = r => { const l = toLocalPoly(r); let a=0; for(let i=0;i<l.length;i++){ const p=l[i], q=l[(i+1)%l.length]; a += p[0]*q[1]-q[0]*p[1]; } return Math.abs(a/2); };
  return rings.filter(r=>r && r.length>=4).sort((x,y)=>plocha(y)-plocha(x)).map(r0=>{
    let r = r0.map(p=>[+p[0], +p[1]]);
    const a = r[0], z = r[r.length-1];
    if(a[0]===z[0] && a[1]===z[1]) r = r.slice(0,-1);
    // vynechá takmer zhodné po sebe idúce body (< 5 cm)
    const out = [];
    r.forEach(p=>{ if(!out.length || llDistanceMeters(out[out.length-1], p, p[0], p[1]) > 0.05) out.push(p); });
    if(out.length>2 && llDistanceMeters(out[0], out[out.length-1], out[0][0], out[0][1]) <= 0.05) out.pop();
    return out.length >= 3 ? out : null;
  }).filter(Boolean);
}
function vonkajsiRing(geom){ return ringy(geom)[0] || null; }
function kodZVlastnosti(props, fid){
  const p = props || {};
  const kluc = Object.keys(p).find(k=> ["id","kod","kód","oznacenie","označenie","cislo","číslo","name","nazov","názov"].includes(k.toLowerCase()));
  const v = kluc ? p[kluc] : fid;
  return v===undefined || v===null ? "" : String(v);
}
function obrysyZGeoJSON(gj){
  const feats = gj && gj.type==="FeatureCollection" ? gj.features : (gj && gj.type==="Feature" ? [gj] : null);
  if(!feats) throw new Error("Nie je to GeoJSON so zoznamom objektov (FeatureCollection).");
  const out = [];
  feats.forEach(f=>{ const kod = kodZVlastnosti(f.properties, f.id); ringy(f.geometry).forEach(ring=> out.push({kod, poly: ring})); });
  if(!out.length) throw new Error("V súbore nie sú žiadne polygóny.");
  return out;
}
// dlaždice mapy (web mercator)
function dlazdica(ll, z){
  const n = Math.pow(2, z), lat = ll[1]*Math.PI/180;
  return [(ll[0]+180)/360*n, (1 - Math.log(Math.tan(lat) + 1/Math.cos(lat))/Math.PI)/2*n];
}
function zDlazdice(x, y, z){
  const n = Math.pow(2, z);
  return [x/n*360-180, Math.atan(Math.sinh(Math.PI*(1-2*y/n)))*180/Math.PI];
}
// kúsok „a“ je celý obsiahnutý v „b“ (iná dlaždica ho orezala)
function obsiahnuty(a, b){ return a.every(p=> bodVPolygone(p, b) || vzdialenostOdObrysu(p, b) <= 0.3); }
function dotykajuSa(a, b){ return a.some(p=> bodVPolygone(p, b) || vzdialenostOdObrysu(p, b) <= 0.5) || b.some(p=> bodVPolygone(p, a) || vzdialenostOdObrysu(p, a) <= 0.5); }
function vycistiKusy(kusy){
  const kl = k => k.poly.map(p=>p[0].toFixed(7)+","+p[1].toFixed(7)).join(";");
  let u = kusy.filter((k,i)=> kusy.findIndex(x=>kl(x)===kl(k))===i);
  u = u.filter((k,i)=> !u.some((x,j)=> j!==i && obsiahnuty(k.poly, x.poly) && !(obsiahnuty(x.poly, k.poly) && j>i)));
  return u;
}
async function obrysyZMapy(){
  if(!map || !map.getStyle) throw new Error("Mapa nie je načítaná.");
  const vrstvy = (map.getStyle().layers||[]).filter(l=> l.source && l["source-layer"] && /budov/.test(normText(l.id + " " + l["source-layer"])));
  if(!vrstvy.length) throw new Error("V mape sa nenašla vrstva s budovami (napr. „Budovy_sidliska“). Skús to zo súboru GeoJSON.");
  const pred = {center: map.getCenter(), zoom: map.getZoom(), bearing: map.getBearing ? map.getBearing() : 0, pitch: map.getPitch ? map.getPitch() : 0};
  const bb = bboxLL(DATA.budovy.flatMap(b=>b.poly));
  const bbX = [[bb[0][0]-0.002, bb[0][1]-0.0015], [bb[1][0]+0.002, bb[1][1]+0.0015]];
  // rozsah priblížení, ktoré zdroj naozaj obsahuje
  let minZ = 0, maxZ = 16;
  vrstvy.forEach(l=>{ const src = map.getSource(l.source) || {}; if(src.minzoom!=null) minZ = Math.max(minZ, src.minzoom); if(src.maxzoom!=null) maxZ = Math.min(22, Math.max(src.maxzoom, 0)); });
  maxZ = Math.max(minZ, Math.min(maxZ, 18));
  // najvyššie priblíženie, kde je celé sídlisko v jednej dlaždici (tam sa nič neoreže)
  let zJedna = null;
  for(let z = maxZ; z >= minZ; z--){
    const t0 = dlazdica(bbX[0], z), t1 = dlazdica(bbX[1], z);
    if(Math.floor(t0[0])===Math.floor(t1[0]) && Math.floor(t0[1])===Math.floor(t1[1])){ zJedna = z; break; }
  }
  const zoomy = [...new Set([maxZ, maxZ-1, 14, zJedna].filter(z=> z!=null && z>=minZ && z<=maxZ))].sort((x,y)=>y-x);
  const pockaj = ()=> new Promise(res=>{ let hotovo=false; const k=()=>{ if(!hotovo){ hotovo=true; res(); } }; map.once("idle", k); setTimeout(k, 8000); });
  const poZoome = {};
  try{
    for(const z of zoomy){
      const skupiny = new Map();
      const t0 = dlazdica([bbX[0][0], bbX[1][1]], z), t1 = dlazdica([bbX[1][0], bbX[0][1]], z);
      for(let x = Math.floor(t0[0]); x <= Math.floor(t1[0]); x++){
        for(let y = Math.floor(t0[1]); y <= Math.floor(t1[1]); y++){
          map.jumpTo({center: zDlazdice(x+0.5, y+0.5, z), zoom: z + 0.01, bearing: 0, pitch: 0});
          await pockaj();
          vrstvy.forEach(l=>{
            map.querySourceFeatures(l.source, {sourceLayer: l["source-layer"]}).forEach(f=>{
              const kod = kodZVlastnosti(f.properties, f.id);
              ringy(f.geometry).forEach(ring=>{
                const kluc = (f.id!==undefined && f.id!==null ? "id:"+f.id : "") || (kod ? "kod:"+kod : "") || ("bez:" + z + ":" + JSON.stringify(ring[0]));
                if(!skupiny.has(kluc)) skupiny.set(kluc, []);
                skupiny.get(kluc).push({kod, poly: ring});
              });
            });
          });
        }
      }
      poZoome[z] = skupiny;
    }
  } finally {
    map.jumpTo(pred);
  }
  const kluce = new Set(); zoomy.forEach(z=> poZoome[z].forEach((v,k)=>kluce.add(k)));
  const out = [];
  let rozdelene = 0;
  kluce.forEach(k=>{
    if(k.startsWith("bez:") && !k.startsWith("bez:" + zoomy[0] + ":")) return; // bez označenia: len z najpresnejšieho priblíženia
    const ref = zJedna!=null && poZoome[zJedna] && poZoome[zJedna].get(k) ? vycistiKusy(poZoome[zJedna].get(k)) : null;
    let vysledok = null;
    for(const z of zoomy){
      const kusy = poZoome[z].get(k); if(!kusy) continue;
      const u = vycistiKusy(kusy);
      if(z===zJedna){ vysledok = u; break; }
      // rovnaký počet častí ako v celej dlaždici = nič nie je orezané hranicou dlaždice
      if(ref ? (u.length===ref.length && u.every(x=> ref.some(r=> prekryv(x.poly, r.poly) >= 0.8)))
             : (u.length===1 || u.every((x,i)=> u.every((y,j)=> i===j || !dotykajuSa(x.poly, y.poly))))){ vysledok = u; break; }
    }
    if(vysledok) out.push(...vysledok); else rozdelene++;
  });
  if(!out.length) throw new Error("Vo vrstve „" + vrstvy.map(l=>l.id).join(", ") + "“ sa nenašli žiadne polygóny.");
  out.rozdelene = rozdelene;
  out.vrstvy = vrstvy.map(l=>l.id);
  return out;
}
function bodVPolygone(ll, poly){
  const ref = poly[0];
  return inPoly(localXY(ll[0], ll[1], ref[0], ref[1]), poly.map(p=>localXY(p[0], p[1], ref[0], ref[1])));
}
// vzdialenosť bodu od obrysu (v metroch)
function vzdialenostOdObrysu(ll, poly){
  const ref = ll, P = [0,0];
  let min = Infinity;
  for(let i=0;i<poly.length;i++){
    const a = localXY(poly[i][0], poly[i][1], ref[0], ref[1]);
    const c = localXY(poly[(i+1)%poly.length][0], poly[(i+1)%poly.length][1], ref[0], ref[1]);
    const dx=c[0]-a[0], dy=c[1]-a[1], d2=dx*dx+dy*dy||1e-9;
    const t = Math.max(0, Math.min(1, ((P[0]-a[0])*dx + (P[1]-a[1])*dy)/d2));
    min = Math.min(min, Math.hypot(a[0]+t*dx-P[0], a[1]+t*dy-P[1]));
  }
  return min;
}
// rovnaký tvar = každý roh jedného obrysu leží do 1 m od hrany druhého a naopak
// (mapa ukladá súradnice zaokrúhlené, prípadne vynechá rohy ležiace na priamke)
function rovnakyTvar(a, b, tol){
  tol = tol || 1.0;
  return a.every(p=> vzdialenostOdObrysu(p, b) <= tol) && b.every(p=> vzdialenostOdObrysu(p, a) <= tol);
}
// miera prekrytia dvoch obrysov 0–1: podiel rohov, ktoré ležia v druhom obryse alebo pri jeho hrane
// (stred tvaru L alebo U môže ležať mimo domu, preto nie podľa stredu)
function prekryv(a, b){
  const v = (x, y)=> x.filter(p=> bodVPolygone(p, y) || vzdialenostOdObrysu(p, y) <= 2).length / x.length;
  return (v(a, b) + v(b, a)) / 2;
}
// priradí priečelie na stranu nového obrysu, ktorá najlepšie sedí so starou stenou
function najdiNovuStranu(edgeLL, poly){
  if(!edgeLL) return null;
  const [A, C] = edgeLL, ref = A;
  const a = localXY(A[0],A[1],ref[0],ref[1]), c = localXY(C[0],C[1],ref[0],ref[1]);
  const mid = [(a[0]+c[0])/2, (a[1]+c[1])/2], ang = Math.atan2(c[1]-a[1], c[0]-a[0]), len = Math.hypot(c[0]-a[0], c[1]-a[1]);
  let best = null, bestSkore = Infinity;
  for(let i=0;i<poly.length;i++){
    const p = localXY(poly[i][0], poly[i][1], ref[0], ref[1]), q = localXY(poly[(i+1)%poly.length][0], poly[(i+1)%poly.length][1], ref[0], ref[1]);
    const m2 = [(p[0]+q[0])/2, (p[1]+q[1])/2], l2 = Math.hypot(q[0]-p[0], q[1]-p[1]);
    let d = Math.abs(Math.atan2(q[1]-p[1], q[0]-p[0]) - ang) % Math.PI; d = Math.min(d, Math.PI-d);
    const vzd = Math.hypot(m2[0]-mid[0], m2[1]-mid[1]);
    if(vzd > Math.max(4, len*0.35) || d > 25*Math.PI/180) continue;
    const skore = vzd + d*20 + Math.abs(l2-len)*0.2;
    if(skore < bestSkore){ bestSkore = skore; best = i; }
  }
  return best === null ? null : {i: best, skore: bestSkore};
}
function pripravObrysy(nove, zdroj){
  const vyuzite = new Set();
  const zmeny = [], rovnake = [], nove_domy = [];
  // všetky možné dvojice (nový obrys, dom v pasporte), najlepšie zhody sa priradia ako prvé –
  // keď je dom rozdelený na dve časti, starý dom dostane väčšiu/lepšie sediacu časť, druhá je nový dom
  const dvojice = [];
  nove.forEach((n, idx)=>{
    const nk = normKod(n.kod);
    const bbN = bboxLL(n.poly);
    DATA.budovy.forEach(x=>{
      const q = bboxLL(x.poly);
      if(q[1][0] < bbN[0][0]-0.0005 || q[0][0] > bbN[1][0]+0.0005 || q[1][1] < bbN[0][1]-0.0004 || q[0][1] > bbN[1][1]+0.0004) return;
      const pr = prekryv(n.poly, x.poly);
      // zhoda podľa označenia platí len vtedy, keď dom leží na tom istom mieste (ID môže byť aj poradové číslo)
      const kodom = !!nk && normKod(x.kod) === nk && pr >= 0.3;
      if(kodom || pr >= 0.5) dvojice.push({idx, b: x, pr, kodom, skore: pr + (kodom ? 1 : 0)});
    });
  });
  dvojice.sort((p, q)=> q.skore - p.skore);
  const prir = {};
  dvojice.forEach(d=>{ if(prir[d.idx] || vyuzite.has(d.b.id)) return; prir[d.idx] = d; vyuzite.add(d.b.id); });
  nove.forEach((n, idx)=>{
    const d = prir[idx];
    if(!d){ nove_domy.push(n); return; }
    const b = d.b, podla = d.kodom ? "označenia" : "polohy";
    // presný súbor: aj malá úprava (od 10 cm) je zmena; z mapy (zjednodušené) až od 1 m
    if(rovnakyTvar(b.poly, n.poly, zdroj === "mapa" ? 1.0 : 0.1)){ rovnake.push(b); return; }
    // premapovanie priečelí na nový obrys
    const priradenie = [];
    const obsadene = {};
    b.priecelia.forEach(f=>{
      const r = f.unresolved ? null : najdiNovuStranu(f.edgeLL || (f.edgeIndex!=null ? edgeLLOf(b.poly, f.edgeIndex) : null), n.poly);
      priradenie.push({f, r});
      if(r && (!obsadene[r.i] || obsadene[r.i].r.skore > r.skore)) obsadene[r.i] = {f, r};
    });
    priradenie.forEach(x=>{ if(x.r && obsadene[x.r.i].f !== x.f) x.r = null; });
    zmeny.push({b, poly: n.poly, podla, priradenie, strateneP: priradenie.filter(x=>!x.r).map(x=>x.f)});
  });
  const bezObrysu = DATA.budovy.filter(b=> !vyuzite.has(b.id));
  S.obrysy = {zdroj, zmeny, rovnake, nove_domy, bezObrysu, rozdelene: nove.rozdelene||0, vrstvy: nove.vrstvy||null, pridatNove: true};
  render();
}
function renderObrysyNahlad(){
  const o = S.obrysy;
  const strateneSpolu = o.zmeny.reduce((a,z)=>a+z.strateneP.length, 0);
  const lbl = b => esc(b.kod || b.id);
  panel.innerHTML = `<div class="pad">
    <p class="eyebrow">Prevziať obrysy · ${esc(o.zdroj)}${o.vrstvy ? " · vrstva " + esc(o.vrstvy.join(", ")) : ""}</p>
    <h2 class="title">Prehľad zmien</h2>
    <table class="meta">
      <tr><th>Nový obrys</th><td>${pDomov(o.zmeny.length)}</td></tr>
      <tr><th>Bez zmeny</th><td>${pDomov(o.rovnake.length)}</td></tr>
      <tr><th>Nové domy</th><td>${pDomov(o.nove_domy.length)}</td></tr>
      <tr><th>V Mapboxe chýbajú</th><td>${pDomov(o.bezObrysu.length)}</td></tr>
      ${o.rozdelene ? `<tr><th>Preskočené</th><td>${pDomov(o.rozdelene)} (rozdelené hranicou dlaždice mapy – použi súbor GeoJSON)</td></tr>` : ""}
    </table>
    ${strateneSpolu ? `<p class="hint" style="color:var(--survey)">${pPriecelia(strateneSpolu)} sa nepodarí priradiť k novej stene. Ostanú v dome aj s fotkami a dielami ako „nepriradené“ a priradíš ich cez ceruzku pri priečelí.</p>` : ""}
    ${o.zmeny.length ? `<h3 class="sec">Nový obrys</h3><ul class="list">${o.zmeny.map(z=>`<li><button class="fitem" data-obrys-b="${esc(z.b.id)}">
      <span class="fname">${lbl(z.b)}</span>
      <span class="fdir">podľa ${z.podla}${z.strateneP.length ? ` · <span style="color:var(--survey)">nepriradené: ${z.strateneP.map(f=>"P"+(f.cislo||"?")).join(", ")}</span>` : ""}</span>
    </button></li>`).join("")}</ul>` : ""}
    ${o.nove_domy.length ? `<h3 class="sec">Nové domy</h3>
      <label class="hint" style="display:flex;gap:8px;align-items:center"><input type="checkbox" id="sp-obrysy-pridat"${o.pridatNove?" checked":""}> pridať ich do pasportu</label>
      <p class="hint">${o.nove_domy.map(n=> esc(n.kod || "bez označenia")).join(", ")}</p>` : ""}
    ${o.bezObrysu.length ? `<h3 class="sec">V Mapboxe chýbajú</h3><p class="hint">${o.bezObrysu.map(lbl).join(", ")} – tieto domy ostanú bez zmeny.</p>` : ""}
    <div class="row" style="margin-top:22px">
      <button class="tool" id="sp-obrysy-ulozit" aria-pressed="true"${(o.zmeny.length || o.nove_domy.length) ? "" : " disabled"}>Uložiť zmeny</button>
      <button class="tool" id="sp-obrysy-zrusit">Zrušiť</button>
    </div>
  </div>`;
  // pri prechode myšou: starý obrys červený, nový obrys z Mapboxu ako modrá čiara
  const ukazNovy = poly=>{
    if(!map || !map.getSource) return;
    const data = {type:"FeatureCollection", features: poly ? [{type:"Feature", properties:{}, geometry:{type:"Polygon", coordinates:[poly.concat([poly[0]])]}}] : []};
    if(map.getSource("obrys-novy")) map.getSource("obrys-novy").setData(data);
    else if(map.addSource){
      map.addSource("obrys-novy", {type:"geojson", data});
      map.addLayer({id:"obrys-novy-line", type:"line", source:"obrys-novy", paint:{"line-color":"#1f6fd0", "line-width":3}});
    }
  };
  panel.querySelectorAll("[data-obrys-b]").forEach(el=>{
    const z = o.zmeny.find(x=>x.b.id===el.dataset.obrysB);
    el.addEventListener("mouseenter", ()=>{ zvyrazniDom(el.dataset.obrysB); ukazNovy(z && z.poly); });
    el.addEventListener("mouseleave", ()=>{ zvyrazniDom(null); ukazNovy(null); });
    el.onclick = ()=>{ if(map && z) map.fitBounds(bboxLL(z.poly.concat(z.b.poly)), {padding:odsad(100), maxZoom:19, duration:500}); };
  });
  const ch = panel.querySelector("#sp-obrysy-pridat");
  if(ch) ch.onchange = ()=>{ o.pridatNove = ch.checked; };
  panel.querySelector("#sp-obrysy-zrusit").onclick = ()=>{ S.obrysy = null; render(); };
  panel.querySelector("#sp-obrysy-ulozit").onclick = ()=> ulozObrysy();
}
async function ulozObrysy(){
  const o = S.obrysy;
  const ops = [], potom = [];   // zmeny v pamäti sa urobia až po úspešnom uložení
  o.zmeny.forEach(z=>{
    const b = z.b;
    ops.push({op:"update", tabulka:"budovy", row:{id:b.id, poly:z.poly, updated_at:new Date().toISOString()}});
    potom.push(()=>{ b.poly = z.poly; });
    z.priradenie.forEach(({f, r})=>{
      let zmena;
      if(r){
        const e = edgeInfo(z.poly, r.i);
        zmena = {edgeIndex:r.i, smer:e.smer, dlzka:e.lenM, edgeLL:edgeLLOf(z.poly, r.i), unresolved:false};
      } else {
        zmena = {edgeIndex:null, unresolved:true};
      }
      ops.push({op:"upsert", tabulka:"priecelia", row:prieceliaRow({...f, ...zmena}, b.id)});
      potom.push(()=> Object.assign(f, zmena));
    });
  });
  if(o.pridatNove) o.nove_domy.forEach(n=>{
    const b = {
      id: "b"+Date.now().toString(36)+Math.random().toString(36).slice(2,7), kod: n.kod || "", nazov:"", adresa:"",
      rok:"", etapa:"", oznacenie:"", typ:"bytový dom", zateplenie:"nezateplené", stav:"",
      umelecIds:[], get umelecId(){ return this.umelecIds[0] || ""; },
      popis:"", odovzdanie:"", pramen:"", poly:n.poly, podklady:[], priecelia:[]
    };
    ops.push({op:"upsert", tabulka:"budovy", row:{...budovaRow(b), poly:n.poly}});
    potom.push(()=> DATA.budovy.push(b));
  });
  const btn = panel.querySelector("#sp-obrysy-ulozit");
  if(btn){ btn.disabled = true; btn.textContent = "Ukladám…"; }
  let chyba = WP_DATA ? null : "Ukladanie funguje len vo WordPresse.";
  for(let i=0; i<ops.length && !chyba; i+=400) chyba = await wpPost("zapis-davka", {ops: ops.slice(i, i+400)});
  if(chyba){
    alert("Zmeny sa nepodarilo uložiť: " + chyba + "\nObnov stránku a skús to znova.");
    if(btn){ btn.disabled = false; btn.textContent = "Uložiť zmeny"; }
    return;
  }
  potom.forEach(fn=>fn());
  S.obrysy = null;
  if(map && map.getSource && map.getSource("buildings")){ map.getSource("buildings").setData(buildingsFC()); }
  if(map && map.getSource && map.getSource("labels")){ map.getSource("labels").setData(labelsFC()); }
  if(map && map.getSource && map.getSource("facades")){ map.getSource("facades").setData(facadesFC()); }
  render();
  alert("Hotovo: " + pDomov(o.zmeny.length) + " s novým obrysom" + (o.pridatNove && o.nove_domy.length ? ", pridané nové: " + o.nove_domy.length : "") + ".");
}
function zvyrazniDom(id){
  if(map && map.getLayer && map.getLayer("buildings-hover-fill"))
    map.setFilter("buildings-hover-fill", ["==",["get","id"], id||"__none__"]);
}
function renderUmelciList(){
  const editing = !!S.umelciEdit;
  const editToggle = `<div class="row edit-top">
    <a data-umelci-edit-toggle tabindex="0" class="edit-toggle" role="button" title="${editing?"Hotovo":"Upraviť"}" aria-label="${editing?"Hotovo":"Upraviť"}" aria-pressed="${editing}">${editing?IKONA.hotovo:IKONA.upravit}</a>
  </div><div class="edit-miesto"></div>`;
  panel.innerHTML = `<div class="pad">
    <div class="pevna-hlavicka">
    <p class="eyebrow">Katalóg</p>
    <h2 class="title">Umelci <span class="kod">${DATA.umelci.length}</span></h2>
    ${editToggle}
    </div>
    ${DATA.umelci.length ? `<ul class="list">${DATA.umelci.slice().sort((a,b)=> ((+a.cislo||9999) - (+b.cislo||9999)) || (a.meno||"").localeCompare(b.meno||"", "sk")).map(u=> editing ? `
      <li><div class="fitem-edit${S.route.umelec===u.id?" is-active":""}">
        <span class="fname" style="display:flex;align-items:baseline;flex:1;min-width:0">
          <input class="inline-cislo" type="number" min="1" data-uid="${esc(u.id)}" data-ufield="cislo" value="${esc(u.cislo||"")}" title="Číslo umelca" aria-label="Číslo umelca">
          <input class="inline-text" data-uid="${esc(u.id)}" data-ufield="meno" value="${esc(u.meno)}" placeholder="meno umelca" aria-label="Meno umelca">
        </span>
        <button type="button" class="inline-kos" data-udel="${esc(u.id)}" title="Zmazať umelca" aria-label="Zmazať umelca">${IKONA.zmazat}</button>
      </div>      </li>` : `
      <li><button class="fitem${S.route.umelec===u.id?" is-active":""}" data-u="${esc(u.id)}">
        <span class="fname"><span class="kod" style="margin-right:6px">${u.cislo||"?"}</span>${esc(u.meno || "bez mena")}</span>
        <span class="fdir">${pMotivov(motivyByUmelec(u.id).length)} · ${pDomov(budovyByUmelec(u.id).length)}</span>
      </button></li>`).join("")}</ul>` : `<div class="empty">Zatiaľ žiadni umelci. Pridaj prvého nižšie.</div>`}
    ${editing ? `<ul class="list"><li><div class="fitem-edit">
        <span class="fname" style="display:flex;align-items:baseline;flex:1;min-width:0">
          <span class="kod" style="width:2.3ch;margin-right:6px;flex:none">${dalsieCisloUmelca()}</span>
          <input class="inline-text" id="sp-new-umelec-name" placeholder="nový umelec…" aria-label="Meno nového umelca">
        </span>
      </div></li></ul>` : ""}
  </div>`;
  rozdelPevnuHlavicku(panel);
  wire();
  wireUmelciList();
}
// pevná hlavička stĺpca: obsah pod ňou sa posúva vo vlastnom priestore, takže hlavička môže byť
// priehľadná ako zvyšok stĺpca (mapa presvitá) a text zoznamu pod ňou nepresvitá
function rozdelPevnuHlavicku(R){
  const h = R && R.querySelector(".pad > .pevna-hlavicka");
  if(!h) return;
  const pad = h.parentNode;
  const posuv = document.createElement("div");
  posuv.className = "posuvna-cast";
  while(h.nextSibling) posuv.appendChild(h.nextSibling);
  pad.appendChild(posuv);
  // pri prekreslení toho istého stĺpca ostane posunutie; pri inom obsahu sa začne hore
  const kluc = h.textContent.replace(/\s+/g, " ").trim();
  if(R._posuvKluc === kluc) posuv.scrollTop = R._posuv || 0;
  R._posuvKluc = kluc; R._posuv = posuv.scrollTop;
  posuv.addEventListener("scroll", ()=>{ R._posuv = posuv.scrollTop; });
}
function wireUmelciList(){
  panel.querySelectorAll("[data-umelci-edit-toggle]").forEach(el=>{
    el.onclick = ()=>{ S.umelciEdit = !S.umelciEdit; render(); };
    el.onkeydown = e => { if(e.key==="Enter") el.click(); };
  });
  panel.querySelectorAll("[data-ufield]").forEach(el=>{
    el.oninput = ()=>{
      const u = DATA.umelci.find(x=>x.id===el.dataset.uid); if(!u) return;
      const pole = el.dataset.ufield;
      u[pole] = pole==="cislo" ? cisloOf(el.value) : el.value;
      saveUmelecDebounced(u.id, u);
    };
  });
  panel.querySelectorAll("[data-udel]").forEach(el=>{
    el.onclick = ()=>{
      const u = DATA.umelci.find(x=>x.id===el.dataset.udel); if(!u) return;
      if(!confirm("Naozaj zmazať umelca „" + (u.meno||"bez mena") + "“? Jeho motívy ostanú, len bez autora.")) return;
      zmazUmelca(u);
      if(S.route.umelec===u.id) goUmelec(null); else render();
    };
  });
  const nameInput = panel.querySelector("#sp-new-umelec-name");
  if(nameInput){
    // prázdny riadok na konci zoznamu: meno + Enter (alebo klik mimo) pridá umelca
    nameInput.onkeydown = e => { if(e.key==="Enter") nameInput.blur(); };
    nameInput.onchange = ()=>{
      const meno = (nameInput.value||"").trim();
      if(!meno) return;
      const u = { id:"u"+Date.now().toString(36)+Math.random().toString(36).slice(2,6), meno, popis:"", cislo: dalsieCisloUmelca() };
      DATA.umelci.push(u);
      saveUmelec(u);
      render();
      const dalsi = panel.querySelector("#sp-new-umelec-name"); if(dalsi) dalsi.focus();
    };
  }
}
function renderMotivyList(){
  const counts = motivCountsAll();
  const totalVyskytov = Object.values(counts).reduce((a,c)=>a+c,0);
  const bezMotivu = counts[""] || 0;
  const editing = !!S.motivyEdit;

  const motivStatsLabel = m => {
    const st = motivStats(m.id);
    return `${st.budov} ${st.budov===1?"dome":"domoch"} · ${st.diel}×`;
  };

  const motivItemView = m => `<li><button class="fitem" data-mid="${esc(m.id)}">
      <span class="fname" style="display:flex;align-items:center;gap:8px"><span class="mchip" style="--mc:${esc(m.farba)}"></span><span class="kod" style="margin-right:2px">${esc(motivKod(m))}</span>${esc(m.nazov || "bez názvu")}</span>
      <span class="fdir">${motivStatsLabel(m)}</span>
    </button></li>`;

  const motivItemEdit = m => `<li style="display:block">
    <div class="row" style="margin:0;align-items:center;flex-wrap:nowrap">
      <span class="kod" style="flex:0 0 auto">${esc(motivKod(m))}</span>
      <input class="in" style="flex:1;min-width:60px" data-mid="${esc(m.id)}" data-mfield="nazov" value="${esc(m.nazov)}" placeholder="názov motívu">
      <select class="in" style="flex:0 1 140px" data-mid="${esc(m.id)}" data-mfield="umelecId">
        <option value=""${!m.umelecId?" selected":""}>— bez umelca —</option>
        ${DATA.umelci.map(u=>`<option value="${esc(u.id)}"${m.umelecId===u.id?" selected":""}>${esc(u.meno)}</option>`).join("")}
      </select>
      <button class="btn ghost" style="flex:0 0 auto" data-mdel="${esc(m.id)}" title="Zmazať motív">×</button>
    </div>
  </li>`;

  const motivItemHtml = editing ? motivItemEdit : motivItemView;

  // Group by artist, sorted by artist name; unassigned last
  const groups = {};
  DATA.motivy.forEach(m=>{ const k=m.umelecId||""; (groups[k]||(groups[k]=[])).push(m); });
  const sortedKeys = Object.keys(groups).filter(k=>k).sort((a,b)=>{
    const ua=DATA.umelci.find(x=>x.id===a), ub=DATA.umelci.find(x=>x.id===b);
    return (ua?ua.cislo||0:0) - (ub?ub.cislo||0:0);
  });
  if(groups[""]) sortedKeys.push("");

  const groupsHtml = sortedKeys.map(key=>{
    const u = key ? DATA.umelci.find(x=>x.id===key) : null;
    const motList = [...groups[key]].sort((a,b)=>(a.cislo||0)-(b.cislo||0));
    const header = (u || DATA.umelci.length)
      ? `<h3 class="sec">${u ? `${esc(u.cislo||"?")} · ${esc(u.meno)}` : "0 · neznámy autor"} <span class="kod">${motList.length}</span></h3>`
      : "";
    return header + `<ul class="list">${motList.map(motivItemHtml).join("")}</ul>`;
  }).join("");

  const editToggle = `<div class="row edit-top">
    <a data-motivy-edit-toggle tabindex="0" class="edit-toggle" role="button" title="${editing?"Hotovo":"Upraviť"}" aria-label="${editing?"Hotovo":"Upraviť"}" aria-pressed="${editing}">${editing?IKONA.hotovo:IKONA.upravit}</a>
  </div><div class="edit-miesto"></div>`;

  panel.innerHTML = `<div class="pad">
    <p class="eyebrow">Katalóg</p>
    <h2 class="title">Motívy sgrafít <span class="kod">${pDiel(totalVyskytov)}</span></h2>
    ${editToggle}
    ${DATA.motivy.length ? groupsHtml : `<div class="empty">Zatiaľ žiadne motívy v katalógu.${UPRAVY() ? " Pridaj prvý nižšie." : ""}</div>`}
    ${bezMotivu ? `<p class="hint">${pDiel(bezMotivu)} zatiaľ bez priradeného motívu.</p>` : ""}
    ${UPRAVY() ? `
    <h3 class="sec">Pridať motív</h3>
    <div class="row">
      <input class="in" id="sp-new-motiv-name" style="flex:1;min-width:140px" placeholder="nový motív…">
      <button class="btn ghost" id="sp-new-motiv-add">+ Pridať motív</button>
    </div>` : ""}
  </div>`;
  wire();
  wireMotivyList();
}
function wireMotivyList(){
  panel.querySelectorAll("[data-motivy-edit-toggle]").forEach(el=>{
    el.onclick = ()=>{ S.motivyEdit = !S.motivyEdit; render(); };
    el.onkeydown = e => { if(e.key==="Enter") el.click(); };
  });
  panel.querySelectorAll("[data-mid]").forEach(el=>{
    if(el.tagName==="BUTTON") el.onclick = ()=> (S.route.motiv===el.dataset.mid && S.route.list==="motivy") ? closeDetail() : goMotivDetail(el.dataset.mid);
  });
  panel.querySelectorAll("[data-mfield]").forEach(el=>{
    el.oninput = ()=>{
      const m = DATA.motivy.find(x=>x.id===el.dataset.mid);
      if(!m) return;
      if(el.dataset.mfield==="umelecId") zmenUmelcaMotivu(m, el.value);
      else m[el.dataset.mfield] = el.value;
      saveMotivDebounced(m.id, m);
      if(el.dataset.mfield==="umelecId") render();
    };
  });
  panel.querySelectorAll("[data-mdel]").forEach(el=>{
    el.onclick = ()=>{
      const id = el.dataset.mdel;
      const zmaz = DATA.motivy.find(x=>x.id===id);
      DATA.motivy = DATA.motivy.filter(x=>x.id!==id);
      clearMotivFromVyskyty(id);
      deleteMotivRemote(id);
      if(zmaz) precislujMotivy(zmaz.umelecId);
      render();
    };
  });
  const addBtn = panel.querySelector("#sp-new-motiv-add");
  if(addBtn) addBtn.onclick = ()=>{
    const nameInput = panel.querySelector("#sp-new-motiv-name");
    const colorInput = panel.querySelector("#sp-new-motiv-color");
    const nazov = (nameInput.value||"").trim();
    if(!nazov){ nameInput.focus(); return; }
    const m = { id:"m"+Date.now().toString(36)+Math.random().toString(36).slice(2,6), nazov, farba: "#8d939a", popis:"", umelecId:"", cislo: dalsieCisloMotivu("") };
    DATA.motivy.push(m);
    saveMotiv(m);
    render();
  };
}
function renderDielaList(){
  const rows = [];
  DATA.budovy.forEach(b=> b.priecelia.forEach(f=> f.vyskyty.forEach(v=>{
    rows.push({b, f, v});
  })));
  rows.sort((x,y)=>{
    const xu = x.v.motivId ? 1 : 0, yu = y.v.motivId ? 1 : 0;
    if(xu !== yu) return xu - yu;
    const bc = (x.b.kod||x.b.id).localeCompare(y.b.kod||y.b.id, "sk");
    if(bc) return bc;
    return facadeLabel(x.b,x.f).localeCompare(facadeLabel(y.b,y.f), "sk");
  });
  const bezMotivuCount = rows.filter(r=>!r.v.motivId).length;

  const itemHtml = ({b,f,v})=>{
    const m = v.motivId ? DATA.motivy.find(x=>x.id===v.motivId) : null;
    const u = m ? DATA.umelci.find(x=>x.id===m.umelecId) : null;
    const label = m ? (m.nazov || "bez názvu") : (v.nazov ? v.nazov+" — bez motívu" : "bez motívu");
    return `<li><button class="fitem" data-dielo="${esc(v.id)}">
      <span class="fname"${!m?' style="color:var(--survey)"':""}>${esc(label)}</span>
      <span class="fdir">${esc(dieloKodPlny(b,f,v))}${u?" · "+esc(u.meno):""}</span>
    </button></li>`;
  };

  panel.innerHTML = `<div class="pad">
    <p class="eyebrow">Databáza</p>
    <h2 class="title">Diela <span class="kod">${rows.length}</span></h2>
    ${bezMotivuCount ? `<p class="hint" style="color:var(--survey)">${bezMotivuCount}× bez priradeného motívu — sú na začiatku zoznamu nižšie.</p>` : ""}
    ${rows.length ? `<ul class="list">${rows.map(itemHtml).join("")}</ul>` : `<div class="empty">Zatiaľ žiadne diela.</div>`}
  </div>`;
  wire();
  wireDielaList();
}
function wireDielaList(){
  panel.querySelectorAll("[data-dielo]").forEach(el=>{
    el.onclick = ()=> (S.route.vyskyt===el.dataset.dielo && S.route.list==="diela") ? closeDetail() : goDielo(el.dataset.dielo);
  });
}
function findVyskytById(vyskytId){
  for(const b of DATA.budovy){
    for(const f of b.priecelia){
      const v = f.vyskyty.find(x=>x.id===vyskytId);
      if(v) return {b, f, v};
    }
  }
  return null;
}
function fieldRow(label, val, path){
  return `<tr><th>${esc(label)}</th><td><input class="in" data-path="${path}" value="${esc(val)}"></td></tr>`;
}
// výber umelcov domu: každý priradený umelec má svoj riadok + prázdny riadok na pridanie ďalšieho
function umelciDomuRows(b){
  const ids = (b.umelecIds||[]).concat([""]);
  return ids.map((id,i)=>`<tr><th>${i===0 ? "Umelec" : (id ? "" : "Ďalší umelec")}</th><td><select class="in" data-umelec-idx="${i}">
    <option value=""${!id?" selected":""}>${id ? "— odobrať umelca —" : (i===0 ? "— bez umelca —" : "— pridať umelca —")}</option>
    ${DATA.umelci.map(u=>`<option value="${esc(u.id)}"${id===u.id?" selected":""}>${esc(u.meno)}</option>`).join("")}
  </select></td></tr>`).join("");
}
function umelecSelectRow(label, val, path){
  return `<tr><th>${esc(label)}</th><td><select class="in" data-path="${path}">
    <option value=""${!val?" selected":""}>— bez umelca —</option>
    ${DATA.umelci.map(u=>`<option value="${esc(u.id)}"${val===u.id?" selected":""}>${esc(u.meno)}</option>`).join("")}
  </select></td></tr>`;
}
// Stav zateplenia domu: hodnota v databáze + farba domu na mape a v legende.
// Domy „v procese“ majú odtiene od žltej po tmavočervenú podľa štádia.
const ZATEPLENIE_STAVY = [
  {hodnota:"zateplené",                               farba:"#14161a", skupina:""},
  {hodnota:"čiastočne zateplené",                     farba:"#8e5bb5", skupina:""},
  {hodnota:"nezateplené",                             farba:"#3f9a5a", skupina:""},
  {hodnota:"nezateplené: 1 úvaha",                    farba:"#f2c230", skupina:""},
  {hodnota:"nezateplené: 2 projekt",                  farba:"#f7a94b", skupina:""},
  {hodnota:"v procese: 3 schválenie obnovy a úveru",  farba:"#e9781f", skupina:"V procese zateplenia"},
  {hodnota:"v procese: 4 povoľovanie a úver",         farba:"#d0342c", skupina:"V procese zateplenia"},
  {hodnota:"v procese: 5 realizácia",                 farba:"#7f1d1d", skupina:"V procese zateplenia"}
];
const ZATEPLENIE_NEZNAME_FARBA = "#9a9fa6";
const ZATEPLENIE_MOZNOSTI = ZATEPLENIE_STAVY.map(z=>z.hodnota);
function zateplenieFarba(hodnota){
  const z = ZATEPLENIE_STAVY.find(z=>z.hodnota===hodnota);
  return z ? z.farba : ZATEPLENIE_NEZNAME_FARBA;
}
// Etapy výstavby sídliska (1.–5.) – modré odtiene, aby sa nemýlili s farbami zateplenia.
const ETAPY = [
  {cislo:1, hodnota:"1. etapa", farba:"#8fd3e8"},
  {cislo:2, hodnota:"2. etapa", farba:"#2fa7c4"},
  {cislo:3, hodnota:"3. etapa", farba:"#2f6fd0"},
  {cislo:4, hodnota:"4. etapa", farba:"#5a3fb8"},
  {cislo:5, hodnota:"5. etapa", farba:"#1c2463"}
];
const ETAPA_NEZNAMA_FARBA = "#9a9fa6";
function etapaCislo(hodnota){
  const t = String(hodnota||"").trim().toUpperCase();
  const m = t.match(/^(\d)/); if(m) return +m[1] >= 1 && +m[1] <= 5 ? +m[1] : 0;
  const rim = {"I":1,"II":2,"III":3,"IV":4,"V":5}; const r = t.match(/^(IV|V|I{1,3})\b/);
  return r ? rim[r[1]] : 0;
}
function etapaFarba(hodnota){
  const e = ETAPY.find(e=>e.cislo===etapaCislo(hodnota));
  return e ? e.farba : ETAPA_NEZNAMA_FARBA;
}
function selectRow(label, val, path, options){
  return `<tr><th>${esc(label)}</th><td><select class="in" data-path="${path}">
    <option value=""${!val?" selected":""}>— nevybrané —</option>
    ${options.map(o=>`<option value="${esc(o)}"${val===o?" selected":""}>${esc(o)}</option>`).join("")}
  </select></td></tr>`;
}
function miniPlan(b, activeId, legendHtml, nastroj, ikonyHtml){
  const local = toLocalPoly(b.poly);
  const xs=local.map(p=>p[0]), ys=local.map(p=>p[1]);
  const x0=Math.min(...xs), x1=Math.max(...xs), y0=Math.min(...ys), y1=Math.max(...ys);
  // pri rozdeľovaní/spájaní strán je pôdorys väčší, aby sa dalo presne kliknúť
  const W = nastroj ? 400 : 250, H = nastroj ? 300 : 190, pad = 22;
  const s = Math.min((W-pad*2)/Math.max(x1-x0,1), (H-pad*2)/Math.max(y1-y0,1));
  const ox = (W-(x1-x0)*s)/2 - x0*s, oy = (H-(y1-y0)*s)/2 + y1*s;
  const P = p => [p[0]*s+ox, oy-p[1]*s];
  const pts = local.map(p=>P(p).join(",")).join(" ");
  const edges = local.map((_,i)=>{
    const a=P(local[i]), c=P(local[(i+1)%local.length]);
    const f = findFacadeByEdge(b, i);
    const cls = (f && f.id===activeId) ? " is-active" : (f ? " is-facade" : "");
    return `<line class="fedge${cls}"${f?` data-f="${esc(f.id)}"`:""} x1="${a[0]}" y1="${a[1]}" x2="${c[0]}" y2="${c[1]}"></line>
            <line class="fhit-mini" x1="${a[0]}" y1="${a[1]}" x2="${c[0]}" y2="${c[1]}" data-edge="${i}"></line>`;
  }).join("");
  const vrcholy = nastroj==="spojit" ? local.map((p,i)=>{
    const q = P(p);
    return `<circle class="pvert" data-vert="${i}" cx="${q[0]}" cy="${q[1]}" r="6"><title>Spojiť strany v tomto bode</title></circle>`;
  }).join("") : "";
  return `<div class="plan${nastroj?" plan-"+nastroj:""}">
    <div class="plan-obal"><svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="Pôdorys s priečeliami">
      <polygon class="fill" points="${pts}"></polygon>${edges}${vrcholy}
      <g transform="translate(${W-20},20)" font-family="IBM Plex Mono" font-size="10" fill="#5a6068">
        <line x1="0" y1="12" x2="0" y2="-4" stroke="#5a6068" stroke-width="1"></line>
        <text x="0" y="-7" text-anchor="middle">S</text>
      </g>
    </svg>${ikonyHtml ? `<div class="plan-ikony">${ikonyHtml}</div>` : ""}</div>
    <div class="legend">${legendHtml||""}</div>
  </div>`;
}
function budovaTabsHtml(b, activeTab){
  const btn = (key,label)=>`<button class="tool" data-btab="${key}" aria-pressed="${activeTab===key}">${esc(label)}</button>`;
  // označenie domu (napr. 002) slúži zároveň ako záložka s údajmi
  return `<div class="row budova-tabs">
    <button class="tool spat-btn" data-spat-budovy title="Späť na zoznam budov" aria-label="Späť na zoznam budov"><svg width="14" height="12" viewBox="0 0 14 12" aria-hidden="true"><path d="M6 1L1 6l5 5M1 6h12" stroke="currentColor" stroke-width="1.6" fill="none" stroke-linecap="square"/></svg></button>
    ${btn("zakladne", b.kod||b.id)}
    ${btn("priecelia","Priečelia")}
    ${btn("motivy","Motívy")}
    ${btn("podklady","Podklady")}
  </div>`;
}
function renderBudova(b){
  const tab = S.budovaTab || "zakladne";
  const editing = !!S.budovaEdit;
  const editToggle = `<div class="row edit-top" style="top:20px">
    <a data-edit-toggle tabindex="0" class="edit-toggle" role="button" title="${editing?"Hotovo":"Upraviť"}" aria-label="${editing?"Hotovo":"Upraviť"}" aria-pressed="${editing}">${editing?IKONA.hotovo:IKONA.upravit}</a>
  </div>`;
  const umelciDomu = (b.umelecIds||[]).map(id=>DATA.umelci.find(u=>u.id===id)).filter(Boolean);
  const umelecView = umelciDomu.length
    ? umelciDomu.map(u=>`<a data-u="${esc(u.id)}" tabindex="0" class="umelec-link">${esc(u.meno)}</a>`).join("<br>")
    : `<span class="muted">— bez umelca —</span>`;
  const viewRow = (label, html)=> `<tr><th>${esc(label)}</th><td>${html || `<span class="muted">—</span>`}</td></tr>`;

  // zhrnutie: počty sa rátajú samy z označených diel na priečeliach
  const bsU = budovaStats(b);
  const suhrnRows = viewRow("Motívy", String(bsU.motivov)) + viewRow("Diela", String(bsU.diel));
  const zakladneTab = editing ? `
    <table class="meta">
      <tr><th>Budova</th><td><input class="kod-edit" data-path="kod" value="${esc(b.kod||b.id)}" placeholder="kód"></td></tr>
      ${fieldRow("Pôvodné označenie", b.oznacenie, "oznacenie")}
      ${fieldRow("Adresa", b.adresa, "adresa")}
      ${fieldRow("Rok výstavby", b.rok, "rok")}
      ${selectRow("Etapa výstavby", etapaCislo(b.etapa) ? etapaCislo(b.etapa)+". etapa" : "", "etapa", ETAPY.map(e=>e.hodnota))}
      ${fieldRow("Typ objektu", b.typ, "typ")}
      ${selectRow("Zateplenie", b.zateplenie, "zateplenie", ZATEPLENIE_MOZNOSTI)}
      ${umelciDomuRows(b)}
      ${suhrnRows}
    </table>
    ${umelciDomu.length ? `<p class="hint">Profil umelca: ${umelecView}</p>` : ""}
    <h3 class="sec">Popis</h3>
    <textarea class="in" data-path="popis" placeholder="Popis domu, história, kontext…">${esc(b.popis)}</textarea>
    <h3 class="sec">Odovzdanie do užívania</h3>
    <textarea class="in" data-path="odovzdanie" placeholder="Kedy a komu bol dom odovzdaný do užívania…">${esc(b.odovzdanie)}</textarea>
    <h3 class="sec">Autor a prameň</h3>
    <textarea class="in" data-path="pramen" placeholder="Autor projektu, zdroj údajov (archív, publikácia…)">${esc(b.pramen)}</textarea>` : `
    <table class="meta">
      ${viewRow("Pôvodné označenie", esc(b.oznacenie))}
      ${viewRow("Adresa", esc(b.adresa))}
      ${viewRow("Rok výstavby", esc(b.rok))}
      ${viewRow("Etapa výstavby", esc(b.etapa))}
      ${viewRow("Typ objektu", esc(b.typ))}
      ${viewRow("Zateplenie", esc(b.zateplenie))}
      ${viewRow("Umelec", umelecView)}
      ${suhrnRows}
    </table>
    ${b.popis ? `<h3 class="sec">Popis</h3><p class="lead" style="font-size:14px">${esc(b.popis)}</p>` : ""}
    ${b.odovzdanie ? `<h3 class="sec">Odovzdanie do užívania</h3><p class="lead" style="font-size:14px;white-space:pre-line">${esc(b.odovzdanie)}</p>` : ""}
    ${b.pramen ? `<h3 class="sec">Autor a prameň</h3><p class="lead" style="font-size:14px;white-space:pre-line">${esc(b.pramen)}</p>` : ""}`;

  const bs = budovaStats(b);
  // nástroje pôdorysu: cez prepínač Editovať na mape alebo cez ceruzku v záložke Priečelia
  const upravaPodorysu = (S.editMode || editing) && MOZE_UPRAVOVAT;
  const nastroj = upravaPodorysu ? (S.planNastroj || null) : null;
  const planIkony = upravaPodorysu ? `<button type="button" class="plan-ikona" data-plan-nastroj="rozdelit" aria-pressed="${nastroj==="rozdelit"}" title="Rozdeliť stranu domu na dve časti" aria-label="Rozdeliť stranu"><svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="5" cy="15" r="2.6"/><circle cx="15" cy="15" r="2.6"/><path d="M6.8 13.2L15 3M13.2 13.2L5 3"/></svg></button><button type="button" class="plan-ikona" data-plan-nastroj="spojit" aria-pressed="${nastroj==="spojit"}" title="Spojiť dve susedné strany do jednej" aria-label="Spojiť strany"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M2 15L10 7L18 15"/><circle cx="10" cy="7" r="2.4"/></svg></button>` : "";
  const nastrojeHtml = upravaPodorysu ? `${nastroj==="rozdelit" ? `<p class="hint" style="margin-top:0">Klikni na stranu domu v pôdoryse presne tam, kde ju chceš rozrezať.</p>` : ""}
    ${nastroj==="spojit" ? `<p class="hint" style="margin-top:0">Klikni na bod (krúžok) medzi dvoma stranami, ktoré chceš spojiť do jednej.</p>` : ""}` : "";
  const prieceliaTab = `
    ${miniPlan(b, S.route.priecelie || null, nastroj ? "" : `${pMotivov(bs.motivov)}<br>${pDiel(bs.diel)}`, nastroj, planIkony)}
    ${nastrojeHtml}
    ${b.priecelia.length ? `<ul class="list">${b.priecelia.map((f,i)=>{
        const fs = facadeStats(f);
        const label = f.nazov || (SMER_NAZOV[f.smer] ? SMER_NAZOV[f.smer]+" priečelie" : "priečelie");
        return `<li class="${editing?"riadok-s-kosom":""}"><button class="fitem${f.id===S.route.priecelie?" is-active":""}" data-b="${b.id}" data-f="${f.id}">
        <span class="fname"><span class="kod" style="margin-right:6px">P${f.cislo||"?"}</span>${esc(label)}${f.unresolved?' <span style="color:var(--survey)">· nepriradené k strane domu</span>':""}</span>
        ${editing ? "" : `<span class="fdir">${pMotivov(fs.motivov)} · ${pDiel(fs.diel)}</span>`}
      </button>${editing ? `<button type="button" class="inline-kos" data-f-zmaz="${esc(f.id)}" title="Zrušiť toto priečelie" aria-label="Zrušiť toto priečelie">${IKONA.zmazat}</button>` : ""}</li>`;
      }).join("")}</ul>`
      : `<div class="empty">Zatiaľ žiadne priečelie nie je určené. Klikni na stranu domu v mape alebo v pôdoryse vyššie.</div>`}`;

  const groupedB = {};
  const standaloneB = [];
  b.priecelia.forEach(f=> f.vyskyty.forEach(v=>{
    if(v.motivId) groupedB[v.motivId] = (groupedB[v.motivId]||0)+1;
    else standaloneB.push({f, v});
  }));
  // motívy zoradené podľa čísla (číslo umelca, potom číslo motívu: 2.1, 2.2, 2.10 …)
  const motivPoradie = id => { const m = DATA.motivy.find(x=>x.id===id); return m ? [umelecCislo(m.umelecId), +m.cislo||9999] : [9999, 9999]; };
  const groupedBKeys = Object.keys(groupedB).sort((x,y)=>{ const a1=motivPoradie(x), b1=motivPoradie(y); return a1[0]-b1[0] || a1[1]-b1[1]; });
  const pocetDiel = pDiel;
  const motivyTab = `
    <h3 class="sec">Motívy na budove <span class="kod">${groupedBKeys.length}</span></h3>
    ${(groupedBKeys.length || standaloneB.length) ? `<ul class="list">${groupedBKeys.map(mid=>{
        const m = DATA.motivy.find(x=>x.id===mid);
        const autor = m ? DATA.umelci.find(x=>x.id===m.umelecId) : null;
        if(editing && m) return `<li><div class="fitem-edit">
          <span class="fname" style="display:flex;align-items:baseline;flex:1;min-width:0">
            <span class="kod">${esc(String(umelecCislo(m.umelecId)))}.</span><input class="inline-cislo" type="number" min="1" data-bm-cislo="${esc(m.id)}" value="${esc(m.cislo||"")}" title="Poradie motívu u umelca – ostatné sa prečíslujú" aria-label="Číslo motívu">
            <input class="inline-text" data-bm-nazov="${esc(m.id)}" value="${esc(m.nazov)}" placeholder="názov motívu" aria-label="Názov motívu">
          </span>
          <button type="button" class="inline-kos" data-bm-odobrat="${esc(m.id)}" title="Odobrať motív z tejto budovy" aria-label="Odobrať motív z tejto budovy">${IKONA.zmazat}</button>
        </div></li>`;
        if(m) return `<li><button class="fitem${mid===S.route.motiv && !S.route.priecelie ? " is-active" : ""}" data-mid="${esc(mid)}">
          <span class="fname"><span class="kod" style="margin-right:6px">${esc(motivKod(m))}</span>${esc(m.nazov || "bez názvu")}${autor ? `<span class="fautor">${esc(autor.meno)}</span>` : ""}</span>
          <span class="fdir">${pocetDiel(groupedB[mid])} na dome</span>
        </button></li>`;
        return `<li><button class="fitem${mid===S.route.motiv && !S.route.priecelie ? " is-active" : ""}" data-mid="${esc(mid)}">
          <span class="fname" style="display:flex;align-items:center;gap:8px"><span class="mchip" style="--mc:${esc(m?m.farba:'#8d939a')}"></span>${esc(m ? motivLabel(m) : "neznámy motív")}</span>
          <span class="fdir">${pocetDiel(groupedB[mid])} na dome</span>
        </button></li>`;
      }).join("")}${standaloneB.length ? `
      <li><button class="fitem" data-btab="priecelia" title="Diela bez motívu nájdeš na fotkách priečelí">
        <span class="fname" style="color:var(--ink-2)">Bez priradeného motívu</span>
        <span class="fdir">${pocetDiel(standaloneB.length)}</span>
      </button></li>` : ""}</ul>`
      : `<div class="empty">Na tejto budove zatiaľ nie je označený žiadny motív. Označ diela na fotke priečelia v záložke Priečelia.</div>`}
`;

  const podkladyTab = `
    <h3 class="sec">Podklady</h3>
    ${podkladyBlok(b.podklady, "b")}
    ${editing ? `<div class="row" style="margin-top:8px">
      <button class="btn ghost" id="add-podklad">+ Podklad (odkaz)</button>
      <button class="btn ghost" id="upload-podklad-b">+ Nahrať súbor</button>
      <input type="file" id="upload-podklad-b-input" hidden>
    </div>` : ""}`;

  panel.innerHTML = `<div class="pad">
    ${budovaTabsHtml(b, tab)}
    ${editToggle}
    ${tab==="priecelia" ? prieceliaTab : tab==="motivy" ? motivyTab : tab==="podklady" ? podkladyTab : zakladneTab}
  </div>`;
  wire(b);
  if(tab==="priecelia") wirePrieceliaListHover();
  if(tab==="motivy"){
    panel.querySelectorAll("[data-bm-cislo]").forEach(el=>{
      const m = DATA.motivy.find(x=>x.id===el.dataset.bmCislo); if(m) wireCisloMotivu(m, el);
    });
    panel.querySelectorAll("[data-bm-nazov]").forEach(el=>{
      el.oninput = ()=>{ const m = DATA.motivy.find(x=>x.id===el.dataset.bmNazov); if(!m) return; m.nazov = el.value; saveMotivDebounced(m.id, m); };
    });
    panel.querySelectorAll("[data-bm-odobrat]").forEach(el=>{
      el.onclick = ()=>{
        const m = DATA.motivy.find(x=>x.id===el.dataset.bmOdobrat); if(!m) return;
        const zasiahnute = [];
        b.priecelia.forEach(f=> f.vyskyty.forEach(v=>{ if(v.motivId===m.id) zasiahnute.push({f, v}); }));
        if(!confirm("Odobrať motív „" + motivKod(m) + " " + (m.nazov||"bez názvu") + "“ z tejto budovy?\n\n" + pDiel(zasiahnute.length) + " na tomto dome ostane na fotke, len bez priradeného motívu. Motív v katalógu umelca zostane.")) return;
        zasiahnute.forEach(({f, v})=>{ v.motivId = ""; saveVyskyt(v, f.id); });
        if(S.route.motiv===m.id) go(b.id, null, null, {noFit:true}); else render();
      };
    });
  }
  if(tab==="motivy") panel.querySelectorAll(".list .fitem[data-mid]").forEach(el=>{
    el.onclick = ()=> (S.route.motiv===el.dataset.mid && !S.route.priecelie)
      ? go(b.id, null, null, {noFit:true})   // opätovný klik zavrie stĺpec
      : goBudovaMotiv(b.id, el.dataset.mid);
  });
}
function wirePrieceliaListHover(){
  panel.querySelectorAll(".fitem[data-f]:not([data-v])").forEach(el=>{
    const edge = panel.querySelector(`.fedge[data-f="${el.dataset.f}"]`);
    if(!edge) return;
    el.addEventListener("mouseenter", ()=> edge.classList.add("is-hover"));
    el.addEventListener("mouseleave", ()=> edge.classList.remove("is-hover"));
  });
}
// dielo má miesto na fotke priečelia (diela sa dajú pridať aj bez fotky a umiestniť neskôr)
function naFotke(v){ const ok = z => z !== null && z !== undefined && z !== "" && isFinite(+z); return !!v && ok(v.x) && ok(v.y); }
function photoBlock(f, activeVyskytId, addingMode){
  if(!f.fotoUrl){
    return `<div class="empty">Zatiaľ žiadna fotografia priečelia. Nahraj ju nižšie a označíš na nej jednotlivé diela.</div>`;
  }
  const dots = f.vyskyty.map((v,i)=>{
    if(!naFotke(v)) return ""; // dielo pridané bez fotky – na fotke ešte nie je
    const m = DATA.motivy.find(x=>x.id===v.motivId);
    const farba = "#8d939a"; // všetky bodky rovnako sivé, vybraná je ružová (CSS)
    const cls = v.id===activeVyskytId ? " is-active" : "";
    return `<button type="button" class="vmark${cls}" style="left:${(v.x*100).toFixed(3)}%;top:${(v.y*100).toFixed(3)}%;--mc:${esc(farba)}" data-v="${esc(v.id)}"${v.motivId?` data-vmid="${esc(v.motivId)}"`:""} title="${esc(m?m.nazov:'bez motívu')} · ${esc(String(v.cislo||i+1))}">${v.cislo||i+1}</button>`;
  }).join("");
  return `<div class="photo-wrap${addingMode?" adding":""}" id="sp-photo">
    <img src="${esc(f.fotoUrl)}" alt="Fotografia priečelia" draggable="false">
    ${dots}
  </div>`;
}
function renderPriecelie(b, f, activeVid, root){
  const vStlpci = !!root && root !== document.getElementById("sp-panel");
  const panel = root || document.getElementById("sp-panel");
  const adding = S.addingVyskyt && S.addingVyskyt.prieceleId===f.id;
  const editing = !!S.priecelieEdit;
  const reassigning = S.reassignPriecelie === f.id;
  // každé dielo samostatne (aj keď viac diel zdieľa motív), zoradené podľa čísla
  const diela = f.vyskyty.slice().sort((x,y)=>(+x.cislo||0)-(+y.cislo||0));
  const neumiestnene = diela.filter(v=> !naFotke(v));
  // autor motívu za názvom – len keď sú na priečelí diela viacerých autorov
  const autorDiela = v => { const m = DATA.motivy.find(x=>x.id===v.motivId); return m ? (m.umelecId||"") : null; };
  const autori = new Set(diela.map(autorDiela).filter(x=> x !== null));
  const menoAutora = v => { const id = autorDiela(v); if(id === null) return ""; const u = DATA.umelci.find(x=>x.id===id); return u ? u.meno : "neznámy autor"; };
  const summary = diela.length
    ? `<ul class="list">${diela.map(v=>`
      ${UPRAVY() ? `<li><div class="fitem-edit${v.id===activeVid?" is-active":""}" data-v-otvor="${esc(v.id)}" style="cursor:pointer" title="Otvoriť dielo">
        <span class="fname" style="display:flex;align-items:baseline;flex:1;min-width:0">
          <input class="inline-cislo" type="number" min="1" data-v-cislo="${esc(v.id)}" value="${esc(cisloBodky(f, v))}" title="Číslo bodky na fotke priečelia" aria-label="Číslo diela">
          <input class="inline-text" data-v-nazov="${esc(v.id)}" value="${esc(vyskytTitle(v))}" placeholder="názov" aria-label="Názov" title="${v.motivId ? "Názov motívu – zmení sa všade, kde je tento motív" : "Názov diela"}">
        </span>
        <button type="button" class="inline-kos" data-v-zmaz="${esc(v.id)}" title="Zmazať toto dielo" aria-label="Zmazať toto dielo">${IKONA.zmazat}</button>
      </div></li>` : `
      <li><button class="fitem${v.id===activeVid?" is-active":""}" data-b="${b.id}" data-f="${f.id}" data-v="${v.id}">
        <span class="fname"><span class="kod" style="margin-right:6px">${esc(String(v.cislo || f.vyskyty.indexOf(v)+1))}</span>${esc(vyskytTitle(v))}${autori.size > 1 && menoAutora(v) ? `<span class="fautor">${esc(menoAutora(v))}</span>` : ""}</span>
        <span class="fdir">${esc(dieloKodPlny(b,f,v))}${f.fotoUrl && !naFotke(v) ? " · mimo fotky" : ""}</span>
      </button></li>`}`).join("")}</ul>`
    : `<div class="empty">Na tomto priečelí zatiaľ nie je označené žiadne dielo.</div>`;

  const smerNazov = SMER_NAZOV[f.smer] ? SMER_NAZOV[f.smer] + " priečelie" : "priečelie";
  panel.innerHTML = `<div class="pad">
    ${vStlpci ? `<p class="eyebrow nazov-motivu">Dom ${esc(b.kod||b.id)} · Priečelie ${esc(facadeLabel(b,f))}</p>
      ` : budovaTabsHtml(b, "priecelia")}
    ${f.unresolved ? `<div class="empty" style="border-color:var(--survey);color:var(--survey)">Toto priečelie sa nepodarilo umiestniť na správnu stranu domu (napr. po zmene tvaru budovy). Údaje a diela zostali zachované — oprav ho cez ceruzku pri priečelí.</div>` : ""}
    ${photoBlock(f, activeVid||null, !!adding)}
    <div class="row${vStlpci?" edit-top":""}" style="justify-content:flex-end;margin-top:6px;margin-bottom:4px">
      <a data-priecelie-edit tabindex="0" class="edit-toggle" role="button" title="${editing?"Hotovo":"Upraviť"}" aria-label="${editing?"Hotovo":"Upraviť"}" aria-pressed="${editing}">${editing?IKONA.hotovo:IKONA.upravit}</a>
    </div>
    ${editing ? `
    <input type="file" id="sp-upload-foto" accept="image/*" hidden>
    <div class="row icon-row">
      <button class="btn ghost icon-btn" id="sp-btn-upload-foto" title="${f.fotoUrl?"Nahrať inú fotku":"Nahrať fotku priečelia"}" aria-label="${f.fotoUrl?"Nahrať inú fotku":"Nahrať fotku priečelia"}">${IKONA.foto}</button>
      <button class="btn ghost icon-btn" id="sp-btn-adding" aria-pressed="${!!adding}" title="${adding?"Ukončiť pridávanie":(f.fotoUrl?"Označiť diela na fotke":"Pridať diela")}" aria-label="${adding?"Ukončiť pridávanie":(f.fotoUrl?"Označiť diela na fotke":"Pridať diela")}">${IKONA.oznacit}</button>
      <span style="flex:1"></span>
    </div>
    ${adding ? `
    <div class="row" style="align-items:center">
      <select class="in" id="sp-adding-motiv" style="flex:1;min-width:160px">
        <option value=""${!S.addingVyskyt.motivId?" selected":""}>— bez motívu (priradím neskôr) —</option>
        ${motivOptionsHtml(b, S.addingVyskyt.motivId)}
      </select>
    </div>
    <details class="nm"${(b.umelecIds && b.umelecIds.length ? motivyDomu(b).length : DATA.motivy.length) ? "" : " open"}><summary class="hint" style="cursor:pointer">+ nový motív</summary>
      <div class="row">
        <input class="in" id="sp-am-nazov" style="flex:1;min-width:120px" placeholder="názov motívu">
      </div>
      <div class="row">
        <select class="in" id="sp-am-umelec" style="flex:1">
          <option value="">— neznámy autor —</option>
          ${DATA.umelci.map(u=>`<option value="${esc(u.id)}"${b.umelecId===u.id?" selected":""}>${esc((u.cislo||"?") + " · " + u.meno)}</option>`).join("")}
        </select>
        <button class="tool" id="sp-am-add">Vytvoriť</button>
      </div>
    </details>
    <div class="row"><button class="tool" id="sp-add-bez">+ Pridať dielo${f.fotoUrl ? " bez umiestnenia" : ""}</button></div>
    ${f.fotoUrl && neumiestnene.length ? `<div class="row" style="align-items:center;gap:6px;flex-wrap:wrap"><span class="hint" style="margin:0">Ešte nie sú na fotke:</span>${neumiestnene.map(v=>`<button class="tool" data-umiestnit="${esc(v.id)}" aria-pressed="${S.addingVyskyt.umiestnit===v.id}">${esc(String(v.cislo||"?"))}</button>`).join("")}</div>` : ""}
    <p class="hint">${f.fotoUrl
      ? (S.addingVyskyt.umiestnit ? "Klikni na fotku, kam patrí vybraté dielo." : "Vyber motív a klikaj priamo na fotku – každý klik pridá ďalšie dielo tohto motívu. Dielo pridané bez fotky vyber v riadku „Ešte nie sú na fotke“ a klikni na fotku, kam patrí.")
      : "Fotku zatiaľ nemáš – vyber motív a pridaj dielo tlačidlom. Na fotku ho umiestniš neskôr, keď ju nahráš."}</p>
    ` : ""}
    ${f.unresolved ? `<div class="row" style="margin-top:12px">
      <button class="btn ghost" id="sp-btn-reassign" aria-pressed="${reassigning}">${reassigning?"Zrušiť presun":"Presunúť na inú stranu domu"}</button>
    </div>` : ""}
    ${reassigning ? miniPlan(b, f.id, "Klikni na stranu domu, kam chceš toto priečelie (aj s jeho dielami) presunúť.") : ""}
    ` : ""}

    <h3 class="sec">Diela na tomto priečelí</h3>
    ${summary}
  </div>`;
  wire(b,f,null,panel);
  wirePriecelie(b,f,panel);
}
const IKONA = {
  foto: `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/></svg>`,
  oznacit: `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 21s-6-5.5-6-10a6 6 0 0 1 12 0c0 4.5-6 10-6 10z"/><path d="M12 8v5M9.5 10.5h5"/></svg>`,
  upravit: `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13.5 6.5l4 4"/></svg>`,
  hotovo: `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>`,
  bezFotky: `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/><path d="M3 3l18 18"/></svg>`,
  zmazat: `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6"/></svg>`
};
function wirePriecelie(b, f, root){
  const panel = root || document.getElementById("sp-panel");
  // prechod myšou: riadok v zozname diel ↔ krúžok na fotke
  const rows = [...panel.querySelectorAll(".list .fitem[data-mid], .list .fitem[data-v]")];
  const dots = [...panel.querySelectorAll("#sp-photo .vmark")];
  const zhoda = (row, dot)=> row.dataset.mid ? dot.dataset.vmid===row.dataset.mid : dot.dataset.v===row.dataset.v;
  const zvyrazni = (row, dot, on)=>{ if(row) row.classList.toggle("is-hover", on); if(dot) dot.classList.toggle("is-hover", on); };
  rows.forEach(row=>{
    row.addEventListener("mouseenter", ()=> dots.forEach(d=>{ if(zhoda(row,d)) zvyrazni(null,d,true); }));
    row.addEventListener("mouseleave", ()=> dots.forEach(d=>zvyrazni(null,d,false)));
  });
  dots.forEach(dot=>{
    dot.addEventListener("mouseenter", ()=> rows.forEach(r=>{ if(zhoda(r,dot)) zvyrazni(r,null,true); }));
    dot.addEventListener("mouseleave", ()=> rows.forEach(r=>zvyrazni(r,null,false)));
  });
  const delFoto = panel.querySelector("#sp-btn-del-foto");
  if(delFoto) delFoto.onclick = ()=>{
    const n = f.vyskyty.filter(naFotke).length;
    if(!confirm("Zmazať fotku tohto priečelia?" + (n ? `\n\nDiela označené na fotke (${n}) ostanú zachované ako „mimo fotky“ – na novú fotku ich umiestniš neskôr.` : ""))) return;
    f.fotoUrl = "";
    savePriecelie(f, b.id);
    f.vyskyty.forEach(v=>{ if(naFotke(v)){ v.x = null; v.y = null; saveVyskyt(v, f.id); } });
    if(S.addingVyskyt && S.addingVyskyt.prieceleId === f.id) S.addingVyskyt.umiestnit = null;
    render();
  };
  wireUpload(panel.querySelector("#sp-btn-upload-foto"), panel.querySelector("#sp-upload-foto"), async (file)=>{
    const url = await uploadToStorage(file);
    f.fotoUrl = url;
    savePriecelie(f, b.id);
    render();
  });

  const toggleBtn = panel.querySelector("#sp-btn-adding");
  if(toggleBtn) toggleBtn.onclick = ()=>{
    if(S.addingVyskyt && S.addingVyskyt.prieceleId===f.id){
      S.addingVyskyt = null;
    } else {
      // predvolene prvý motív umelca domu; keď ho dom nemá, začína sa „bez motívu“ alebo novým motívom
      const dostupneMotivy = (b.umelecIds && b.umelecIds.length) ? motivyDomu(b) : DATA.motivy;
      S.addingVyskyt = { prieceleId: f.id, motivId: dostupneMotivy.length ? dostupneMotivy[0].id : "" };
    }
    render();
  };

  const amAdd = panel.querySelector("#sp-am-add");
  if(amAdd) amAdd.onclick = ()=>{
    const inp = panel.querySelector("#sp-am-nazov");
    const nazov = (inp.value||"").trim();
    if(!nazov){ inp.focus(); return; }
    const umelecId = panel.querySelector("#sp-am-umelec").value || "";
    const m = { id:"m"+Date.now().toString(36)+Math.random().toString(36).slice(2,6), nazov,
      farba: "#8d939a", popis:"", umelecId, fotoUrl:"",
      cislo: dalsieCisloMotivu(umelecId) };
    DATA.motivy.push(m);
    saveMotiv(m);
    if(S.addingVyskyt) S.addingVyskyt.motivId = m.id;
    render();
  };
  const novyVyskyt = (x, y)=>({
    id: "v"+Date.now().toString(36)+Math.random().toString(36).slice(2,6),
    motivId: S.addingVyskyt.motivId || "", nazov:"",
    x, y, velkost:"", vrstvy:"", stav:"", popis:"", podklady:[], fotoUrl:"", cislo: dalsieCisloDiela(f)
  });
  const addBez = panel.querySelector("#sp-add-bez");
  if(addBez) addBez.onclick = ()=>{
    if(!S.addingVyskyt) return;
    const nv = novyVyskyt(null, null);
    f.vyskyty.push(nv);
    saveVyskyt(nv, f.id);
    render();
  };
  panel.querySelectorAll("[data-umiestnit]").forEach(el=>{
    el.onclick = ()=>{ if(!S.addingVyskyt) return; S.addingVyskyt.umiestnit = S.addingVyskyt.umiestnit === el.dataset.umiestnit ? null : el.dataset.umiestnit; render(); };
  });
  const motivSel = panel.querySelector("#sp-adding-motiv");
  if(motivSel) motivSel.onchange = ()=>{
    if(S.addingVyskyt) S.addingVyskyt.motivId = motivSel.value;
  };

  const wrap = panel.querySelector("#sp-photo");
  if(wrap){
    const img = wrap.querySelector("img");
    if(img) img.onclick = (e)=>{
      if(!(S.addingVyskyt && S.addingVyskyt.prieceleId===f.id)) return;
      const r = img.getBoundingClientRect();
      const x = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
      const y = Math.min(1, Math.max(0, (e.clientY - r.top) / r.height));
      // dielo pridané bez fotky sa umiestni na miesto kliknutia
      const um = S.addingVyskyt.umiestnit && f.vyskyty.find(v=>v.id===S.addingVyskyt.umiestnit);
      if(um){
        um.x = x; um.y = y; S.addingVyskyt.umiestnit = null;
        saveVyskyt(um, f.id);
        render();
        return;
      }
      const nv = novyVyskyt(x, y);
      f.vyskyty.push(nv);
      saveVyskyt(nv, f.id);
      render();
    };
    wrap.querySelectorAll(".vmark").forEach(dot=>{
      dot.onclick = (e)=>{ e.stopPropagation(); S.route.vyskyt===dot.dataset.v ? closeDetail() : go(b.id, f.id, dot.dataset.v); };
    });
  }
  panel.querySelectorAll("[data-mid]").forEach(el=>{
    if(el.tagName==="BUTTON") el.onclick = ()=> (S.route.motiv===el.dataset.mid && !S.route.vyskyt) ? closeDetail() : goPrieceliaMotiv(b.id, f.id, el.dataset.mid);
  });
  const reassignBtn = panel.querySelector("#sp-btn-reassign");
  if(reassignBtn) reassignBtn.onclick = ()=>{
    S.reassignPriecelie = (S.reassignPriecelie === f.id) ? null : f.id;
    render();
  };
  if(S.reassignPriecelie === f.id){
    panel.querySelectorAll(".fhit-mini").forEach(el=>{
      el.onclick = ()=> reassignPriecelieToEdge(b, f, +el.dataset.edge);
    });
  }
}
function reassignPriecelieToEdge(b, f, edgeIndex){
  if(edgeIndex === f.edgeIndex){ S.reassignPriecelie = null; render(); return; }
  const existing = findFacadeByEdge(b, edgeIndex);
  if(existing){
    alert("Na tejto strane domu už existuje iné priečelie. Najprv ho zruš alebo presuň inam.");
    return;
  }
  const e = edgeInfo(b.poly, edgeIndex);
  f.edgeIndex = edgeIndex;
  f.smer = e.smer;
  f.dlzka = e.lenM;
  f.edgeLL = edgeLLOf(b.poly, edgeIndex);
  f.unresolved = false;
  savePriecelie(f, b.id);
  S.reassignPriecelie = null;
  if(map.getSource("facades")) map.getSource("facades").setData(facadesFC());
  render();
}
// Formulár „nový motív“ priamo pri výskyte – motív sa vytvorí a hneď priradí.
function novyMotivFormHtml(b){
  if(!UPRAVY()) return "";
  return `<h3 class="sec">Nový motív</h3>
    <div class="row" style="margin-top:0">
      <input class="in" id="sp-nm-nazov" style="flex:1;min-width:140px" placeholder="názov motívu, napr. Oberanie ovocia">
    </div>
    <div class="row">
      <select class="in" id="sp-nm-umelec" style="flex:1">
        <option value="">— bez umelca —</option>
        ${DATA.umelci.map(u=>`<option value="${esc(u.id)}"${b.umelecId===u.id?" selected":""}>${esc(u.meno)}</option>`).join("")}
      </select>
    </div>
    <div class="row"><button class="tool" id="sp-nm-add">+ Vytvoriť a priradiť</button></div>
    <p class="hint">Fotku a popis motívu pridáš hneď potom v jeho karte.</p>`;
}
function wireNovyMotiv(b, f, v){
  const btn = detailPanel.querySelector("#sp-nm-add");
  if(!btn) return;
  btn.onclick = ()=>{
    const inp = detailPanel.querySelector("#sp-nm-nazov");
    const nazov = (inp.value||"").trim();
    if(!nazov){ inp.focus(); return; }
    const m = { id:"m"+Date.now().toString(36)+Math.random().toString(36).slice(2,6), nazov,
      farba: "#8d939a", popis:"",
      umelecId: detailPanel.querySelector("#sp-nm-umelec").value || "", fotoUrl:"" };
    m.cislo = dalsieCisloMotivu(m.umelecId);
    DATA.motivy.push(m);
    DATA.motivy.sort((a,c)=> (a.nazov||"").localeCompare(c.nazov||"", "sk"));
    saveMotiv(m);
    v.motivId = m.id;
    saveVyskyt(v, f.id);
    if(S.route.list === "diela"){ render(); return; }
    go(b.id, f.id, v.id);
    S.motivDetailEdit = true; // rovno otvoriť na úpravu (fotka, popis)
    render();
  };
}
// číslo bodky diela na priečelí (= posledné číslo v kóde 001.2.7)
function cisloBodky(f, v){ return String(v.cislo || f.vyskyty.indexOf(v)+1); }
function wireCisloDiela(b, f, v){
  const inp = detailPanel.querySelector("#sp-cislo-diela");
  if(!inp) return;
  inp.onchange = ()=>{
    const msg = detailPanel.querySelector("#sp-cislo-diela-msg");
    const n = parseInt(inp.value, 10);
    if(!(n > 0)){ inp.value = cisloBodky(f,v); return; }
    const ine = f.vyskyty.find(x=> x!==v && String(x.cislo || f.vyskyty.indexOf(x)+1)===String(n));
    if(ine){ msg.textContent = "Číslo "+n+" už má iné dielo na tomto priečelí."; msg.style.color = "var(--survey)"; inp.value = cisloBodky(f,v); return; }
    v.cislo = n;
    saveVyskyt(v, f.id);
    render();
  };
}
function renderAssignMotivPanel(b, f, v){
  detailPanel.innerHTML = `<div class="pad">
    <p class="eyebrow" style="color:var(--survey)">Bez motívu</p>
    <h2 class="title${UPRAVY()?" title-row":""}" style="font-size:22px">${UPRAVY()
      ? `<input class="kod-edit cislo-edit" id="sp-cislo-diela" type="number" min="1" step="1" value="${esc(cisloBodky(f,v))}" title="Číslo bodky na fotke priečelia">`
      : `<span class="kod" style="margin-right:8px">${esc(cisloBodky(f,v))}</span>`}${esc(v.nazov || "bez názvu")}</h2>
    ${UPRAVY() ? `<p class="hint" id="sp-cislo-diela-msg" style="margin:0"></p>` : ""}
    <div class="empty">Toto dielo zatiaľ nemá priradený motív z katalógu.</div>
    ${UPRAVY() && DATA.motivy.length ? `<h3 class="sec">Priradiť existujúci motív</h3>
      <select class="in" id="sp-assign-motiv">
          <option value="" selected disabled>— vyber motív —</option>
          ${motivOptionsHtml(b, null)}
        </select>
        <p class="hint">Po priradení motívu sa otvorí jeho karta s fotkou a údajmi.</p>` : ""}
    ${novyMotivFormHtml(b)}
    <div class="row" style="margin-top:26px"><button class="btn warn" id="del-v">Zmazať toto dielo</button></div>
  </div>`;
  wireAssignMotivPanel(b, f, v);
  wireCisloDiela(b, f, v);
  wireNovyMotiv(b, f, v);
}
function wireAssignMotivPanel(b, f, v){
  const sel = detailPanel.querySelector("#sp-assign-motiv");
  if(sel) sel.onchange = ()=>{
    v.motivId = sel.value;
    saveVyskyt(v, f.id);
    go(b.id, f.id, v.id);
  };
  const dv = detailPanel.querySelector("#del-v");
  if(dv) dv.onclick = ()=>{
    f.vyskyty = f.vyskyty.filter(x=>x.id!==v.id);
    deleteVyskytRemote(v.id);
    go(b.id, f.id, null);
  };
}
function renderDieloDetailPanel(b, f, v){
  const m = v.motivId ? DATA.motivy.find(x=>x.id===v.motivId) : null;
  const u = m ? DATA.umelci.find(x=>x.id===m.umelecId) : null;
  const motivyOpts = motivyForBudova(b, v.motivId);
  detailPanel.innerHTML = `<div class="pad">
    <p class="eyebrow">${esc(dieloKodPlny(b,f,v))}</p>
    <h2 class="title" style="font-size:22px">${m ? esc(m.nazov || "bez názvu") : "Bez motívu"}</h2>
    ${u ? `<p class="lead" style="font-size:14px">${esc(u.meno)}</p>` : ""}
    ${photoBlock(f, v.id, false)}
    <h3 class="sec">${m ? "Zmeniť priradenie motívu" : "Priradiť motív"}</h3>
    ${motivyOpts.length
      ? `<select class="in" id="sp-dielo-motiv">
          ${!m ? `<option value="" selected disabled>— vyber motív —</option>` : ""}
          ${motivOptionsHtml(b, v.motivId, mo=> mo.nazov||"bez názvu")}
        </select>`
      : ""}
    ${novyMotivFormHtml(b)}
  </div>`;
  wireDieloDetailPanel(b, f, v);
  wireNovyMotiv(b, f, v);
}
function wireDieloDetailPanel(b, f, v){
  const wrap = detailPanel.querySelector("#sp-photo");
  if(wrap){
    wrap.querySelectorAll(".vmark").forEach(dot=>{
      dot.onclick = (e)=>{ e.stopPropagation(); goDielo(dot.dataset.v); };
    });
  }
  const sel = detailPanel.querySelector("#sp-dielo-motiv");
  if(sel) sel.onchange = ()=>{
    v.motivId = sel.value;
    saveVyskyt(v, f.id);
    render();
  };
}
function renderMotivDetailPanel(m, ctx, vDome){
  const editing = !!S.motivDetailEdit;
  const u = DATA.umelci.find(x=>x.id===m.umelecId);
  const st = motivStats(m.id);
  const vyskyty = [];
  DATA.budovy.forEach(b=> b.priecelia.forEach(f=> f.vyskyty.forEach(v=>{
    if(v.motivId===m.id && (!vDome || b===vDome)) vyskyty.push({b, f, v});
  })));

  // otvorený z detailu umelca: bez malého riadku hore, nadpis zarovnaný so stĺpcom „Motívy …“
  const odUmelca = !ctx && S.route.list==="umelci" && !!S.route.umelec;
  detailPanel.innerHTML = `<div class="pad">
    ${odUmelca ? `<p class="eyebrow nazov-motivu">${esc(m.nazov || "bez názvu")}</p>` : ""}
    ${(odUmelca || ctx) ? "" : `<p class="eyebrow">${ctx ? `Dielo ${esc(dieloKod(ctx.b, ctx.f, ctx.v))} · ` : ""}Motív ${esc(motivKod(m))} · ${u?esc(u.meno):"neznámy autor"}</p>`}
    ${editing && !odUmelca && !ctx
      ? `<h2 class="title title-row" style="font-size:22px">${ctx ? `<input class="kod-edit cislo-edit" id="sp-cislo-diela" type="number" min="1" step="1" value="${esc(cisloBodky(ctx.f, ctx.v))}" title="Číslo bodky na fotke priečelia">` : `<span class="kod" style="font-size:16px;align-self:center">${esc(umelecCislo(m.umelecId))}.</span><input class="kod-edit cislo-edit" id="sp-motivdetail-cislo" type="number" min="1" step="1" value="${esc(m.cislo||"")}" title="Poradie motívu u umelca – ostatné motívy sa prečíslujú">`}<input class="title-edit" id="sp-motivdetail-nazov" value="${esc(m.nazov)}" placeholder="Názov motívu"></h2>
         ${ctx ? `<p class="hint" id="sp-cislo-diela-msg" style="margin:0"></p>` : ""}`
      : odUmelca ? "" : ctx ? `<p class="eyebrow nazov-motivu">${esc(m.nazov || "bez názvu")}</p>` : `<h2 class="title${ctx?" nadpis-ako-katalog":""}" style="font-size:22px">${false ? "" : `${ctx ? `<span class="kod" style="margin-right:8px">${esc(cisloBodky(ctx.f, ctx.v))}</span>` : ""}${esc(m.nazov || "bez názvu")}`}</h2>`}
    ${m.fotoUrl
      ? `<div class="photo-wrap" style="margin-top:8px"><img src="${esc(m.fotoUrl)}" alt="Fotografia motívu">${editing ? `<button type="button" class="foto-nahrat" id="sp-btn-upload-motivdetail-foto" title="Nahrať inú fotku" aria-label="Nahrať inú fotku">${IKONA.foto}</button>` : ""}</div>`
      : editing
        ? `<button type="button" class="empty upload-plocha" id="sp-btn-upload-motivdetail-foto">+ Nahrať fotku motívu</button>`
        : `<div class="empty">Zatiaľ žiadna fotografia motívu.</div>`}
    ${ctx ? `<p class="eyebrow" style="margin-top:8px">Dielo ${esc(dieloKod(ctx.b, ctx.f, ctx.v))} · Motív ${esc(motivKod(m))} · ${u?esc(u.meno):"neznámy autor"}</p>` : ""}
    ${editing ? `<input type="file" id="sp-upload-motivdetail-foto" accept="image/*" hidden>` : ""}
    <div class="row edit-top">
      <a data-motivdetail-edit tabindex="0" class="edit-toggle" role="button" title="${editing?"Hotovo":"Upraviť"}" aria-label="${editing?"Hotovo":"Upraviť"}" aria-pressed="${editing}">${editing?IKONA.hotovo:IKONA.upravit}</a>
    </div>
    ${editing ? `
    ${ctx ? `
    <div class="riadok-pole">
      <span class="riadok-pole-nazov">Umelec</span>
      <select class="in" id="sp-dielo-umelec">
        <option value=""${!m.umelecId?" selected":""}>— bez umelca —</option>
        ${DATA.umelci.map(uu=>`<option value="${esc(uu.id)}"${m.umelecId===uu.id?" selected":""}>${esc(uu.meno)}</option>`).join("")}
      </select>
    </div>
    <div class="riadok-pole">
      <span class="riadok-pole-nazov">Motív</span>
      <select class="in" id="sp-vyskyt-reassign-motiv">${motivyUmelcaOptions(m.umelecId, m.id)}</select>
    </div>
    <div id="sp-novy-motiv-box" hidden>${novyMotivFormHtml(ctx.b)}</div>
    ` : `
    <div class="riadok-pole">
      <span class="riadok-pole-nazov">Umelec</span>
      <select class="in" id="sp-motivdetail-umelec">
        <option value=""${!m.umelecId?" selected":""}>— bez umelca —</option>
        ${DATA.umelci.map(uu=>`<option value="${esc(uu.id)}"${m.umelecId===uu.id?" selected":""}>${esc(uu.meno)}</option>`).join("")}
      </select>
    </div>`}
    <h3 class="sec">Popis</h3>
    <textarea class="in" id="sp-motivdetail-popis" placeholder="Technika, rozmer, farebnosť…">${esc(m.popis)}</textarea>
    ${(odUmelca || ctx) ? "" : `<div class="row" style="margin-top:26px"><button class="btn warn" id="del-motivdetail">Zmazať motív</button></div>`}
    ` : ""}

    ${odUmelca ? `<h3 class="sec">Diela s týmto motívom <span class="kod">${st.diel}</span></h3>
    ${vyskyty.length ? `<ul class="cisla-diel">${vyskyty.map(({b,f,v})=>`<li><button type="button" class="dielo-cislo" data-b="${esc(b.id)}" data-f="${esc(f.id)}" data-v="${esc(v.id)}">${esc(dieloKod(b,f,v))}</button></li>`).join("")}</ul>` : `<div class="empty">Tento motív zatiaľ nie je označený na žiadnom priečelí.</div>`}` : ""}
    ${(ctx || odUmelca) ? "" : vDome ? `<h3 class="sec">Diela s týmto motívom na dome ${esc(vDome.kod||vDome.id)} <span class="kod">${vyskyty.length}</span></h3>` : `<h3 class="sec">Diela s týmto motívom <span class="kod">${st.diel}</span></h3>
    <p class="hint" style="margin-top:0">${pDomov(st.budov)} · ${pPriecelia(st.priecelia)}</p>`}${(ctx || odUmelca) ? "" : `
    ${vyskyty.length ? `<ul class="list">${vyskyty.map(({b,f,v})=>{
        return `<li><button class="fitem" data-b="${esc(b.id)}" data-f="${esc(f.id)}" data-v="${esc(v.id)}">
          <span class="fname">${esc(dieloKodPlny(b,f,v))}</span>
          <span class="fdir">${esc(b.kod||b.id)} / ${esc(facadeLabel(b,f))}</span>
        </button></li>`;
      }).join("")}</ul>`
      : `<div class="empty">Tento motív zatiaľ nemá zaznamenané žiadne dielo.</div>`}`}
  </div>`;
  wireMotivDetailPanel(m, ctx);
  if(ctx){ wireCisloDiela(ctx.b, ctx.f, ctx.v); wireNovyMotiv(ctx.b, ctx.f, ctx.v); }
}
function wireMotivDetailPanel(m, ctx){
  const reassignSel = detailPanel.querySelector("#sp-vyskyt-reassign-motiv");
  const dieloUmelec = detailPanel.querySelector("#sp-dielo-umelec");
  // výber umelca len zúži ponuku motívov; dielo sa preradí až výberom motívu
  if(dieloUmelec && reassignSel) dieloUmelec.onchange = ()=>{
    reassignSel.innerHTML = motivyUmelcaOptions(dieloUmelec.value, dieloUmelec.value===m.umelecId ? m.id : null);
  };
  if(reassignSel) reassignSel.onchange = ()=>{
    if(!reassignSel.value) return;
    if(reassignSel.value === "__novy__"){
      const box = detailPanel.querySelector("#sp-novy-motiv-box");
      if(box){ box.hidden = false; const nu = box.querySelector("#sp-nm-umelec"); if(nu && dieloUmelec) nu.value = dieloUmelec.value; const i = box.querySelector("#sp-nm-nazov"); if(i) i.focus(); }
      return;
    }
    ctx.v.motivId = reassignSel.value;
    saveVyskyt(ctx.v, ctx.f.id);
    go(ctx.b.id, ctx.f.id, ctx.v.id);
  };
  detailPanel.querySelectorAll("[data-motivdetail-edit]").forEach(el=>{
    el.onclick = ()=>{ S.motivDetailEdit = !S.motivDetailEdit; render(); };
    el.onkeydown = e => { if(e.key==="Enter") el.click(); };
  });
  wireUpload(
    detailPanel.querySelector("#sp-btn-upload-motivdetail-foto"),
    detailPanel.querySelector("#sp-upload-motivdetail-foto"),
    async (file)=>{ const url = await uploadToStorage(file); m.fotoUrl = url; saveMotiv(m); render(); }
  );
  wireCisloMotivu(m, detailPanel.querySelector("#sp-motivdetail-cislo"));
  const nazovEl = detailPanel.querySelector("#sp-motivdetail-nazov");
  if(nazovEl) nazovEl.oninput = ()=>{ m.nazov = nazovEl.value; saveMotivDebounced(m.id, m); };
  const farbaEl = detailPanel.querySelector("#sp-motivdetail-farba");
  if(farbaEl) farbaEl.oninput = ()=>{ m.farba = farbaEl.value; saveMotivDebounced(m.id, m); };
  const umelecEl = detailPanel.querySelector("#sp-motivdetail-umelec");
  if(umelecEl) umelecEl.onchange = ()=>{ zmenUmelcaMotivu(m, umelecEl.value); saveMotiv(m); render(); };
  const popisEl = detailPanel.querySelector("#sp-motivdetail-popis");
  if(popisEl) popisEl.oninput = ()=>{ m.popis = popisEl.value; saveMotivDebounced(m.id, m); };
  const delBtn = detailPanel.querySelector("#del-motivdetail");
  if(delBtn) delBtn.onclick = ()=>{
    DATA.motivy = DATA.motivy.filter(x=>x.id!==m.id);
    clearMotivFromVyskyty(m.id);
    deleteMotivRemote(m.id);
    precislujMotivy(m.umelecId);
    if(S.route.list==="umelci" && S.route.umelec) goUmelecMotiv(S.route.umelec, null);
    else if(S.route.budova) closeDetail();
    else goList("motivy");
  };
  detailPanel.querySelectorAll(".fitem, .dielo-cislo").forEach(el=>{
    el.onclick = ()=> go(el.dataset.b, el.dataset.f||null, el.dataset.v||null);
  });
}
function renderMotiv(m){
  const countsAll = motivCountsAll();
  const vyskyty = [];
  DATA.budovy.forEach(b=> b.priecelia.forEach(f=> f.vyskyty.forEach(v=>{
    if(v.motivId===m.id) vyskyty.push({b, f, v});
  })));
  const u = DATA.umelci.find(x=>x.id===m.umelecId);

  panel.innerHTML = `<div class="pad">
    <p class="eyebrow">Motív ${esc(motivKod(m))}</p>
    <div class="row" style="margin:0;align-items:center;gap:6px">
      <span class="kod" style="font-size:18px">${esc(umelecCislo(m.umelecId))}.</span><input class="kod-edit cislo-edit" id="sp-motiv-cislo" type="number" min="1" step="1" value="${esc(m.cislo||"")}" title="Poradie motívu u umelca – ostatné motívy sa prečíslujú">
      <input class="in" id="sp-motiv-nazov" value="${esc(m.nazov)}" placeholder="Názov motívu"
        style="font-family:var(--sans);font-size:22px;text-transform:uppercase;letter-spacing:.02em;flex:1">
    </div>
    <table class="meta" style="margin-top:16px">
      <tr><th>Umelec</th><td>
        <select class="in" id="sp-motiv-umelec">
          <option value=""${!m.umelecId?" selected":""}>— bez umelca —</option>
          ${DATA.umelci.map(u=>`<option value="${esc(u.id)}"${m.umelecId===u.id?" selected":""}>${esc(u.meno)}</option>`).join("")}
        </select>
      </td></tr>
    </table>

    <h3 class="sec">Fotografia motívu</h3>
    ${m.fotoUrl
      ? `<div class="photo-wrap"><img src="${esc(m.fotoUrl)}" alt="Fotografia motívu"></div>`
      : `<div class="empty">Zatiaľ žiadna fotografia motívu.</div>`}
    <div class="row" style="margin-top:8px">
      <input type="file" id="sp-upload-motiv-foto" accept="image/*" hidden>
      <button class="btn ghost" id="sp-btn-upload-motiv-foto">${m.fotoUrl?"Nahrať inú fotku":"Nahrať fotku motívu"}</button>
    </div>

    <h3 class="sec">Popis</h3>
    <textarea class="in" id="sp-motiv-popis" placeholder="Technika, rozmer, farebnosť…">${esc(m.popis)}</textarea>

    <h3 class="sec">Diela na sídlisku <span class="kod">${vyskyty.length}</span></h3>
    ${vyskyty.length ? `<ul class="list">${vyskyty.map(({b,f,v})=>{
        return `<li><button class="fitem" data-b="${esc(b.id)}" data-f="${esc(f.id)}" data-v="${esc(v.id)}">
          <span class="fname">${esc(dieloKodPlny(b,f,v))}</span>
          <span class="fdir">${esc(b.kod||b.id)} / ${esc(facadeLabel(b,f))}</span>
        </button></li>`;
      }).join("")}</ul>`
      : `<div class="empty">Tento motív zatiaľ nemá zaznamenané žiadne dielo. Označ ho na fotke priečelia.</div>`}

    <div class="row" style="margin-top:26px"><button class="btn warn" id="del-motiv">Zmazať motív</button></div>
  </div>`;
  wireMotiv(m);
}
function wireMotiv(m){
  panel.querySelectorAll("[data-go]").forEach(a=>{
    const t = a.dataset.go;
    a.onclick = ()=> t && t.indexOf("list:")===0 ? goList(t.slice(5)) : go(t||null,null,null);
    a.onkeydown = e => { if(e.key==="Enter") a.click(); };
  });
  panel.querySelectorAll(".fitem").forEach(el=>{
    el.onclick = ()=> go(el.dataset.b, el.dataset.f||null, el.dataset.v||null);
  });
  const nazovEl = panel.querySelector("#sp-motiv-nazov");
  if(nazovEl) nazovEl.oninput = ()=>{ m.nazov = nazovEl.value; saveMotivDebounced(m.id, m); };
  wireCisloMotivu(m, panel.querySelector("#sp-motiv-cislo"));
  const farbaEl = panel.querySelector("#sp-motiv-farba");
  if(farbaEl) farbaEl.oninput = ()=>{ m.farba = farbaEl.value; saveMotivDebounced(m.id, m); };
  const umelecEl = panel.querySelector("#sp-motiv-umelec");
  if(umelecEl) umelecEl.onchange = ()=>{ zmenUmelcaMotivu(m, umelecEl.value); saveMotiv(m); render(); };
  const opisEl = panel.querySelector("#sp-motiv-popis");
  if(opisEl) opisEl.oninput = ()=>{ m.popis = opisEl.value; saveMotivDebounced(m.id, m); };
  wireUpload(
    panel.querySelector("#sp-btn-upload-motiv-foto"),
    panel.querySelector("#sp-upload-motiv-foto"),
    async (file)=>{ const url = await uploadToStorage(file); m.fotoUrl = url; saveMotiv(m); render(); }
  );
  const delBtn = panel.querySelector("#del-motiv");
  if(delBtn) delBtn.onclick = ()=>{
    DATA.motivy = DATA.motivy.filter(x=>x.id!==m.id);
    clearMotivFromVyskyty(m.id);
    deleteMotivRemote(m.id);
    precislujMotivy(m.umelecId);
    goList("motivy");
  };
}
function renderUmelec(u){
  const editing = !!S.umelecDetailEdit;
  const motivyU = motivyByUmelec(u.id);
  const budovyU = budovyByUmelec(u.id);
  const countsAll = motivCountsAll();
  const editToggle = `<div class="row edit-top">
    <a data-umelec-detail-edit tabindex="0" class="edit-toggle" role="button" title="${editing?"Hotovo":"Upraviť"}" aria-label="${editing?"Hotovo":"Upraviť"}" aria-pressed="${editing}">${editing?IKONA.hotovo:IKONA.upravit}</a>
  </div>`;
  panel.innerHTML = `<div class="pad">
    <p class="eyebrow">Umelec č. ${esc(u.cislo||"?")}</p>
    ${editToggle}
    ${editing ? `
    <label class="hint" style="display:flex;align-items:center;gap:8px">Číslo umelca <input class="in" data-upath="cislo" type="number" min="1" value="${esc(u.cislo||"")}" style="width:80px"></label>
    <input class="in" data-upath="meno" value="${esc(u.meno)}" placeholder="Meno umelca" style="font-family:var(--sans);font-size:24px;text-transform:uppercase;letter-spacing:.02em">
    ` : `
    <h2 class="title" style="font-size:24px">${esc(u.meno || "bez mena")}</h2>
    `}

    <h3 class="sec">Motívy tohto umelca <span class="kod">${motivyU.length}</span></h3>
    ${motivyU.length ? `<ul class="list">${motivyU.map(m=>`
      <li><span class="fname" style="display:flex;align-items:center;gap:8px"><span class="mchip" style="--mc:${esc(m.farba)}"></span>${esc(m.nazov||"bez názvu")}</span>
        <span class="fdir">${pDiel(countsAll[m.id]||0)} na sídlisku</span></li>`).join("")}</ul>`
      : `<div class="empty">Tomuto umelcovi zatiaľ nie je priradený žiadny motív. Priraď ho v zozname motívov.</div>`}

    <h3 class="sec">Domy s jeho sgrafitami/reliéfmi <span class="kod">${budovyU.length}</span></h3>
    ${budovyU.length ? `<ul class="list">${budovyU.map(b=>{
        const kod = b.kod || b.id;
        const extra = b.nazov || b.adresa || "";
        return `<li><button class="fitem" data-b="${esc(b.id)}">
        <span class="fname">${esc(kod)}</span>
        <span class="fdir">${extra?esc(extra)+" · ":""}${pPriecelia(b.priecelia.length)}</span>
      </button></li>`;
      }).join("")}</ul>`
      : `<div class="empty">Tomuto umelcovi zatiaľ nie je priradený žiadny dom.</div>`}

    ${editing ? `<div class="row" style="margin-top:26px"><button class="btn warn" id="del-u">Zmazať umelca</button></div>` : ""}
  </div>`;
  wireUmelec(u);
}
function wireUmelec(u){
  panel.querySelectorAll("[data-umelec-detail-edit]").forEach(el=>{
    el.onclick = ()=>{ S.umelecDetailEdit = !S.umelecDetailEdit; render(); };
    el.onkeydown = e => { if(e.key==="Enter") el.click(); };
  });
  panel.querySelectorAll("[data-go]").forEach(a=>{
    const t = a.dataset.go;
    a.onclick = ()=> t && t.indexOf("list:")===0 ? goList(t.slice(5)) : go(t || null, null, null);
    a.onkeydown = e => { if(e.key==="Enter") a.click(); };
  });
  panel.querySelectorAll("[data-upath]").forEach(el=>{
    el.oninput = ()=>{
      u[el.dataset.upath] = el.dataset.upath==="cislo" ? cisloOf(el.value) : el.value;
      saveUmelecDebounced(u.id, u);
    };
  });
  panel.querySelectorAll(".fitem").forEach(el=>{
    el.onclick = ()=> go(el.dataset.b, null, null);
  });
  const du = panel.querySelector("#del-u");
  if(du) du.onclick = ()=>{
    DATA.umelci = DATA.umelci.filter(x=>x.id!==u.id);
    DATA.budovy.forEach(b=>{ if((b.umelecIds||[]).includes(u.id)){ b.umelecIds = b.umelecIds.filter(x=>x!==u.id); saveBudova(b); } });
    DATA.motivy.forEach(m=>{ if(m.umelecId===u.id){ m.umelecId=""; saveMotiv(m); } });
    deleteUmelecRemote(u.id);
    goUmelec(null);
  };
}
// nadpis „Motívy Jozefa Fedoru“ – meno v 2. páde zadáva editor ručne (automatické skloňovanie by bolo často zlé)
// predvolené tvary pre známych umelcov; ručne vyplnené políčko má prednosť
const GENITIV_UMELCOV = {
  "jozef fedora":"Jozefa Fedoru", "ľudovít štrompach":"Ľudovíta Štrompacha", "pavel bley":"Pavla Bleya",
  "pavol bley":"Pavla Bleya", "miroslav marček":"Miroslava Marčeka", "milan laluha":"Milana Laluhu",
  "vladimír kompánek":"Vladimíra Kompánka", "mikuláš klimčák":"Mikuláša Klimčáka", "pavel maňka":"Pavla Maňku",
  "pavol maňka":"Pavla Maňku", "jarmila pavlíčková":"Jarmily Pavlíčkovej", "imrich vysočan":"Imricha Vysočana",
  "ľudovít korkoš":"Ľudovíta Korkoša", "anton drexler":"Antona Drexlera"
};
function genitivUmelca(u){
  return (u.genitiv||"").trim() || GENITIV_UMELCOV[(u.meno||"").trim().replace(/\s+/g," ").toLowerCase()] || "";
}
function nadpisMotivyUmelca(u){
  const g = (u.genitiv||"").trim() || GENITIV_UMELCOV[(u.meno||"").trim().replace(/\s+/g," ").toLowerCase()] || "";
  return g ? "Motívy " + g : "Motívy tohto umelca";
}
function renderUmelecDetailPanel(u, root){
  const R = root || detailPanel;
  R.classList.add("stlpec-umelec"); // užší stĺpec s tieňom od katalógu (CSS)
  // pri otvorení iného umelca sa stĺpec vysunie spod katalógu
  if(S._umelecPred !== u.id){ R.classList.remove("vysun"); void R.offsetWidth; R.classList.add("vysun"); }
  S._umelecOtvoreny = u.id;
  const editing = !!S.umelecDetailEdit;
  const motivyU = motivyByUmelec(u.id);
  const budovyU = budovyByUmelec(u.id);
  const countsAll = motivCountsAll();
  const editToggle = `<div class="row edit-top">
    <a data-umelecdetail-edit tabindex="0" class="edit-toggle" role="button" title="${editing?"Hotovo":"Upraviť"}" aria-label="${editing?"Hotovo":"Upraviť"}" aria-pressed="${editing}">${editing?IKONA.hotovo:IKONA.upravit}</a>
  </div>`;
  // stĺpec zrkadlí katalóg umelcov: malé meno hore, veľký nadpis Motívy, ceruzka a zoznam na rovnakej výške
  R.innerHTML = `<div class="pad">
    <div class="pevna-hlavicka">
    <p class="eyebrow">${esc(u.meno || "bez mena")}</p>
    <h2 class="title" style="font-size:22px;line-height:26.5px;padding-top:5px;margin-bottom:-1px">Motívy autora <span class="kod">${motivyU.length}</span></h2>
    ${editToggle}
    <div class="edit-miesto"></div>
    </div>

    ${motivyU.length ? `<ul class="list">${motivyU.map(m=> editing ? `
      <li><div class="fitem-edit${S.route.motiv===m.id?" is-active":""}" data-umotiv-otvor="${esc(m.id)}" style="cursor:pointer" title="Otvoriť náhľad motívu">
        <span class="fname" style="display:flex;align-items:baseline;flex:1;min-width:0">
          <span class="kod">${esc(String(u.cislo||"?"))}.</span><input class="inline-cislo" type="number" min="1" data-um-cislo="${esc(m.id)}" value="${esc(m.cislo||"")}" title="Poradie motívu – ostatné sa prečíslujú" aria-label="Číslo motívu">
          <input class="inline-text" data-um-nazov="${esc(m.id)}" value="${esc(m.nazov)}" placeholder="názov motívu" aria-label="Názov motívu">
        </span>
        <button type="button" class="inline-kos" data-um-zmaz="${esc(m.id)}" title="Zmazať motív" aria-label="Zmazať motív">${IKONA.zmazat}</button>
      </div></li>` : `
      <li><button class="fitem${S.route.motiv===m.id?" is-active":""}" data-umotiv="${esc(m.id)}">
        <span class="fname"><span class="kod" style="margin-right:6px">${esc(motivKod(m))}</span>${esc(m.nazov||"bez názvu")}</span>
        <span class="fdir">${pKopii(countsAll[m.id]||0)}</span>
      </button></li>`).join("")}</ul>`
      : `<div class="empty">Tomuto umelcovi zatiaľ nie je priradený žiadny motív.</div>`}
    ${editing ? `<ul class="list"><li><div class="fitem-edit">
        <span class="fname" style="display:flex;align-items:baseline;flex:1;min-width:0">
          <span class="kod" style="margin-right:6px;flex:none">${esc(String(u.cislo||"?"))}.${dalsieCisloMotivu(u.id)}</span>
          <input class="inline-text" id="sp-umelecdetail-novy-motiv" placeholder="nový motív…" aria-label="Názov nového motívu">
        </span>
      </div></li></ul>` : ""}



    ${editing ? `<div class="row" style="margin-top:26px"><button class="btn warn" id="del-umelecdetail">Zmazať umelca</button></div>` : ""}
  </div>`;
  rozdelPevnuHlavicku(R);
  wireUmelecDetailPanel(u, R);
}
function wireUmelecDetailPanel(u, R){
  R = R || detailPanel;
  R.querySelectorAll("[data-umelecdetail-edit]").forEach(el=>{
    el.onclick = ()=>{ S.umelecDetailEdit = !S.umelecDetailEdit; render(); };
    el.onkeydown = e => { if(e.key==="Enter") el.click(); };
  });
  const cisloEl = R.querySelector("#sp-umelecdetail-cislo");
  if(cisloEl) cisloEl.oninput = ()=>{ u.cislo = cisloOf(cisloEl.value); saveUmelecDebounced(u.id, u); };
  const menoEl = R.querySelector("#sp-umelecdetail-meno");
  if(menoEl) menoEl.oninput = ()=>{ u.meno = menoEl.value; saveUmelecDebounced(u.id, u); };
  const genEl = R.querySelector("#sp-umelecdetail-genitiv");
  if(genEl) genEl.oninput = ()=>{ u.genitiv = genEl.value; saveUmelecDebounced(u.id, u);
    };
  const popisEl = R.querySelector("#sp-umelecdetail-popis");
  if(popisEl) popisEl.oninput = ()=>{ u.popis = popisEl.value; saveUmelecDebounced(u.id, u); };
  R.querySelectorAll(".fitem[data-b]").forEach(el=>{
    el.onclick = ()=> go(el.dataset.b, null, null);
  });
  // klik na motív otvorí jeho náhľad v ďalšom stĺpci, opätovný klik ho zavrie
  R.querySelectorAll(".fitem[data-umotiv]").forEach(el=>{
    el.onclick = ()=> goUmelecMotiv(u.id, S.route.motiv === el.dataset.umotiv ? null : el.dataset.umotiv);
  });
  R.querySelectorAll("[data-um-cislo]").forEach(el=>{ const m = DATA.motivy.find(x=>x.id===el.dataset.umCislo); if(m) wireCisloMotivu(m, el); });
  R.querySelectorAll("[data-um-nazov]").forEach(el=>{
    el.oninput = ()=>{ const m = DATA.motivy.find(x=>x.id===el.dataset.umNazov); if(!m) return; m.nazov = el.value; saveMotivDebounced(m.id, m);
      const h = detailPanel.querySelector(".pad > p.eyebrow"); if(S.route.motiv===m.id && h && R!==detailPanel) h.textContent = m.nazov || "bez názvu"; };
  });
  R.querySelectorAll("[data-umotiv-otvor]").forEach(el=>{
    el.onclick = e=>{ if(e.target.closest("input,button")) return; const id = el.dataset.umotivOtvor; goUmelecMotiv(u.id, S.route.motiv===id ? null : id); };
  });
  R.querySelectorAll("[data-um-zmaz]").forEach(el=>{
    el.onclick = ()=>{
      const m = DATA.motivy.find(x=>x.id===el.dataset.umZmaz); if(!m) return;
      const st = motivStats(m.id);
      if(!confirm("Zmazať motív „" + motivKod(m) + " " + (m.nazov||"bez názvu") + "“?" + (st.diel ? "\n\n" + pDiel(st.diel) + " na sídlisku ostane na fotkách, len bez priradeného motívu." : ""))) return;
      DATA.motivy = DATA.motivy.filter(x=>x.id!==m.id);
      clearMotivFromVyskyty(m.id);
      deleteMotivRemote(m.id);
      precislujMotivy(m.umelecId);
      if(S.route.motiv===m.id) goUmelecMotiv(u.id, null); else render();
    };
  });
  const pmIn = R.querySelector("#sp-umelecdetail-novy-motiv");
  if(pmIn){
    const pridaj = ()=>{
      const nazov = (pmIn.value||"").trim();
      if(!nazov) return;
      const m = { id:"m"+Date.now().toString(36)+Math.random().toString(36).slice(2,6), nazov, farba:"#8d939a", popis:"", umelecId:u.id, cislo: dalsieCisloMotivu(u.id) };
      DATA.motivy.push(m);
      saveMotiv(m);
      render();
      const dalsi = R.querySelector("#sp-umelecdetail-novy-motiv"); if(dalsi) dalsi.focus();
    };
    pmIn.onkeydown = e => { if(e.key==="Enter") pmIn.blur(); };
    pmIn.onchange = pridaj;
  }
  const du = R.querySelector("#del-umelecdetail");
  if(du) du.onclick = ()=>{
    zmazUmelca(u);
    goUmelec(null);
  };
}
function zmazUmelca(u){
  DATA.umelci = DATA.umelci.filter(x=>x.id!==u.id);
  DATA.budovy.forEach(b=>{ if((b.umelecIds||[]).includes(u.id)){ b.umelecIds = b.umelecIds.filter(x=>x!==u.id); saveBudova(b); } });
  DATA.motivy.forEach(m=>{ if(m.umelecId===u.id){ m.umelecId=""; saveMotiv(m); } });
  deleteUmelecRemote(u.id);
}
function fieldRow3(label,val,path){
  return `<tr><th>${esc(label)}</th><td><input class="in" data-vpath="${path}" value="${esc(val)}"></td></tr>`;
}
function podkladyBlok(arr, scope){
  if(!UPRAVY()){
    if(!arr || !arr.length) return `<div class="empty">Žiadne podklady.</div>`;
    return `<ul class="list">${arr.map(p=>{
      const nazov = esc(p.nazov || p.url || "podklad");
      const link = p.url ? `<a href="${esc(p.url)}" target="_blank" rel="noopener" style="color:var(--survey)">${nazov}</a>` : nazov;
      return `<li style="display:block;padding:6px 0">${p.typ?`<span class="kod" style="margin-right:8px">${esc(p.typ)}</span>`:""}${link}</li>`;
    }).join("")}</ul>`;
  }
  if(!arr || !arr.length) return `<div class="empty">Žiadne podklady. Pridaj prvý nižšie.</div>`;
  return `<ul class="list">${arr.map((p,i)=>`
    <li style="display:block">
      <div class="row" style="margin:0">
        <input class="in" style="flex:0 0 90px" data-pk="${scope}|${i}|typ" value="${esc(p.typ)}" placeholder="typ">
        <input class="in" style="flex:1;min-width:120px" data-pk="${scope}|${i}|nazov" value="${esc(p.nazov)}" placeholder="názov">
      </div>
      <div class="row" style="margin-top:6px">
        <input class="in" style="flex:1" data-pk="${scope}|${i}|url" value="${esc(p.url||"")}" placeholder="odkaz (Drive, foto, PDF…)">
        <button class="btn ghost" data-pk-del="${scope}|${i}">×</button>
      </div>
    </li>`).join("")}</ul>`;
}
function scopeObj(scope, b, f, v){
  return scope==="b" ? b : scope==="f" ? f : v;
}
function wireUpload(btn, input, onFile){
  if(!btn || !input) return;
  btn.onclick = ()=> input.click();
  input.onchange = async ()=>{
    const file = input.files[0];
    input.value = "";
    if(!file) return;
    const prevText = btn.innerHTML;
    btn.disabled = true;
    if(btn.classList.contains("foto-nahrat")) btn.style.opacity = ".5"; else btn.textContent = "Nahrávam…";
    try{
      await onFile(file);
    }catch(err){
      alert("Nahranie súboru zlyhalo: "+err.message);
      btn.disabled = false;
      btn.innerHTML = prevText; btn.style.opacity = "";
    }
  };
}
function wire(b, f, v, root){
  const panel = root || document.getElementById("sp-panel");
  panel.querySelectorAll("[data-go]").forEach(a=>{
    const t = a.dataset.go;
    a.onclick = ()=>{
      if(t && t.indexOf("list:")===0){
        goList(t.slice(5));
      } else if(t && t.indexOf("|")>-1){
        const parts = t.split("|");
        go(parts[0], parts[1], null);
      } else {
        go(t || null, null, null);
      }
    };
    a.onkeydown = e => { if(e.key==="Enter") a.click(); };
  });
  panel.querySelectorAll(".fitem").forEach(el=>{
    el.onclick = ()=>{
      // opätovný klik na otvorené priečelie ho zavrie
      if(el.dataset.f && !el.dataset.v && el.dataset.f===S.route.priecelie && !S.route.vyskyt && !S.route.motiv){
        go(el.dataset.b, null, null, {noFit:true}); return;
      }
      // opätovný klik na otvorené dielo zavrie jeho detail (priečelie ostane)
      if(el.dataset.v && el.dataset.v===S.route.vyskyt){
        go(el.dataset.b, el.dataset.f, null, {noFit:true}); return;
      }
      go(el.dataset.b, el.dataset.f || null, el.dataset.v || null);
    };
  });
  panel.querySelectorAll("[data-u]").forEach(el=>{
    el.onclick = ()=> (S.route.umelec===el.dataset.u && appRoot.classList.contains("has-detail")) ? closeDetail() : goUmelec(el.dataset.u);
    el.onkeydown = e => { if(e.key==="Enter") el.click(); };
  });
  panel.querySelectorAll("[data-mid]").forEach(el=>{
    if(el.tagName==="BUTTON") el.onclick = ()=> goMotiv(el.dataset.mid);
  });
  panel.querySelectorAll("[data-btab]").forEach(el=>{
    el.onclick = ()=>{
      S.budovaTab = el.dataset.btab;
      if(S.route.priecelie || S.route.vyskyt) go(b.id, null, null);
      else render();
    };
  });
  panel.querySelectorAll("[data-spat-budovy]").forEach(el=>{ el.onclick = ()=> goList("budovy"); });
  panel.querySelectorAll("[data-edit-toggle]").forEach(el=>{
    el.onclick = ()=>{ S.budovaEdit = !S.budovaEdit; render(); };
    el.onkeydown = e => { if(e.key==="Enter") el.click(); };
  });
  panel.querySelectorAll("[data-priecelie-edit]").forEach(el=>{
    el.onclick = ()=>{ S.priecelieEdit = !S.priecelieEdit; if(!S.priecelieEdit) S.addingVyskyt=null; render(); };
    el.onkeydown = e => { if(e.key==="Enter") el.click(); };
  });
  panel.querySelectorAll(".fhit-mini").forEach(el=>{
    el.onclick = (e)=>{
      if((S.editMode || S.budovaEdit) && S.planNastroj==="rozdelit"){
        const svg = el.ownerSVGElement, pt = svg.createSVGPoint();
        pt.x = e.clientX; pt.y = e.clientY;
        const q = pt.matrixTransform(svg.getScreenCTM().inverse());
        const x1=+el.getAttribute("x1"), y1=+el.getAttribute("y1"), x2=+el.getAttribute("x2"), y2=+el.getAttribute("y2");
        const dx=x2-x1, dy=y2-y1, d2 = dx*dx+dy*dy || 1;
        const t = Math.min(0.97, Math.max(0.03, ((q.x-x1)*dx + (q.y-y1)*dy)/d2));
        rozdelStranu(b, +el.dataset.edge, t);
        return;
      }
      toggleEdge(b, +el.dataset.edge);
    };
  });
  panel.querySelectorAll("[data-plan-nastroj]").forEach(el=>{
    el.onclick = ()=>{ S.planNastroj = (S.planNastroj===el.dataset.planNastroj) ? null : el.dataset.planNastroj; render(); };
  });
  panel.querySelectorAll(".pvert").forEach(el=>{ el.onclick = ()=> spojStrany(b, +el.dataset.vert); });
  panel.querySelectorAll("[data-umelec-idx]").forEach(el=>{
    el.onchange = ()=>{
      const ids = (b.umelecIds||[]).slice();
      ids[+el.dataset.umelecIdx] = el.value;
      b.umelecIds = ids.filter((x,i,a)=> x && a.indexOf(x)===i);
      saveBudova(b);
      render();
    };
  });
  panel.querySelectorAll("[data-path]").forEach(el=>{
    el.oninput = ()=>{
      b[el.dataset.path] = el.value; saveBudovaDebounced(b.id, b);
      if(el.dataset.path === "zateplenie" || el.dataset.path === "etapa") refreshBuildingColors();
    };
  });
  panel.querySelectorAll("[data-fpath]").forEach(el=>{
    el.oninput = ()=>{ f[el.dataset.fpath] = el.value; savePrieceliaDebounced(f.id, f, b.id); };
  });
  panel.querySelectorAll("[data-vpath]").forEach(el=>{
    el.oninput = ()=>{ v[el.dataset.vpath] = el.value; saveVyskytDebounced(v.id, v, f.id); };
  });
  panel.querySelectorAll("[data-pk]").forEach(el=>{
    el.oninput = ()=>{
      const parts = el.dataset.pk.split("|");
      const scope = parts[0], i = parts[1], key = parts[2];
      const owner = scopeObj(scope, b, f, v);
      owner.podklady[+i][key] = el.value;
      if(scope==="b") saveBudovaDebounced(b.id, b);
      else if(scope==="f") savePrieceliaDebounced(f.id, f, b.id);
      else saveVyskytDebounced(v.id, v, f.id);
    };
  });
  panel.querySelectorAll("[data-pk-del]").forEach(el=>{
    el.onclick = ()=>{
      const parts = el.dataset.pkDel.split("|");
      const scope = parts[0], i = parts[1];
      const owner = scopeObj(scope, b, f, v);
      owner.podklady.splice(+i,1);
      if(scope==="b") saveBudova(b);
      else if(scope==="f") savePriecelie(f, b.id);
      else saveVyskyt(v, f.id);
      render();
    };
  });
  const ap = panel.querySelector("#add-podklad");
  if(ap) ap.onclick = ()=>{ b.podklady.push({typ:"foto",nazov:"",url:""}); saveBudova(b); render(); };
  const apf = panel.querySelector("#add-podklad-f");
  if(apf) apf.onclick = ()=>{ f.podklady.push({typ:"foto",nazov:"",url:""}); savePriecelie(f, b.id); render(); };
  const apv = panel.querySelector("#add-podklad-v");
  if(apv) apv.onclick = ()=>{ v.podklady.push({typ:"foto",nazov:"",url:""}); saveVyskyt(v, f.id); render(); };

  wireUpload(panel.querySelector("#upload-podklad-b"), panel.querySelector("#upload-podklad-b-input"), async (file)=>{
    const url = await uploadToStorage(file);
    b.podklady.push({typ:"foto", nazov:file.name, url});
    saveBudova(b); render();
  });
  wireUpload(panel.querySelector("#upload-podklad-f"), panel.querySelector("#upload-podklad-f-input"), async (file)=>{
    const url = await uploadToStorage(file);
    f.podklady.push({typ:"foto", nazov:file.name, url});
    savePriecelie(f, b.id); render();
  });
  wireUpload(panel.querySelector("#upload-podklad-v"), panel.querySelector("#upload-podklad-v-input"), async (file)=>{
    const url = await uploadToStorage(file);
    v.podklady.push({typ:"foto", nazov:file.name, url});
    saveVyskyt(v, f.id); render();
  });

  panel.querySelectorAll("[data-f-zmaz]").forEach(el=>{
    el.onclick = ()=>{
      const fz = b && b.priecelia.find(x=>x.id===el.dataset.fZmaz); if(!fz) return;
      const n = fz.vyskyty.length;
      if(!confirm("Zrušiť priečelie P" + (fz.cislo||"?") + "?" + (n ? "\n\nZmaže sa aj " + pDiel(n) + " označených na jeho fotke." : ""))) return;
      b.priecelia = b.priecelia.filter(x=>x.id!==fz.id);
      deletePrieceliaRemote(fz.id);
      if(map && map.getSource("facades")) map.getSource("facades").setData(facadesFC());
      if(S.route.priecelie===fz.id) go(b.id, null, null, {noFit:true}); else render();
    };
  });
  panel.querySelectorAll("[data-v-otvor]").forEach(el=>{
    el.onclick = e=>{ if(e.target.closest("input,button")) return; const vid = el.dataset.vOtvor;
      if(S.route.vyskyt===vid) go(b.id, f.id, null, {noFit:true}); else go(b.id, f.id, vid); };
  });
  panel.querySelectorAll("[data-v-cislo]").forEach(el=>{
    el.onchange = ()=>{
      const vz = f && f.vyskyty.find(x=>x.id===el.dataset.vCislo); if(!vz) return;
      const n = parseInt(el.value, 10);
      if(!(n > 0)){ el.value = cisloBodky(f, vz); return; }
      const ine = f.vyskyty.find(x=> x!==vz && String(x.cislo || f.vyskyty.indexOf(x)+1)===String(n));
      if(ine){ alert("Číslo "+n+" už má iné dielo na tomto priečelí."); el.value = cisloBodky(f, vz); return; }
      vz.cislo = n; saveVyskyt(vz, f.id); render();
    };
  });
  panel.querySelectorAll("[data-v-nazov]").forEach(el=>{
    el.oninput = ()=>{
      const vz = f && f.vyskyty.find(x=>x.id===el.dataset.vNazov); if(!vz) return;
      const m = DATA.motivy.find(x=>x.id===vz.motivId);
      if(m){ m.nazov = el.value; saveMotivDebounced(m.id, m); }
      else { vz.nazov = el.value; saveVyskytDebounced(vz.id, vz, f.id); }
      const h = detailPanel.querySelector(".pad > p.eyebrow"); if(S.route.vyskyt===vz.id && h) h.textContent = el.value || "bez názvu";
    };
  });
  panel.querySelectorAll("[data-v-zmaz]").forEach(el=>{
    el.onclick = ()=>{
      const fv = f || (b && b.priecelia.find(x=> x.vyskyty.some(y=>y.id===el.dataset.vZmaz)));
      const vz = fv && fv.vyskyty.find(x=>x.id===el.dataset.vZmaz); if(!vz) return;
      if(!confirm("Zmazať dielo " + dieloKod(b, fv, vz) + " z tohto priečelia?\n\nMotív v katalógu zostane.")) return;
      fv.vyskyty = fv.vyskyty.filter(x=>x.id!==vz.id);
      deleteVyskytRemote(vz.id);
      if(S.route.vyskyt===vz.id) go(b.id, fv.id, null, {noFit:true}); else render();
    };
  });
  const df = panel.querySelector("#del-f");
  if(df) df.onclick = ()=>{
    b.priecelia = b.priecelia.filter(x=>x.id!==f.id);
    deletePrieceliaRemote(f.id);
    if(map.getSource("facades")) map.getSource("facades").setData(facadesFC());
    go(b.id, null, null);
  };
  const dv = panel.querySelector("#del-v");
  if(dv) dv.onclick = ()=>{
    f.vyskyty = f.vyskyty.filter(x=>x.id!==v.id);
    deleteVyskytRemote(v.id);
    go(b.id, f.id, null);
  };
}

function note(){
  document.getElementById("sp-mapnote").innerHTML = "Ťahaním posúvaš, kolieskom približuješ · klikni na dom";
}
})();
