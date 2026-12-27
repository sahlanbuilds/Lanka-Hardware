import express from 'express';
import db from '../db.js';
import { auth, fail, h, tx, auditLog, recordStockMovement, upload, saveUploadedFile, genNo } from '../utils.js';

const router = express.Router();

// --- CATEGORIES ---
router.get('/categories', auth(), h(async (req, res) => {
  const [rows] = await db.query(`
    SELECT c.*, p.name parent_name, (SELECT COUNT(*) FROM products pr WHERE pr.category_id=c.id) product_count
    FROM categories c LEFT JOIN categories p ON p.id=c.parent_id ORDER BY c.name
  `);
  res.json(rows);
}));

router.post('/categories', auth('admin', 'manager', 'storekeeper'), h(async (req, res) => {
  const { name, parent_id, description, status } = req.body;
  if (!name?.trim()) throw fail('Category name is required');
  const [r] = await db.query(
    `INSERT INTO categories (name, parent_id, description, status) VALUES (?, ?, ?, ?)`,
    [name.trim(), parent_id || null, description || null, status || 'active']
  );
  await auditLog(db, req, 'create', 'categories', r.insertId, `Created category ${name}`);
  res.status(201).json({ id: r.insertId });
}));

router.put('/categories/:id', auth('admin', 'manager', 'storekeeper'), h(async (req, res) => {
  const { name, parent_id, description, status } = req.body;
  await db.query(
    `UPDATE categories SET name=?, parent_id=?, description=?, status=? WHERE id=?`,
    [name.trim(), parent_id || null, description || null, status || 'active', req.params.id]
  );
  await auditLog(db, req, 'update', 'categories', req.params.id, `Updated category ${name}`);
  res.json({ ok: true });
}));

router.delete('/categories/:id', auth('admin', 'manager'), h(async (req, res) => {
  const [[used]] = await db.query(`SELECT COUNT(*) cnt FROM products WHERE category_id=?`, [req.params.id]);
  if (used.cnt > 0) throw fail('Cannot delete category: products are linked to it. Deactivate instead.');
  await db.query(`DELETE FROM categories WHERE id=?`, [req.params.id]);
  await auditLog(db, req, 'delete', 'categories', req.params.id, 'Deleted category');
  res.json({ ok: true });
}));

// --- BRANDS ---
router.get('/brands', auth(), h(async (req, res) => {
  const [rows] = await db.query(`
    SELECT b.*, (SELECT COUNT(*) FROM products p WHERE p.brand_id=b.id) product_count
    FROM brands b ORDER BY b.name
  `);
  res.json(rows);
}));

router.post('/brands', auth('admin', 'manager', 'storekeeper'), h(async (req, res) => {
  const { name, description, status } = req.body;
  if (!name?.trim()) throw fail('Brand name is required');
  const [r] = await db.query(`INSERT INTO brands (name, description, status) VALUES (?, ?, ?)`, [
    name.trim(), description || null, status || 'active',
  ]);
  await auditLog(db, req, 'create', 'brands', r.insertId, `Created brand ${name}`);
  res.status(201).json({ id: r.insertId });
}));

router.put('/brands/:id', auth('admin', 'manager', 'storekeeper'), h(async (req, res) => {
  const { name, description, status } = req.body;
  await db.query(`UPDATE brands SET name=?, description=?, status=? WHERE id=?`, [
    name.trim(), description || null, status || 'active', req.params.id,
  ]);
  res.json({ ok: true });
}));

router.delete('/brands/:id', auth('admin', 'manager'), h(async (req, res) => {
  const [[used]] = await db.query(`SELECT COUNT(*) cnt FROM products WHERE brand_id=?`, [req.params.id]);
  if (used.cnt > 0) throw fail('Cannot delete brand: products are linked to it.');
  await db.query(`DELETE FROM brands WHERE id=?`, [req.params.id]);
  res.json({ ok: true });
}));

