-- Stav zateplenia rozdelený na skupiny a štádiá (farby domov na mape).
--   Zateplené:   zateplené, čiastočne zateplené
--   Nezateplené: nezateplené, nezateplené: 1 úvaha, nezateplené: 2 projekt
--   V procese:   v procese: 3 schválenie obnovy a úveru, 4 povoľovanie a úver, 5 realizácia
-- Prevod starších hodnôt (appka ich prevádza aj sama pri zobrazení):
update budovy set zateplenie = 'nezateplené'
  where zateplenie is null or trim(zateplenie) in ('', 'nezateplené – neuvažuje sa');
update budovy set zateplenie = 'nezateplené: 1 úvaha'
  where zateplenie in ('príprava zateplenia', 'v procese: 1 úvaha');
update budovy set zateplenie = 'nezateplené: 2 projekt'
  where zateplenie = 'v procese: 3 projekt';
update budovy set zateplenie = 'v procese: 3 schválenie obnovy a úveru'
  where zateplenie = 'v procese: 2 rozhodnuté';
