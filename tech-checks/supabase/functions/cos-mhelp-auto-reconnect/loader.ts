// NOT deployed. The live v1 loader calls its pin reviewed. It is not.
// It fetches serve.ts from c26fea512eafd60741430289f751df549421c3e4, an intermediate
// commit, not the merge of #672 (2a0ca4d76aa604a13f2587898ca6276370b6cb3c) and not the
// reviewed merge of the limiter fix. verify_jwt is off; the function checks the cron secret.
// After this fix is reviewed and merged, repin the import to that merge commit, or bundle
// the reviewed source, and record the commit and the new archive hash in
// tech-checks/docs/db-changes/20261203_mhelp_auto_reconnect.md. Do not deploy this file before then.
import 'https://raw.githubusercontent.com/cypressriveroasis2023-sudo/neon-oasis-game/c26fea512eafd60741430289f751df549421c3e4/tech-checks/supabase/functions/cos-mhelp-auto-reconnect/serve.ts';
