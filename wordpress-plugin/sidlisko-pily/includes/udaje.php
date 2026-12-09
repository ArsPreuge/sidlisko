<?php
/**
 * Údaje pasportu uložené priamo vo WordPresse.
 *
 * Každý záznam (dom, priečelie, výskyt, motív, umelec) je jeden riadok
 * v tabuľke {prefix}sp_zaznamy: názov tabuľky + id + údaje vo formáte JSON
 * (rovnaké polia, aké mal záznam v Supabase). Fotky a súbory idú do
 * knižnice médií WordPressu.
 *
 * REST API (wp-json/sidlisko-pily/v1/…):
 *   GET  data    – všetky údaje (verejné, len na čítanie)
 *   POST zapis   – uloženie / zmazanie záznamu (len prihlásený s právom upravovať stránky)
 *   POST subor   – nahratie fotky / súboru do knižnice médií (to isté právo)
 *   POST import  – jednorazový prenos zo Supabase (len administrátor)
 */
if (!defined('ABSPATH')) exit;

define('SIDLISKO_PILY_DB_VERZIA', '1');
if (!defined('SIDLISKO_PILY_SUPABASE_URL')) define('SIDLISKO_PILY_SUPABASE_URL', 'https://admpgeethrgplvtjsfmc.supabase.co');
define('SIDLISKO_PILY_SUPABASE_KEY', 'sb_publishable_XZ8zk7nHCCwavnBPFlwCWg_y44o5TTh');
define('SIDLISKO_PILY_SUPABASE_BUCKET', 'sidlisko-pily');

function sidlisko_pily_tabulky() {
    return ['budovy', 'priecelia', 'vyskyty', 'motivy', 'umelci'];
}
function sidlisko_pily_db_tabulka() {
    global $wpdb;
    return $wpdb->prefix . 'sp_zaznamy';
}
function sidlisko_pily_json($data) {
    return wp_json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
}

/* ---------- vytvorenie tabuľky (aj pri aktualizácii pluginu nahratím zipu) ---------- */
function sidlisko_pily_db_install() {
    global $wpdb;
    if (get_option('sidlisko_pily_db_verzia') === SIDLISKO_PILY_DB_VERZIA) return;
    require_once ABSPATH . 'wp-admin/includes/upgrade.php';
    $t = sidlisko_pily_db_tabulka();
    $charset = $wpdb->get_charset_collate();
    dbDelta("CREATE TABLE $t (
  tabulka varchar(20) NOT NULL,
  id varchar(100) NOT NULL,
  data longtext NOT NULL,
  upravene datetime NOT NULL,
  PRIMARY KEY  (tabulka,id)
) $charset;");
    update_option('sidlisko_pily_db_verzia', SIDLISKO_PILY_DB_VERZIA);
}
add_action('plugins_loaded', 'sidlisko_pily_db_install');

/* ---------- práca so záznamami ---------- */
function sidlisko_pily_pocet() {
    global $wpdb;
    $t = sidlisko_pily_db_tabulka();
    if ($wpdb->get_var($wpdb->prepare('SHOW TABLES LIKE %s', $t)) !== $t) return 0;
    return (int) $wpdb->get_var("SELECT COUNT(*) FROM $t");
}
function sidlisko_pily_importovane() {
    return (bool) get_option('sidlisko_pily_importovane') && sidlisko_pily_pocet() > 0;
}
function sidlisko_pily_nacitaj($tabulka) {
    global $wpdb;
    $t = sidlisko_pily_db_tabulka();
    $rows = $wpdb->get_col($wpdb->prepare("SELECT data FROM $t WHERE tabulka = %s", $tabulka));
    $out = [];
    foreach ($rows as $r) { $d = json_decode($r, true); if (is_array($d)) $out[] = $d; }
    return $out;
}
function sidlisko_pily_ziskaj($tabulka, $id) {
    global $wpdb;
    $t = sidlisko_pily_db_tabulka();
    $r = $wpdb->get_var($wpdb->prepare("SELECT data FROM $t WHERE tabulka = %s AND id = %s", $tabulka, $id));
    return $r === null ? null : json_decode($r, true);
}
function sidlisko_pily_uloz($tabulka, $row) {
    global $wpdb;
    return false !== $wpdb->replace(sidlisko_pily_db_tabulka(), [
        'tabulka' => $tabulka,
        'id'      => (string) $row['id'],
        'data'    => sidlisko_pily_json($row),
        'upravene'=> current_time('mysql', true),
    ], ['%s', '%s', '%s', '%s']);
}
function sidlisko_pily_zmaz($tabulka, $id) {
    global $wpdb;
    $wpdb->delete(sidlisko_pily_db_tabulka(), ['tabulka' => $tabulka, 'id' => (string) $id], ['%s', '%s']);
}
/** Nastaví pole $pole na $hodnota vo všetkých záznamoch tabuľky, kde $pole == $ak. */
function sidlisko_pily_prepis_pole($tabulka, $pole, $ak, $hodnota) {
    foreach (sidlisko_pily_nacitaj($tabulka) as $r) {
        if (isset($r[$pole]) && (string) $r[$pole] === (string) $ak) {
            $r[$pole] = $hodnota;
            sidlisko_pily_uloz($tabulka, $r);
        }
    }
}