// --- UNITS ---
router.get('/units', auth(), h(async (req, res) => {
  const [rows] = await db.query(`
    SELECT u.*, b.name base_unit_name FROM units u LEFT JOIN units b ON b.id=u.base_unit_id ORDER BY u.name
  `);
  res.json(rows);
}));

router.post('/units', auth('admin', 'manager', 'storekeeper'), h(async (req, res) => {
  const { name, short_name, base_unit_id, conversion_factor, status } = req.body;
  if (!name?.trim() || !short_name?.trim()) throw fail('Unit name and short name are required');
  const [r] = await db.query(
    `INSERT INTO units (name, short_name, base_unit_id, conversion_factor, status) VALUES (?, ?, ?, ?, ?)`,
    [name.trim(), short_name.trim(), base_unit_id || null, Number(conversion_factor) || 1, status || 'active']
  );
  res.status(201).json({ id: r.insertId });
}));

router.put('/units/:id', auth('admin', 'manager', 'storekeeper'), h(async (req, res) => {
  const { name, short_name, base_unit_id, conversion_factor, status } = req.body;
  await db.query(
    `UPDATE units SET name=?, short_name=?, base_unit_id=?, conversion_factor=?, status=? WHERE id=?`,
    [name.trim(), short_name.trim(), base_unit_id || null, Number(conversion_factor) || 1, status || 'active', req.params.id]
  );
  res.json({ ok: true });
}));

router.delete('/units/:id', auth('admin', 'manager'), h(async (req, res) => {
  await db.query(`DELETE FROM units WHERE id=?`, [req.params.id]);
  res.json({ ok: true });
}));

// --- PRODUCTS ---
router.get('/products', auth(), h(async (req, res) => {
  const { q, category_id, brand_id, status, stock_filter } = req.query;
  const where = ['1=1'];
  const params = [];
  if (q) {
    where.push(`(p.name LIKE ? OR p.sku LIKE ? OR p.barcode LIKE ?)`);
    params.push(`%${q}%`, `%${q}%`, `%${q}%`);
  }
  if (category_id) { where.push('p.category_id=?'); params.push(category_id); }
  if (brand_id) { where.push('p.brand_id=?'); params.push(brand_id); }
  if (status) { where.push('p.status=?'); params.push(status); }
  if (stock_filter === 'low') where.push('p.stock <= p.reorder_level AND p.stock > 0');
  if (stock_filter === 'out') where.push('p.stock <= 0');

  const [rows] = await db.query(`
    SELECT p.*, c.name category_name, b.name brand_name, sc.name subcategory_name
    FROM products p
    LEFT JOIN categories c ON c.id=p.category_id
    LEFT JOIN categories sc ON sc.id=p.subcategory_id
    LEFT JOIN brands b ON b.id=p.brand_id
    WHERE ${where.join(' AND ')}
    ORDER BY p.name
  `, params);

  const [convs] = await db.query(`
    SELECT pc.*, u.name unit_name, u.short_name unit_short
    FROM product_unit_conversions pc JOIN units u ON u.id=pc.unit_id
  `);
  const convMap = {};
  for (const cv of convs) {
    if (!convMap[cv.product_id]) convMap[cv.product_id] = [];
    convMap[cv.product_id].push(cv);
  }
  res.json(rows.map(r => ({ ...r, conversions: convMap[r.id] || [] })));
}));

