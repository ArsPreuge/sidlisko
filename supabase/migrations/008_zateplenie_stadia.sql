-- Stav zateplenia rozdelený na skupiny a štádiá (farby domov na mape).
-- Staré hodnoty sa prevedú na nové:
--   „nezateplené“         → „nezateplené – neuvažuje sa“
--   „príprava zateplenia“ → „v procese: 1 úvaha“ (štádium treba podľa potreby spresniť v appke)
-- Hodnoty „zateplené“ a „čiastočne zateplené“ ostávajú bez zmeny.
update budovy set zateplenie = 'nezateplené – neuvažuje sa' where zateplenie = 'nezateplené';
update budovy set zateplenie = 'v procese: 1 úvaha'        where zateplenie = 'príprava zateplenia';
