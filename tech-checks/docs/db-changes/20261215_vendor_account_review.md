# Vendor account lookup on camera cards

Apply database-maintenance/cos-vendor-requests-v5.sql followed by cos-vendor-requests-v6.sql in Tech Check after v4.

The short Recon II card name resolves to one unique full inventory key across current camera and mHelp links. Multiple keys return no match. The normal product, location, hold, and account checks still apply. Camera form lookup uses the same key. The display fields omit appended gate instructions while the assignment comparison uses the original mHelp values.

Load reviewed site evidence only for a verified current assignment. Store verified numbers with their source in the private vendor_verified_accounts table. Store review notes separately in vendor_assignment_notes. A note is for the card only and never fills an action. Suppress it on a corrected account, newer account history or a changed assignment. Keep source records, numbers, customer names and addresses out of the repository. Read back the assignments through cos_vendor_details_v1 using the card's actual unit label.

Rollback by restoring the v5 details function if only the notes need to be hidden. To undo the key handling, restore the key function from v3, the camera function from v2 and the details function from v4. Keep all private evidence and audit history.
