<?php
/**
 * Ľavé menu v administrácii: vlastné pluginy Ars Preuge spolu v jednej sekcii
 * s nadpisom „Ars Preuge“, hneď pod Komentármi.
 *
 * Položky sa hľadajú podľa názvu v menu (alebo podľa adresy stránky), takže
 * netreba meniť ostatné pluginy. Ak niektorý plugin nie je aktívny, jednoducho
 * sa preskočí. Poradie v sekcii = poradie v zozname nižšie.
 */

if (!defined('ABSPATH')) exit;

/** Zoznam položiek sekcie: názov v menu => známe adresy (slug) stránky. */
function sidlisko_pily_menu_skupina() {
    return [
        'Pasport'       => ['sidlisko-pily'],
        'AR Galéria'    => [],
        'Prechádzky'    => [],
        'Merch'         => [],
        'Sync plug'     => ['github-plugin-sync'],
    ];
}

const SIDLISKO_PILY_MENU_NADPIS = 'ars-preuge-nadpis';
const SIDLISKO_PILY_MENU_SEP    = 'separator-ars-preuge';

/** Názov položky menu bez počítadiel a HTML (napr. „Pluginy 4“ → „pluginy“). */
function sidlisko_pily_menu_nazov($nazov) {
    $nazov = preg_replace('#<span[^>]*>.*?</span>#s', '', (string) $nazov);
    $nazov = trim(wp_strip_all_tags($nazov));
    return function_exists('mb_strtolower') ? mb_strtolower($nazov, 'UTF-8') : strtolower($nazov);
}

// Nadpis sekcie a oddeľovač (pridajú sa až na konci, keď už ostatné pluginy majú svoje menu).
add_action('admin_menu', function () {
    global $menu;
    if (!current_user_can('edit_posts')) return;
    $menu['9999.1'] = ['', 'read', SIDLISKO_PILY_MENU_SEP, '', 'wp-menu-separator'];
    $menu['9999.3'] = ['', 'read', SIDLISKO_PILY_MENU_SEP . '-2', '', 'wp-menu-separator'];
    $menu['9999.2'] = ['Ars Preuge', 'read', SIDLISKO_PILY_MENU_NADPIS, '', 'menu-top ars-preuge-nadpis', 'ars-preuge-nadpis', 'none'];
}, 9999);

add_filter('custom_menu_order', '__return_true');

add_filter('menu_order', function ($poradie) {
    global $menu;
    if (!is_array($poradie) || !is_array($menu)) return $poradie;

    // slug => názov pre všetky položky menu
    $nazvy = [];
    foreach ($menu as $polozka) {
        if (isset($polozka[2])) $nazvy[$polozka[2]] = sidlisko_pily_menu_nazov($polozka[0] ?? '');
    }

    $nase = [];
    foreach (sidlisko_pily_menu_skupina() as $nazov => $slugy) {
        $hladany = sidlisko_pily_menu_nazov($nazov);
        foreach ($poradie as $slug) {
            if (in_array($slug, $nase, true)) continue;
            $zhoda = in_array($slug, $slugy, true) || $slug === 'admin.php?page=' . ($slugy[0] ?? '')
                || (isset($nazvy[$slug]) && $nazvy[$slug] === $hladany);
            if ($zhoda) { $nase[] = $slug; break; }
        }
    }
    if (!$nase) {
        return array_values(array_diff($poradie, [SIDLISKO_PILY_MENU_SEP, SIDLISKO_PILY_MENU_SEP . '-2', SIDLISKO_PILY_MENU_NADPIS]));
    }

    $zvysok = array_values(array_diff($poradie, $nase, [SIDLISKO_PILY_MENU_SEP, SIDLISKO_PILY_MENU_SEP . '-2', SIDLISKO_PILY_MENU_NADPIS]));

    // Vložiť za Komentáre (ak nie sú, za Stránky, inak za Nástenku).
    $za = 0;
    foreach (['edit-comments.php', 'edit.php?post_type=page', 'index.php'] as $kotva) {
        $i = array_search($kotva, $zvysok, true);
        if ($i !== false) { $za = $i + 1; break; }
    }
    // Pred a za sekciou oddeľovač (dva oddeľovače za sebou WordPress sám zlúči).
    $blok = array_merge([SIDLISKO_PILY_MENU_SEP, SIDLISKO_PILY_MENU_NADPIS], $nase, [SIDLISKO_PILY_MENU_SEP . '-2']);
    array_splice($zvysok, $za, 0, $blok);
    return $zvysok;
}, 9999);

// Vzhľad nadpisu: malé sivé písmená, nedá sa naň kliknúť.
add_action('admin_head', function () {
    echo '<style>
#adminmenu li.ars-preuge-nadpis > a{pointer-events:none;cursor:default;background:none!important}
#adminmenu li.ars-preuge-nadpis .wp-menu-image{display:none}
#adminmenu li.ars-preuge-nadpis .wp-menu-name{padding:6px 8px 2px 12px;font-size:11px;font-weight:600;letter-spacing:.06em;text-transform:uppercase;color:#a7aaad}
.folded #adminmenu li.ars-preuge-nadpis{display:none}
</style>';
});
