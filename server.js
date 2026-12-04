import { openDb } from './src/db.js';
import { createApp } from './src/app.js';

const port = Number(process.env.PORT) || 3000;
const db = openDb(process.env.DB_FILE || 'data/cakes.db');
const app = createApp({ db, adminPassword: process.env.ADMIN_PASSWORD });

app.listen(port, () => {
  console.log(`Cake shop running at http://localhost:${port}`);
  console.log(`Orders page:          http://localhost:${port}/admin`);
  if (!process.env.ADMIN_PASSWORD) console.warn('ADMIN_PASSWORD is not set, so /admin is disabled.');
});
