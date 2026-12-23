import { resetDatabase, DB_FILE } from '../src/store/jsonDb.js';

resetDatabase();
console.log(`[db] JSON database reset from seed: ${DB_FILE}`);