/* ---------- REST API ---------- */
function sidlisko_pily_moze_upravovat() {
    return current_user_can('edit_pages');
}

add_action('rest_api_init', function () {
    register_rest_route('sidlisko-pily/v1', '/data', [
        'methods'  => 'GET',
        'permission_callback' => '__return_true',
        'callback' => function () {
            $res = ['importovane' => sidlisko_pily_importovane()];
            if ($res['importovane']) {
                foreach (sidlisko_pily_tabulky() as $t) $res[$t] = sidlisko_pily_nacitaj($t);
            }
            $r = rest_ensure_response($res);
            $r->header('Cache-Control', 'no-store');
            return $r;
        },
    ]);

    register_rest_route('sidlisko-pily/v1', '/zapis', [
        'methods'  => 'POST',
        'permission_callback' => 'sidlisko_pily_moze_upravovat',
        'callback' => 'sidlisko_pily_rest_zapis',
    ]);

    register_rest_route('sidlisko-pily/v1', '/zapis-davka', [
        'methods'  => 'POST',
        'permission_callback' => 'sidlisko_pily_moze_upravovat',
        'callback' => 'sidlisko_pily_rest_zapis_davka',
    ]);

    register_rest_route('sidlisko-pily/v1', '/subor', [
        'methods'  => 'POST',
        'permission_callback' => 'sidlisko_pily_moze_upravovat',
        'callback' => 'sidlisko_pily_rest_subor',
    ]);

    register_rest_route('sidlisko-pily/v1', '/vymazat-motivy', [
        'methods'  => 'POST',
        'permission_callback' => function () { return current_user_can('manage_options'); },
        'callback' => function (WP_REST_Request $req) {
            $aj_vyskyty = (bool) $req->get_param('aj_vyskyty');
            $motivy = sidlisko_pily_nacitaj('motivy');
            foreach ($motivy as $m) sidlisko_pily_zmaz('motivy', $m['id']);
            $vyskyty = sidlisko_pily_nacitaj('vyskyty');
            foreach ($vyskyty as $v) {
                if ($aj_vyskyty) { sidlisko_pily_zmaz('vyskyty', $v['id']); }
                elseif (!empty($v['motiv_id'])) { $v['motiv_id'] = null; sidlisko_pily_uloz('vyskyty', $v); }
            }
            return ['ok' => true, 'motivov' => count($motivy), 'vyskytov' => $aj_vyskyty ? count($vyskyty) : 0];
        },
    ]);

    register_rest_route('sidlisko-pily/v1', '/import', [
        'methods'  => 'POST',
        'permission_callback' => function () { return current_user_can('manage_options'); },
        'callback' => 'sidlisko_pily_rest_import',
    ]);
});

function sidlisko_pily_rest_zapis(WP_REST_Request $req) {
    if (!sidlisko_pily_importovane()) {
        return new WP_Error('sp_neimportovane', 'Údaje ešte neboli prenesené zo Supabase.', ['status' => 409]);
    }
    return sidlisko_pily_vykonaj_zapis($req->get_param('op'), $req->get_param('tabulka'), $req->get_param('row'), $req->get_param('id'));
}

