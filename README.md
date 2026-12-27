# Hardware Shop Management & POS
Needs Node.js 20.6+ and MySQL 8.

1. `mysql -u root -p < schema.sql`
2. `cd server`, copy `.env.example` to `.env`, set DB password and JWT secret
3. `npm install && npm run seed && npm start`
4. In a second terminal: `cd client && npm install && npm run dev`
5. Open http://localhost:5173

Logins: admin / admin123, cashier / cashier123 (change before real use).
