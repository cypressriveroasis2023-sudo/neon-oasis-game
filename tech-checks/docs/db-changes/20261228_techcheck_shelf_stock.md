# Shelf stock (Tech Check)
`database-maintenance/techcheck-shelf-stock-v1.sql`. New `app_private.shelf_stock` (RLS on, no policy), `public.shelf_v1` / `shelf_put_v1` / `shelf_remove_v1` / `shelf_send_v1` (IT and Owner), one read line in `app_private.techcheck_transfer_file`. A send is an ordinary truck replenishment handoff.
Rollback: drop the four public functions, `app_private.shelf_ready_v1`, `app_private.shelf_it_v1`; take `or (... shelf_stock ...)` out of `techcheck_transfer_file`; then drop the table.