/** Viac zápisov naraz v jednej požiadavke (napr. doplnenie čísel) – hosting tak neobmedzí počet požiadaviek. */
function sidlisko_pily_rest_zapis_davka(WP_REST_Request $req) {
    if (!sidlisko_pily_importovane()) {
        return new WP_Error('sp_neimportovane', 'Údaje ešte neboli prenesené zo Supabase.', ['status' => 409]);
    }
    $ops = $req->get_param('ops');
    if (!is_array($ops) || count($ops) > 2000) return new WP_Error('sp_zle', 'Neplatná dávka.', ['status' => 400]);
    $chyby = 0;
    foreach ($ops as $o) {
        if (!is_array($o)) { $chyby++; continue; }
        $r = sidlisko_pily_vykonaj_zapis($o['op'] ?? '', $o['tabulka'] ?? '', $o['row'] ?? null, $o['id'] ?? '');
        if (is_wp_error($r)) $chyby++;
    }
    if ($chyby) return new WP_Error('sp_chyba', "Nepodarilo sa uložiť $chyby zo " . count($ops) . ' zmien.', ['status' => 500]);
    return ['ok' => true, 'pocet' => count($ops)];
}

function sidlisko_pily_vykonaj_zapis($op, $tabulka, $row, $id) {
    $id = (string) ($id ?: (is_array($row) && isset($row['id']) ? $row['id'] : ''));
    if (!in_array($tabulka, sidlisko_pily_tabulky(), true) || $id === '') {
        return new WP_Error('sp_zle', 'Neplatná požiadavka.', ['status' => 400]);
    }

    if ($op === 'delete') {
        sidlisko_pily_zmaz($tabulka, $id);
        // rovnaké väzby ako v pôvodnej databáze
        if ($tabulka === 'priecelia') {
            foreach (sidlisko_pily_nacitaj('vyskyty') as $v) {
                if (($v['priecelie_id'] ?? '') === $id) sidlisko_pily_zmaz('vyskyty', $v['id']);
            }
        } elseif ($tabulka === 'budovy') {
            foreach (sidlisko_pily_nacitaj('priecelia') as $f) {
                if (($f['budova_id'] ?? '') === $id) {
                    sidlisko_pily_zmaz('priecelia', $f['id']);
                    foreach (sidlisko_pily_nacitaj('vyskyty') as $v) {
                        if (($v['priecelie_id'] ?? '') === $f['id']) sidlisko_pily_zmaz('vyskyty', $v['id']);
                    }
                }
            }
        } elseif ($tabulka === 'motivy') {
            sidlisko_pily_prepis_pole('vyskyty', 'motiv_id', $id, null);
        } elseif ($tabulka === 'umelci') {
            sidlisko_pily_prepis_pole('motivy', 'umelec_id', $id, null);
            sidlisko_pily_prepis_pole('budovy', 'umelec_id', $id, null);
        }
        return ['ok' => true];
    }

    if ($op !== 'update' && $op !== 'upsert') {
        return new WP_Error('sp_zle', 'Neznáma operácia.', ['status' => 400]);
    }
    if (!is_array($row)) return new WP_Error('sp_zle', 'Chýbajú údaje.', ['status' => 400]);
    $row['id'] = $id;
    $existujuci = sidlisko_pily_ziskaj($tabulka, $id);
    if ($existujuci === null && $op === 'update') {
        return new WP_Error('sp_nenajdene', 'Záznam neexistuje.', ['status' => 404]);
    }
    $novy = is_array($existujuci) ? array_merge($existujuci, $row) : $row;
    if (!sidlisko_pily_uloz($tabulka, $novy)) {
        return new WP_Error('sp_chyba', 'Uloženie zlyhalo.', ['status' => 500]);
    }
    return ['ok' => true];
}

function sidlisko_pily_media_includes() {
    require_once ABSPATH . 'wp-admin/includes/file.php';
    require_once ABSPATH . 'wp-admin/includes/media.php';
    require_once ABSPATH . 'wp-admin/includes/image.php';
}

function sidlisko_pily_rest_subor(WP_REST_Request $req) {
    $files = $req->get_file_params();
    if (empty($files['file'])) return new WP_Error('sp_zle', 'Chýba súbor.', ['status' => 400]);
    sidlisko_pily_media_includes();
    $_FILES['file'] = $files['file'];
    $att = media_handle_upload('file', 0, ['post_title' => 'Sídlisko Píly – ' . sanitize_file_name($files['file']['name'])]);
    if (is_wp_error($att)) return new WP_Error('sp_chyba', $att->get_error_message(), ['status' => 500]);
    return ['url' => wp_get_attachment_url($att)];
}

