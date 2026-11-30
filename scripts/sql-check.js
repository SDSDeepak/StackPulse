// Connects to SQL Server with the .env settings, creates the StackPulse DB + tables,
// imports data/db.json (first run) and prints row counts. Used by SETUP-SQL.bat.
process.env.DB_DRIVER = 'mssql';
const config = require('../config');
const db = require('../db');
(async () => {
  const where = `${config.MSSQL_SERVER}${config.MSSQL_INSTANCE ? '\\' + config.MSSQL_INSTANCE : ''} / ${config.MSSQL_DATABASE} (${config.MSSQL_USER ? 'SQL login ' + config.MSSQL_USER : 'Windows Authentication, ' + config.MSSQL_ODBC_DRIVER})`;
  console.log('Connecting to', where);
  try {
    await db.init();
    const s = db.load();
    console.log(`OK  deals=${s.deals.length} vouchers=${s.vouchers.length} local=${s.localDeals.length} leads=${s.crmLeads.length} users=${Object.keys(s.users).length} clicks=${s.clicks.length}`);
    await db.shutdown();
    console.log('RESULT: SUCCESS');
    process.exit(0);
  } catch (e) {
    console.log('ERROR:', e.message);
    if (e.originalError) console.log('DETAIL:', e.originalError.message || e.originalError);
    console.log('RESULT: FAILED');
    process.exit(1);
  }
})();
