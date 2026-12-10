<?php
/**
 * Plugin Name: Sídlisko Píly – pasport budov
 * Description: Vloží interaktívny pasport budov, priečelí a výskytov sgrafít (georeferencovaná mapa cez Mapbox, údaje uložené vo WordPresse) cez shortcode [sidlisko_pily].
 * Version: 3.20.2
 * Author: Ars Preuge
 */

if (!defined('ABSPATH')) exit;

define('SIDLISKO_PILY_VERSION', '3.20.2');

require_once plugin_dir_path(__FILE__) . 'includes/udaje.php';
require_once plugin_dir_path(__FILE__) . 'includes/admin-menu.php';

/**
 * Je aktuálna stránka stránkou pasportu (obsahuje shortcode [sidlisko_pily])?
 */
function sidlisko_pily_is_app_page() {
    if (is_admin() || !is_singular()) return false;
    $post = get_queried_object();
    return is_a($post, 'WP_Post') && has_shortcode($post->post_content, 'sidlisko_pily');
}

/**
 * Celostránkový režim je zapnutý na stránke pasportu. Vypnúť sa dá
 * pridaním ?wp=1 na koniec adresy (napr. novesidlisko.sk/pasport/?wp=1),
 * keď treba stránku upraviť cez bežnú lištu WordPressu.
 */
function sidlisko_pily_is_fullscreen() {
    return sidlisko_pily_is_app_page() && empty($_GET['wp']);
}

// Skryť administrátorskú lištu WordPressu (musí sa rozhodnúť ešte pred jej načítaním).
add_action('wp', function () {
    if (sidlisko_pily_is_fullscreen()) {
        add_filter('show_admin_bar', '__return_false', 99999);
    }
});

// Namiesto šablóny témy (hlavička, päta, lišty) použiť prázdnu šablónu len s pasportom.
add_filter('template_include', function ($template) {
    if (sidlisko_pily_is_fullscreen()) {
        $custom = plugin_dir_path(__FILE__) . 'templates/celostranka.php';
        if (file_exists($custom)) return $custom;
    }
    return $template;
}, 99999);

function sidlisko_pily_enqueue_assets() {
    if (!sidlisko_pily_is_app_page()) return;

    wp_enqueue_style('sidlisko-pily-fonts', 'https://fonts.googleapis.com/css2?family=Barlow+Condensed:wght@400;500;600;700&family=IBM+Plex+Mono:wght@400;500&family=Newsreader:opsz,wght@6..72,300;6..72,400;6..72,500&display=swap', [], null);
    wp_enqueue_style('sidlisko-pily-mapbox-css', 'https://api.mapbox.com/mapbox-gl-js/v3.34.1/mapbox-gl.css', [], '3.34.1');
    wp_enqueue_script('sidlisko-pily-mapbox-js', 'https://api.mapbox.com/mapbox-gl-js/v3.34.1/mapbox-gl.js', [], '3.34.1', true);
    wp_enqueue_script('sidlisko-pily-supabase-js', 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2', [], null, true);

    wp_register_style('sidlisko-pily-style', false, [], SIDLISKO_PILY_VERSION);
    wp_enqueue_style('sidlisko-pily-style');
    wp_add_inline_style('sidlisko-pily-style', sidlisko_pily_asset('app.css'));

    wp_register_script('sidlisko-pily-app-js', false, ['sidlisko-pily-mapbox-js', 'sidlisko-pily-supabase-js'], SIDLISKO_PILY_VERSION, true);
    wp_enqueue_script('sidlisko-pily-app-js');
    // Nastavenia pre appku: odkiaľ čítať a kam zapisovať údaje, a či môže tento návštevník upravovať.
    $importovane = sidlisko_pily_importovane();
    $cfg = [
        'rest'        => esc_url_raw(rest_url('sidlisko-pily/v1/')),
        'importovane' => $importovane,
        'mozeUpravovat' => $importovane && sidlisko_pily_moze_upravovat(),
        'nonce'       => is_user_logged_in() ? wp_create_nonce('wp_rest') : '',
    ];
    wp_add_inline_script('sidlisko-pily-app-js', 'window.SIDLISKO_PILY_WP = ' . wp_json_encode($cfg) . ';', 'before');
    wp_add_inline_script('sidlisko-pily-app-js', sidlisko_pily_asset('app.js'));
}
add_action('wp_enqueue_scripts', 'sidlisko_pily_enqueue_assets');

/**
 * Načíta app.css / app.js z tohto priečinka. Sú to tie isté súbory, ktoré
 * používa aj samostatná verzia appky (index.html v repozitári) — žiadna
 * kópia kódu, jeden zdroj pravdy pre oboje.
 */
function sidlisko_pily_asset($filename) {
    $path = plugin_dir_path(__FILE__) . $filename;
    return file_exists($path) ? file_get_contents($path) : '';
}

function sidlisko_pily_shortcode() {
    ob_start();
    ?>
    <div class="sidlisko-pily-app">
      <header>
        <h1><a href="https://www.novesidlisko.sk/pasport"><img class="sp-logo" src="<?php echo esc_url(plugin_dir_url(__FILE__) . 'logo.png'); ?>" alt="">Sídlisko Píly</a></h1>
        <span class="sub">pasport budov a umeleckých diel</span>
        <span class="spacer"></span>
        <button class="tool" data-tab="umelci" aria-pressed="false">Umelci</button>
        <button class="tool" data-tab="budovy" aria-pressed="false">Budovy</button>
        <button class="tool" data-tab="motivy" aria-pressed="false">Motívy</button>
        <button class="tool" data-tab="nastavenia" aria-pressed="false">Nastavenia</button>
      </header>
      <main>
        <div id="sp-viewport">
          <div id="sp-map"></div>
          <div class="mapnote" id="sp-mapnote"></div>
        </div>
        <aside id="sp-panel"></aside>
        <aside id="sp-mid"></aside>
        <aside id="sp-detail"></aside>
      </main>
    </div>
    <?php
    return ob_get_clean();
}
add_shortcode('sidlisko_pily', 'sidlisko_pily_shortcode');