/* ---------- import zo Supabase ---------- */
function sidlisko_pily_supabase_get($tabulka, $offset) {
    $url = SIDLISKO_PILY_SUPABASE_URL . '/rest/v1/' . $tabulka . '?select=*&order=id&limit=1000&offset=' . (int) $offset;
    $r = wp_remote_get($url, ['timeout' => 60, 'headers' => ['apikey' => SIDLISKO_PILY_SUPABASE_KEY]]);
    if (is_wp_error($r)) return $r;
    if (wp_remote_retrieve_response_code($r) !== 200) {
        return new WP_Error('sp_supabase', 'Supabase odpovedal chybou pri tabuľke ' . $tabulka . ': ' . wp_remote_retrieve_body($r));
    }
    $d = json_decode(wp_remote_retrieve_body($r), true);
    return is_array($d) ? $d : new WP_Error('sp_supabase', 'Neplatná odpoveď Supabase.');
}

/** Nájde v údajoch všetky odkazy na súbory v úložisku Supabase. */
function sidlisko_pily_najdi_subory($hodnota, &$out) {
    $prefix = SIDLISKO_PILY_SUPABASE_URL . '/storage/v1/object/public/';
    if (is_string($hodnota)) {
        if (strpos($hodnota, $prefix) === 0) $out[$hodnota] = true;
    } elseif (is_array($hodnota)) {
        foreach ($hodnota as $v) sidlisko_pily_najdi_subory($v, $out);
    }
}

function sidlisko_pily_rest_import(WP_REST_Request $req) {
    global $wpdb;
    $t = sidlisko_pily_db_tabulka();
    @set_time_limit(300);
    $krok = $req->get_param('krok');

    if ($krok === 'udaje') {
        // poistka: po prenose sa údaje zo Supabase nesmú omylom prepísať nové úpravy
        if (sidlisko_pily_importovane() && !$req->get_param('prepisat')) {
            return new WP_Error('sp_uz_prenesene', 'Údaje už sú vo WordPresse. Nový prenos by prepísal tvoje úpravy.', ['status' => 409]);
        }
        $vsetko = [];
        foreach (sidlisko_pily_tabulky() as $tab) {
            $vsetko[$tab] = [];
            for ($offset = 0; ; $offset += 1000) {
                $rows = sidlisko_pily_supabase_get($tab, $offset);
                if (is_wp_error($rows)) return new WP_Error('sp_import', $rows->get_error_message(), ['status' => 502]);
                $vsetko[$tab] = array_merge($vsetko[$tab], $rows);
                if (count($rows) < 1000) break;
            }
        }
        // až keď sa všetko podarilo stiahnuť, nahradíme obsah
        $wpdb->query("DELETE FROM $t");
        $subory = [];
        $pocty = [];
        foreach ($vsetko as $tab => $rows) {
            foreach ($rows as $row) {
                if (!isset($row['id'])) continue;
                sidlisko_pily_uloz($tab, $row);
                sidlisko_pily_najdi_subory($row, $subory);
            }
            $pocty[$tab] = count($rows);
        }
        update_option('sidlisko_pily_import_fronta', array_keys($subory), false);
        update_option('sidlisko_pily_import_chyby', [], false);
        update_option('sidlisko_pily_importovane', 1);
        return ['ok' => true, 'pocty' => $pocty, 'suborov' => count($subory)];
    }

    if ($krok === 'subory') {
        sidlisko_pily_media_includes();
        $fronta = get_option('sidlisko_pily_import_fronta', []);
        $chyby = get_option('sidlisko_pily_import_chyby', []);
        $davka = array_splice($fronta, 0, 4);
        foreach ($davka as $stara) {
            $tmp = download_url($stara, 120);
            if (is_wp_error($tmp)) { $chyby[] = $stara; continue; }
            $meno = sanitize_file_name(basename(parse_url($stara, PHP_URL_PATH)));
            $att = media_handle_sideload(['name' => $meno, 'tmp_name' => $tmp], 0, 'Sídlisko Píly – ' . $meno);
            if (is_wp_error($att)) { @unlink($tmp); $chyby[] = $stara; continue; }
            $nova = wp_get_attachment_url($att);
            // prepísať odkaz vo všetkých záznamoch
            $wpdb->query($wpdb->prepare("UPDATE $t SET data = REPLACE(data, %s, %s)", $stara, $nova));
        }
        update_option('sidlisko_pily_import_fronta', $fronta, false);
        update_option('sidlisko_pily_import_chyby', $chyby, false);
        return ['ok' => true, 'zostava' => count($fronta), 'chyby' => count($chyby)];
    }

    return new WP_Error('sp_zle', 'Neznámy krok importu.', ['status' => 400]);
}

