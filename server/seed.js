import bcrypt from 'bcryptjs';
import db from './db.js';
for (const [name,user,pass,role] of [['Admin','admin','admin123','admin'],['Cashier','cashier','cashier123','cashier']])
  await db.query('INSERT IGNORE INTO users(name,username,password_hash,role) VALUES(?,?,?,?)',[name,user,await bcrypt.hash(pass,10),role]);
await db.end(); console.log('Users created');