router.post('/products', auth('admin', 'manager', 'storekeeper'), upload.single('image'), h(async (req, res) => {
  const b = req.body;
  if (!b.sku?.trim() || !b.name?.trim() || !b.category_id) throw fail('SKU, name, and category are required');
  const stock = Number(b.stock) || 0;
  const barcode = b.barcode?.trim() || `890${Date.now().toString().slice(-9)}`;
  const imageUrl = req.file ? await saveUploadedFile(req.file, 'products') : b.image_url || null;

  const id = await tx(async c => {
    const [r] = await c.query(`
      INSERT INTO products (sku, barcode, name, category_id, subcategory_id, brand_id, description, unit, unit_id,
        purchase_unit_id, selling_unit_id, unit_conversion, cost, price, wholesale_price, min_selling_price,
        stock, reorder_level, max_stock, image_url, status)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `, [
      b.sku.trim(), barcode, b.name.trim(), b.category_id, b.subcategory_id || null, b.brand_id || null,
      b.description || null, b.unit || 'pcs', b.unit_id || null, b.purchase_unit_id || null, b.selling_unit_id || null,
      Number(b.unit_conversion) || 1, Number(b.cost) || 0, Number(b.price) || 0,
      Number(b.wholesale_price) || 0, Number(b.min_selling_price) || 0,
      stock, Number(b.reorder_level) || 5, Number(b.max_stock) || 0, imageUrl, b.status || 'active'
    ]);
    if (stock > 0) {
      await recordStockMovement(c, {
        refNo: genNo('OPN', r.insertId),
        productId: r.insertId,
        prevQty: 0,
        movementQty: stock,
        newQty: stock,
        type: 'opening',
        reason: 'Opening stock on product creation',
        userId: req.user.id,
      });
    }
    await auditLog(c, req, 'create', 'products', r.insertId, `Created product ${b.name} (${b.sku})`);
    return r.insertId;
  });
  res.status(201).json({ id, barcode });
}));

router.put('/products/:id', auth('admin', 'manager', 'storekeeper'), upload.single('image'), h(async (req, res) => {
  const b = req.body;
  const [[existing]] = await db.query(`SELECT * FROM products WHERE id=?`, [req.params.id]);
  if (!existing) throw fail('Product not found', 404);
  const imageUrl = req.file ? await saveUploadedFile(req.file, 'products') : (b.image_url !== undefined ? b.image_url : existing.image_url);

  await db.query(`
    UPDATE products SET sku=?, barcode=?, name=?, category_id=?, subcategory_id=?, brand_id=?, description=?,
      unit=?, unit_id=?, purchase_unit_id=?, selling_unit_id=?, unit_conversion=?, cost=?, price=?,
      wholesale_price=?, min_selling_price=?, reorder_level=?, max_stock=?, image_url=?, status=?
    WHERE id=?
  `, [
    b.sku?.trim() || existing.sku, b.barcode?.trim() || existing.barcode, b.name?.trim() || existing.name,
    b.category_id || existing.category_id, b.subcategory_id || null, b.brand_id || null, b.description || null,
    b.unit || existing.unit, b.unit_id || null, b.purchase_unit_id || null, b.selling_unit_id || null,
    Number(b.unit_conversion) || 1, Number(b.cost ?? existing.cost), Number(b.price ?? existing.price),
    Number(b.wholesale_price ?? existing.wholesale_price), Number(b.min_selling_price ?? existing.min_selling_price),
    Number(b.reorder_level ?? existing.reorder_level), Number(b.max_stock ?? existing.max_stock),
    imageUrl, b.status || existing.status, req.params.id
  ]);
  await auditLog(db, req, 'update', 'products', req.params.id, `Updated product ${b.name || existing.name}`);
  res.json({ ok: true });
}));

router.delete('/products/:id', auth('admin', 'manager'), h(async (req, res) => {
  const [[salesUsed]] = await db.query(`SELECT COUNT(*) cnt FROM sale_items WHERE product_id=?`, [req.params.id]);
  const [[purchUsed]] = await db.query(`SELECT COUNT(*) cnt FROM purchase_items WHERE product_id=?`, [req.params.id]);
  if (salesUsed.cnt > 0 || purchUsed.cnt > 0) {
    throw fail('Cannot delete product with transaction history. Set status to Inactive instead.');
  }
  await db.query(`DELETE FROM products WHERE id=?`, [req.params.id]);
  await auditLog(db, req, 'delete', 'products', req.params.id, 'Deleted unused product');
  res.json({ ok: true });
}));