/* ---------- stránka v administrácii: Sídlisko Píly (v sekcii Ars Preuge v ľavom menu) ---------- */
add_action('admin_menu', function () {
    add_menu_page('Pasport – údaje', 'Pasport', 'manage_options', 'sidlisko-pily', 'sidlisko_pily_admin_stranka', 'dashicons-building');
});

function sidlisko_pily_admin_stranka() {
    $pocty = [];
    foreach (sidlisko_pily_tabulky() as $tab) $pocty[$tab] = count(sidlisko_pily_nacitaj($tab));
    $importovane = sidlisko_pily_importovane();
    $fronta = get_option('sidlisko_pily_import_fronta', []);
    $chyby = get_option('sidlisko_pily_import_chyby', []);
    $nazvy = ['budovy' => 'Domy', 'priecelia' => 'Priečelia', 'vyskyty' => 'Výskyty (diela)', 'motivy' => 'Motívy', 'umelci' => 'Umelci'];
    ?>
    <div class="wrap">
      <h1>Sídlisko Píly – údaje pasportu</h1>
      <p>Údaje pasportu (domy, priečelia, diela, motívy, umelci) sú uložené tu vo WordPresse, fotky v knižnici médií.
         Upravovať ich môže len prihlásený používateľ s právom upravovať stránky (prepínač <b>Editovať</b> na mape).</p>
      <table class="widefat striped" style="max-width:420px">
        <tbody>
        <?php foreach ($nazvy as $k => $n): ?>
          <tr><td><?php echo esc_html($n); ?></td><td><?php echo (int) $pocty[$k]; ?></td></tr>
        <?php endforeach; ?>
        </tbody>
      </table>
      <p>Stav: <b><?php echo $importovane ? 'údaje sú vo WordPresse' : 'údaje zatiaľ nie sú prenesené – pasport ich číta zo Supabase a nedá sa upravovať'; ?></b>
      <?php if ($fronta): ?><br>Neprenesené súbory: <b><?php echo count($fronta); ?></b> – spusti prenos znova, pokračuje sa tam, kde sa skončilo.<?php endif; ?>
      <?php if ($chyby): ?><br>Súbory, ktoré sa nepodarilo preniesť: <b><?php echo count($chyby); ?></b> (zostali odkazy na Supabase).<?php endif; ?>
      </p>

      <h2>Prenos zo Supabase</h2>
      <?php if ($importovane && !$fronta): ?>
      <p>Prenos už prebehol. Odteraz sa pasport upravuje len tu vo WordPresse.</p>
      <details><summary>Preniesť znova (neodporúča sa)</summary>
      <p><b>Nový prenos nahradí všetky údaje vo WordPresse starými údajmi zo Supabase – stratia sa všetky úpravy urobené po prvom prenose.</b></p>
      <p><label><input type="checkbox" id="sp-prepisat"> Áno, chcem prepísať údaje vo WordPresse</label></p>
      <?php else: ?>
      <p>Stiahne všetky údaje zo Supabase a fotky skopíruje do knižnice médií.
         Spusti to raz, pred tým, ako začneš upravovať pasport vo WordPresse.</p>
      <?php endif; ?>
      <p><button class="button button-primary" id="sp-import"<?php echo $fronta && $importovane ? ' data-len-subory="1"' : ''; ?>>
        <?php echo $fronta && $importovane ? 'Dokončiť prenos súborov' : 'Preniesť údaje zo Supabase'; ?></button></p>
      <pre id="sp-import-log" style="background:#fff;border:1px solid #ccd0d4;padding:10px;max-width:640px;white-space:pre-wrap;display:none"></pre>
      <?php if ($importovane && !$fronta): ?></details><?php endif; ?>

      <h2>Motívy nanovo</h2>
      <p>Vymaže všetky motívy (<?php echo (int) $pocty['motivy']; ?>), aby si ich mohol vytvoriť znova. Domy, priečelia, fotky a umelci ostanú.
         <b>Najprv si stiahni zálohu (nižšie).</b></p>
      <p>
        <button class="button" data-sp-motivy="0">Vymazať motívy, diela na fotkách nechať</button>
        <span class="description">– <?php echo (int) $pocty['vyskyty']; ?> označených diel ostane „bez motívu“, nové motívy im len priradíš.</span>
      </p>
      <p>
        <button class="button button-link-delete" data-sp-motivy="1">Vymazať motívy aj diela na fotkách</button>
        <span class="description">– zmizne aj <?php echo (int) $pocty['vyskyty']; ?> označených diel (bodiek na fotkách priečelí).</span>
      </p>
      <p id="sp-motivy-vysledok"></p>

      <h2>Záloha</h2>
      <p>Všetky údaje vo formáte JSON: <a href="<?php echo esc_url(rest_url('sidlisko-pily/v1/data')); ?>" target="_blank">stiahnuť</a> (otvorí sa, ulož cez Ctrl+S / Cmd+S).</p>
    </div>
    <script>
    (function(){
      const btn = document.getElementById('sp-import');
      const log = document.getElementById('sp-import-log');
      const api = <?php echo wp_json_encode(rest_url('sidlisko-pily/v1/import')); ?>;
      const nonce = <?php echo wp_json_encode(wp_create_nonce('wp_rest')); ?>;
      const pis = t => { log.style.display = 'block'; log.textContent += t + '\n'; };
      const prepisat = document.getElementById('sp-prepisat');
      if(prepisat){ btn.disabled = true; prepisat.onchange = () => { btn.disabled = !prepisat.checked; }; }
      async function krok(k){
        const r = await fetch(api, {method:'POST', credentials:'same-origin',
          headers:{'Content-Type':'application/json','X-WP-Nonce':nonce}, body: JSON.stringify({krok:k, prepisat: !!(prepisat && prepisat.checked)})});
        const j = await r.json().catch(()=>({message:'neplatná odpoveď servera'}));
        if(!r.ok) throw new Error(j.message || ('chyba ' + r.status));
        return j;
      }
      document.querySelectorAll('[data-sp-motivy]').forEach(b => b.onclick = async () => {
        const aj = b.dataset.spMotivy === '1';
        const text = aj ? 'Naozaj vymazať VŠETKY motívy aj VŠETKY označené diela na fotkách priečelí? Toto sa nedá vrátiť (len zo zálohy).'
                        : 'Naozaj vymazať všetky motívy? Označené diela na fotkách ostanú bez motívu. Toto sa nedá vrátiť (len zo zálohy).';
        if(!confirm(text)) return;
        b.disabled = true;
        const out = document.getElementById('sp-motivy-vysledok');
        try{
          const r = await fetch(<?php echo wp_json_encode(rest_url('sidlisko-pily/v1/vymazat-motivy')); ?>, {method:'POST', credentials:'same-origin',
            headers:{'Content-Type':'application/json','X-WP-Nonce':nonce}, body: JSON.stringify({aj_vyskyty: aj})});
          const j = await r.json();
          if(!r.ok) throw new Error(j.message || r.status);
          out.innerHTML = '<b>Hotovo.</b> Vymazané motívy: ' + j.motivov + (aj ? ', vymazané diela: ' + j.vyskytov : '') + '. Obnov stránku.';
        }catch(e){ out.textContent = 'Chyba: ' + e.message; b.disabled = false; }
      });
      btn.onclick = async () => {
        const lenSubory = btn.dataset.lenSubory === '1';
        if(!lenSubory && prepisat && !confirm('Naozaj prepísať všetky údaje vo WordPresse údajmi zo Supabase? Úpravy urobené po prvom prenose sa stratia.')) return;
        btn.disabled = true; log.textContent = '';
        try{
          if(!lenSubory){
            pis('Sťahujem údaje zo Supabase…');
            const d = await krok('udaje');
            pis('Hotovo: ' + Object.entries(d.pocty).map(([k,v])=>k+' '+v).join(', ') + '.');
            pis('Súbory na prenos: ' + d.suborov);
          }
          for(;;){
            const s = await krok('subory');
            pis('Zostáva súborov: ' + s.zostava + (s.chyby ? ' (nepodarilo sa: ' + s.chyby + ')' : ''));
            if(!s.zostava) break;
          }
          pis('\nHotovo. Pasport teraz číta údaje z WordPressu.');
        }catch(e){
          pis('\nChyba: ' + e.message + '\nMôžeš to skúsiť znova – súbory pokračujú tam, kde sa skončilo.');
        }
        btn.disabled = false;
      };
    })();
    </script>
    <?php
}
