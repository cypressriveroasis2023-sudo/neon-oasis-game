// holiday-cal v9: a loader pinned to a reviewed commit of pull request 994 (23 Dec 2026, James's "Yes" 7:20 PM CT):
// a holiday can ask its customers by text (holiday_calendar.channel 'text'); the form and the reminder go through
// cos-text-blast's campaign action, and a site with nobody to text gets the email. Email holidays are as before.
// Needs the columns of tech-checks/docs/db-changes/20261223_holiday_text_channel.sql (applied first).
// A next change must redeploy with a new pin.
// Rollback: the v8 loader pinned to 8f6e6182fad789e59471d3e9472abb82a6287243.
import "https://raw.githubusercontent.com/cypressriveroasis2023-sudo/neon-oasis-game/3034aecaf6aa6396f09918962ee8b27875c06fe0/tech-checks/supabase/functions/holiday-cal/index.ts";
