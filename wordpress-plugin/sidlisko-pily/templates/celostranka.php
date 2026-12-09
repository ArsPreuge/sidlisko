<?php
/**
 * Celostránkový režim pasportu: stránka so shortcodom [sidlisko_pily]
 * sa vykreslí bez hlavičky, päty a líšt témy či iných pluginov
 * a bez čiernej administrátorskej lišty WordPressu.
 * Zobrazí sa len samotná aplikácia pasportu.
 */
if (!defined('ABSPATH')) exit;
?><!DOCTYPE html>
<html <?php language_attributes(); ?>>
<head>
<meta charset="<?php bloginfo('charset'); ?>">
<meta name="viewport" content="width=device-width, initial-scale=1">
<?php wp_head(); ?>
<style id="sidlisko-pily-celostranka">
  html, body{margin:0 !important;padding:0 !important;height:100%;overflow:hidden;background:#f4f3f0}
  /* Poistka: lišty a panely, ktoré iné pluginy vkladajú priamo do <body>
     (napr. horná lišta „Sprievodca a mapa sgrafit…“), sa nezobrazia.
     Ponechávame len aplikáciu pasportu a cookie lištu (kvôli súhlasu). */
  body > *:not(.sidlisko-pily-app):not(script):not(style):not(link):not(noscript):not(template):not([id*="cookie" i]):not([class*="cookie" i]):not([id*="cmplz"]):not([class*="cmplz"]):not([id*="consent" i]):not([class*="consent" i]){
    display:none !important;
  }
</style>
</head>
<body <?php body_class('sidlisko-pily-celostranka'); ?>>
<?php echo sidlisko_pily_shortcode(); ?>
<?php wp_footer(); ?>
</body>
</html>