// Product unit conversions
router.get('/products/:id/conversions', auth(), h(async (req, res) => {
  const [rows] = await db.query(`
    SELECT pc.*, u.name unit_name, u.short_name unit_short
    FROM product_unit_conversions pc JOIN units u ON u.id=pc.unit_id
    WHERE pc.product_id=?
  `, [req.params.id]);
  res.json(rows);
}));

router.post('/products/:id/conversions', auth('admin', 'manager', 'storekeeper'), h(async (req, res) => {
  const { unit_id, conversion_to_base, selling_price, wholesale_price, barcode } = req.body;
  if (!unit_id || !(Number(conversion_to_base) > 0)) throw fail('Unit and positive conversion factor required');
  await db.query(`
    INSERT INTO product_unit_conversions (product_id, unit_id, conversion_to_base, selling_price, wholesale_price, barcode)
    VALUES (?, ?, ?, ?, ?, ?)
    ON DUPLICATE KEY UPDATE conversion_to_base=VALUES(conversion_to_base), selling_price=VALUES(selling_price),
      wholesale_price=VALUES(wholesale_price), barcode=VALUES(barcode)
  `, [req.params.id, unit_id, Number(conversion_to_base), Number(selling_price) || 0, Number(wholesale_price) || 0, barcode || null]);
  res.json({ ok: true });
}));

router.delete('/products/:id/conversions/:cid', auth('admin', 'manager'), h(async (req, res) => {
  await db.query(`DELETE FROM product_unit_conversions WHERE id=? AND product_id=?`, [req.params.cid, req.params.id]);
  res.json({ ok: true });
}));

// Product stock history
router.get('/products/:id/history', auth(), h(async (req, res) => {
  const [rows] = await db.query(`
    SELECT sm.*, u.name user_name FROM stock_movements sm
    LEFT JOIN users u ON u.id=sm.user_id
    WHERE sm.product_id=? ORDER BY sm.id DESC LIMIT 100
  `, [req.params.id]);
  res.json(rows);
}));

// Bulk product import
router.post('/products/bulk-import', auth('admin', 'manager'), h(async (req, res) => {
  const { items } = req.body;
  if (!Array.isArray(items) || !items.length) throw fail('No items provided for import');
  let imported = 0;
  await tx(async c => {
    for (const row of items) {
      if (!row.sku || !row.name) continue;
      const [[cat]] = await c.query(`SELECT id FROM categories WHERE name=? LIMIT 1`, [row.category || 'Building materials']);
      const catId = cat?.id || (await c.query(`SELECT id FROM categories LIMIT 1`))[0][0]?.id;
      const stock = Number(row.stock) || 0;
      const [r] = await c.query(`
        INSERT INTO products (sku, barcode, name, category_id, unit, cost, price, wholesale_price, stock, reorder_level)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON DUPLICATE KEY UPDATE name=VALUES(name), cost=VALUES(cost), price=VALUES(price), wholesale_price=VALUES(wholesale_price)
      `, [
        String(row.sku).trim(), row.barcode || `890${Math.floor(Math.random()*1e9)}`, String(row.name).trim(),
        catId, row.unit || 'pcs', Number(row.cost) || 0, Number(row.price) || 0,
        Number(row.wholesale_price) || Number(row.price) || 0, stock, Number(row.reorder_level) || 5
      ]);
      if (r.affectedRows === 1 && stock > 0) {
        await recordStockMovement(c, {
          refNo: genNo('IMP', r.insertId), productId: r.insertId, prevQty: 0, movementQty: stock,
          newQty: stock, type: 'opening', reason: 'Bulk import', userId: req.user.id
        });
      }
      imported++;
    }
  });
  await auditLog(db, req, 'bulk_import', 'products', null, `Imported ${imported} products`);
  res.json({ imported });
}));

export default router;
