import bcrypt from 'bcryptjs';
import mysql from 'mysql2/promise';

const config = {
  host: process.env.DB_HOST || 'localhost',
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '',
  database: process.env.DB_NAME || 'hardware_pos',
  multipleStatements: true,
};

async function columnExists(c, table, col) {
  const [rows] = await c.query(
    `SELECT COUNT(*) cnt FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA=? AND TABLE_NAME=? AND COLUMN_NAME=?`,
    [config.database, table, col]
  );
  return rows[0].cnt > 0;
}

async function addCol(c, table, col, def) {
  if (!(await columnExists(c, table, col))) {
    await c.query(`ALTER TABLE \`${table}\` ADD COLUMN \`${col}\` ${def}`);
  }
}

async function run() {
  const initConn = await mysql.createConnection({
    host: config.host,
    user: config.user,
    password: config.password,
  });
  await initConn.query(`CREATE DATABASE IF NOT EXISTS \`${config.database}\``);
  await initConn.end();

  const c = await mysql.createConnection(config);
  try {
    console.log('Running enterprise schema migration on', config.database);

    // 1. Ensure base tables exist (in case of fresh DB)
    await c.query(`
      CREATE TABLE IF NOT EXISTS users (
        id INT AUTO_INCREMENT PRIMARY KEY,
        name VARCHAR(80) NOT NULL,
        username VARCHAR(40) UNIQUE NOT NULL,
        password_hash VARCHAR(100) NOT NULL,
        role ENUM('admin','manager','cashier','storekeeper') NOT NULL DEFAULT 'cashier'
      );
      CREATE TABLE IF NOT EXISTS categories (
        id INT AUTO_INCREMENT PRIMARY KEY,
        name VARCHAR(80) UNIQUE NOT NULL
      );
      CREATE TABLE IF NOT EXISTS suppliers (
        id INT AUTO_INCREMENT PRIMARY KEY,
        name VARCHAR(100) NOT NULL,
        phone VARCHAR(30)
      );
      CREATE TABLE IF NOT EXISTS customers (
        id INT AUTO_INCREMENT PRIMARY KEY,
        name VARCHAR(100) NOT NULL,
        phone VARCHAR(30)
      );
      CREATE TABLE IF NOT EXISTS products (
        id INT AUTO_INCREMENT PRIMARY KEY,
        sku VARCHAR(40) UNIQUE NOT NULL,
        name VARCHAR(120) NOT NULL,
        category_id INT NOT NULL,
        unit VARCHAR(20) NOT NULL DEFAULT 'pcs',
        cost DECIMAL(14,2) NOT NULL DEFAULT 0,
        price DECIMAL(14,2) NOT NULL DEFAULT 0,
        stock DECIMAL(14,4) NOT NULL DEFAULT 0,
        reorder_level DECIMAL(14,4) NOT NULL DEFAULT 5
      );
      CREATE TABLE IF NOT EXISTS sales (
        id INT AUTO_INCREMENT PRIMARY KEY,
        user_id INT NOT NULL,
        customer_id INT NULL,
        discount DECIMAL(14,2) NOT NULL DEFAULT 0,
        total DECIMAL(14,2) NOT NULL DEFAULT 0,
        paid DECIMAL(14,2) NOT NULL DEFAULT 0,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
      CREATE TABLE IF NOT EXISTS sale_items (
        id INT AUTO_INCREMENT PRIMARY KEY,
        sale_id INT NOT NULL,
        product_id INT NOT NULL,
        qty DECIMAL(14,4) NOT NULL,
        price DECIMAL(14,2) NOT NULL,
        cost DECIMAL(14,2) NOT NULL
      );
      CREATE TABLE IF NOT EXISTS purchases (
        id INT AUTO_INCREMENT PRIMARY KEY,
        supplier_id INT NOT NULL,
        product_id INT NULL,
        qty DECIMAL(14,4) NULL,
        cost DECIMAL(14,2) NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
    `);

    // 2. Upgrade existing tables safely
    await c.query(`ALTER TABLE users MODIFY COLUMN role ENUM('admin','manager','cashier','storekeeper') NOT NULL DEFAULT 'cashier'`);
    await addCol(c, 'users', 'email', 'VARCHAR(120) NULL');
    await addCol(c, 'users', 'phone', 'VARCHAR(30) NULL');
    await addCol(c, 'users', 'status', "ENUM('active','inactive') NOT NULL DEFAULT 'active'");
    await addCol(c, 'users', 'last_login_at', 'DATETIME NULL');
    await addCol(c, 'users', 'created_at', 'TIMESTAMP DEFAULT CURRENT_TIMESTAMP');

    await addCol(c, 'categories', 'parent_id', 'INT NULL');
    await addCol(c, 'categories', 'description', 'VARCHAR(255) NULL');
    await addCol(c, 'categories', 'status', "ENUM('active','inactive') NOT NULL DEFAULT 'active'");

    await addCol(c, 'suppliers', 'code', 'VARCHAR(30) NULL');
    await addCol(c, 'suppliers', 'company_name', 'VARCHAR(120) NULL');
    await addCol(c, 'suppliers', 'contact_person', 'VARCHAR(100) NULL');
    await addCol(c, 'suppliers', 'email', 'VARCHAR(120) NULL');
    await addCol(c, 'suppliers', 'address', 'VARCHAR(255) NULL');
    await addCol(c, 'suppliers', 'opening_balance', 'DECIMAL(14,2) NOT NULL DEFAULT 0');
    await addCol(c, 'suppliers', 'status', "ENUM('active','inactive') NOT NULL DEFAULT 'active'");
    await addCol(c, 'suppliers', 'created_at', 'TIMESTAMP DEFAULT CURRENT_TIMESTAMP');

    await addCol(c, 'customers', 'code', 'VARCHAR(30) NULL');
    await addCol(c, 'customers', 'business_name', 'VARCHAR(120) NULL');
    await addCol(c, 'customers', 'email', 'VARCHAR(120) NULL');
    await addCol(c, 'customers', 'address', 'VARCHAR(255) NULL');
    await addCol(c, 'customers', 'customer_type', "ENUM('retail','wholesale') NOT NULL DEFAULT 'retail'");
    await addCol(c, 'customers', 'credit_limit', 'DECIMAL(14,2) NOT NULL DEFAULT 0');
    await addCol(c, 'customers', 'opening_balance', 'DECIMAL(14,2) NOT NULL DEFAULT 0');
    await addCol(c, 'customers', 'status', "ENUM('active','inactive') NOT NULL DEFAULT 'active'");
    await addCol(c, 'customers', 'created_at', 'TIMESTAMP DEFAULT CURRENT_TIMESTAMP');

    await addCol(c, 'products', 'barcode', 'VARCHAR(60) NULL');
    await addCol(c, 'products', 'subcategory_id', 'INT NULL');
    await addCol(c, 'products', 'brand_id', 'INT NULL');
    await addCol(c, 'products', 'description', 'TEXT NULL');
    await addCol(c, 'products', 'unit_id', 'INT NULL');
    await addCol(c, 'products', 'purchase_unit_id', 'INT NULL');
    await addCol(c, 'products', 'selling_unit_id', 'INT NULL');
    await addCol(c, 'products', 'unit_conversion', 'DECIMAL(14,4) NOT NULL DEFAULT 1');
    await addCol(c, 'products', 'wholesale_price', 'DECIMAL(14,2) NOT NULL DEFAULT 0');
    await addCol(c, 'products', 'min_selling_price', 'DECIMAL(14,2) NOT NULL DEFAULT 0');
    await addCol(c, 'products', 'max_stock', 'DECIMAL(14,4) NOT NULL DEFAULT 0');
    await addCol(c, 'products', 'damaged_stock', 'DECIMAL(14,4) NOT NULL DEFAULT 0');
    await addCol(c, 'products', 'image_url', 'VARCHAR(255) NULL');
    await addCol(c, 'products', 'status', "ENUM('active','inactive') NOT NULL DEFAULT 'active'");
    await addCol(c, 'products', 'created_at', 'TIMESTAMP DEFAULT CURRENT_TIMESTAMP');
    await addCol(c, 'products', 'updated_at', 'TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP');
    await c.query(`ALTER TABLE products MODIFY COLUMN stock DECIMAL(14,4) NOT NULL DEFAULT 0, MODIFY COLUMN reorder_level DECIMAL(14,4) NOT NULL DEFAULT 5`);

    await addCol(c, 'sales', 'invoice_no', 'VARCHAR(40) NULL');
    await addCol(c, 'sales', 'subtotal', 'DECIMAL(14,2) NOT NULL DEFAULT 0');
    await addCol(c, 'sales', 'line_discount_total', 'DECIMAL(14,2) NOT NULL DEFAULT 0');
    await addCol(c, 'sales', 'tax_rate', 'DECIMAL(6,2) NOT NULL DEFAULT 0');
    await addCol(c, 'sales', 'tax', 'DECIMAL(14,2) NOT NULL DEFAULT 0');
    await addCol(c, 'sales', 'change_amount', 'DECIMAL(14,2) NOT NULL DEFAULT 0');
    await addCol(c, 'sales', 'payment_status', "ENUM('unpaid','partial','paid') NOT NULL DEFAULT 'paid'");
    await addCol(c, 'sales', 'status', "ENUM('completed','hold','cancelled') NOT NULL DEFAULT 'completed'");
    await addCol(c, 'sales', 'hold_name', 'VARCHAR(100) NULL');
    await addCol(c, 'sales', 'notes', 'VARCHAR(255) NULL');
    await addCol(c, 'sales', 'cancel_reason', 'VARCHAR(255) NULL');
    await addCol(c, 'sales', 'cancelled_by', 'INT NULL');
    await addCol(c, 'sales', 'cancelled_at', 'DATETIME NULL');

    await addCol(c, 'sale_items', 'unit_id', 'INT NULL');
    await addCol(c, 'sale_items', 'unit_name', 'VARCHAR(30) NULL');
    await addCol(c, 'sale_items', 'base_qty', 'DECIMAL(14,4) NOT NULL DEFAULT 0');
    await addCol(c, 'sale_items', 'conversion_factor', 'DECIMAL(14,4) NOT NULL DEFAULT 1');
    await addCol(c, 'sale_items', 'discount', 'DECIMAL(14,2) NOT NULL DEFAULT 0');
    await addCol(c, 'sale_items', 'line_total', 'DECIMAL(14,2) NOT NULL DEFAULT 0');
    await c.query(`ALTER TABLE sale_items MODIFY COLUMN qty DECIMAL(14,4) NOT NULL`);

    await addCol(c, 'purchases', 'purchase_no', 'VARCHAR(40) NULL');
    await addCol(c, 'purchases', 'invoice_no', 'VARCHAR(60) NULL');
    await addCol(c, 'purchases', 'purchase_date', 'DATE NULL');
    await addCol(c, 'purchases', 'subtotal', 'DECIMAL(14,2) NOT NULL DEFAULT 0');
    await addCol(c, 'purchases', 'discount', 'DECIMAL(14,2) NOT NULL DEFAULT 0');
    await addCol(c, 'purchases', 'tax', 'DECIMAL(14,2) NOT NULL DEFAULT 0');
    await addCol(c, 'purchases', 'total', 'DECIMAL(14,2) NOT NULL DEFAULT 0');
    await addCol(c, 'purchases', 'paid', 'DECIMAL(14,2) NOT NULL DEFAULT 0');
    await addCol(c, 'purchases', 'status', "ENUM('ordered','partial','received','invoiced','cancelled') NOT NULL DEFAULT 'received'");
    await addCol(c, 'purchases', 'payment_status', "ENUM('unpaid','partial','paid') NOT NULL DEFAULT 'unpaid'");
    await addCol(c, 'purchases', 'notes', 'VARCHAR(255) NULL');
    await addCol(c, 'purchases', 'user_id', 'INT NULL');
    await c.query(`ALTER TABLE purchases MODIFY COLUMN product_id INT NULL, MODIFY COLUMN qty DECIMAL(14,4) NULL, MODIFY COLUMN cost DECIMAL(14,2) NULL`);

    // 3. Create new enterprise tables
    await c.query(`
      CREATE TABLE IF NOT EXISTS settings (
        id INT AUTO_INCREMENT PRIMARY KEY,
        setting_key VARCHAR(80) UNIQUE NOT NULL,
        setting_value TEXT NULL,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS role_permissions (
        id INT AUTO_INCREMENT PRIMARY KEY,
        role ENUM('admin','manager','cashier','storekeeper') NOT NULL,
        permission_key VARCHAR(80) NOT NULL,
        allowed TINYINT(1) NOT NULL DEFAULT 1,
        UNIQUE KEY uniq_role_perm (role, permission_key)
      );

      CREATE TABLE IF NOT EXISTS audit_logs (
        id INT AUTO_INCREMENT PRIMARY KEY,
        user_id INT NULL,
        action VARCHAR(80) NOT NULL,
        module VARCHAR(60) NOT NULL,
        entity_id VARCHAR(40) NULL,
        details TEXT NULL,
        ip VARCHAR(45) NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_audit_mod (module),
        INDEX idx_audit_date (created_at)
      );

      CREATE TABLE IF NOT EXISTS login_logs (
        id INT AUTO_INCREMENT PRIMARY KEY,
        user_id INT NULL,
        username VARCHAR(60) NOT NULL,
        status ENUM('success','failed') NOT NULL,
        ip VARCHAR(45) NULL,
        user_agent VARCHAR(255) NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS brands (
        id INT AUTO_INCREMENT PRIMARY KEY,
        name VARCHAR(100) UNIQUE NOT NULL,
        description VARCHAR(255) NULL,
        status ENUM('active','inactive') NOT NULL DEFAULT 'active',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS units (
        id INT AUTO_INCREMENT PRIMARY KEY,
        name VARCHAR(60) NOT NULL,
        short_name VARCHAR(20) UNIQUE NOT NULL,
        base_unit_id INT NULL,
        conversion_factor DECIMAL(14,4) NOT NULL DEFAULT 1,
        status ENUM('active','inactive') NOT NULL DEFAULT 'active',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS product_unit_conversions (
        id INT AUTO_INCREMENT PRIMARY KEY,
        product_id INT NOT NULL,
        unit_id INT NOT NULL,
        conversion_to_base DECIMAL(14,4) NOT NULL DEFAULT 1,
        selling_price DECIMAL(14,2) NOT NULL DEFAULT 0,
        wholesale_price DECIMAL(14,2) NOT NULL DEFAULT 0,
        barcode VARCHAR(60) NULL,
        UNIQUE KEY uniq_prod_unit (product_id, unit_id),
        FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE,
        FOREIGN KEY (unit_id) REFERENCES units(id)
      );

      CREATE TABLE IF NOT EXISTS stock_movements (
        id INT AUTO_INCREMENT PRIMARY KEY,
        ref_no VARCHAR(50) NOT NULL,
        product_id INT NOT NULL,
        prev_qty DECIMAL(14,4) NOT NULL,
        movement_qty DECIMAL(14,4) NOT NULL,
        new_qty DECIMAL(14,4) NOT NULL,
        movement_type ENUM('opening','purchase','sale','sale_return','purchase_return','adjustment_in','adjustment_out','damaged','expired','transfer','sale_cancel','purchase_cancel') NOT NULL,
        reason VARCHAR(255) NULL,
        user_id INT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_sm_prod (product_id),
        INDEX idx_sm_date (created_at),
        FOREIGN KEY (product_id) REFERENCES products(id)
      );

      CREATE TABLE IF NOT EXISTS stock_adjustments (
        id INT AUTO_INCREMENT PRIMARY KEY,
        ref_no VARCHAR(50) UNIQUE NOT NULL,
        product_id INT NOT NULL,
        adjustment_type ENUM('adjustment_in','adjustment_out','damaged','expired','transfer','opening') NOT NULL,
        qty DECIMAL(14,4) NOT NULL,
        prev_qty DECIMAL(14,4) NOT NULL,
        new_qty DECIMAL(14,4) NOT NULL,
        reason VARCHAR(255) NOT NULL,
        notes TEXT NULL,
        user_id INT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (product_id) REFERENCES products(id)
      );

      CREATE TABLE IF NOT EXISTS purchase_items (
        id INT AUTO_INCREMENT PRIMARY KEY,
        purchase_id INT NOT NULL,
        product_id INT NOT NULL,
        unit_id INT NULL,
        qty DECIMAL(14,4) NOT NULL,
        received_qty DECIMAL(14,4) NOT NULL DEFAULT 0,
        conversion_factor DECIMAL(14,4) NOT NULL DEFAULT 1,
        unit_cost DECIMAL(14,2) NOT NULL,
        discount DECIMAL(14,2) NOT NULL DEFAULT 0,
        tax DECIMAL(14,2) NOT NULL DEFAULT 0,
        line_total DECIMAL(14,2) NOT NULL,
        FOREIGN KEY (purchase_id) REFERENCES purchases(id) ON DELETE CASCADE,
        FOREIGN KEY (product_id) REFERENCES products(id)
      );

      CREATE TABLE IF NOT EXISTS bank_accounts (
        id INT AUTO_INCREMENT PRIMARY KEY,
        name VARCHAR(100) NOT NULL,
        bank_name VARCHAR(100) NOT NULL,
        account_number VARCHAR(60) NOT NULL,
        branch VARCHAR(100) NULL,
        balance DECIMAL(14,2) NOT NULL DEFAULT 0,
        status ENUM('active','inactive') NOT NULL DEFAULT 'active',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS cash_registers (
        id INT AUTO_INCREMENT PRIMARY KEY,
        user_id INT NOT NULL,
        opened_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        closed_at DATETIME NULL,
        opening_balance DECIMAL(14,2) NOT NULL DEFAULT 0,
        cash_in DECIMAL(14,2) NOT NULL DEFAULT 0,
        cash_out DECIMAL(14,2) NOT NULL DEFAULT 0,
        expected_closing DECIMAL(14,2) NOT NULL DEFAULT 0,
        actual_closing DECIMAL(14,2) NULL,
        difference DECIMAL(14,2) NULL,
        status ENUM('open','closed') NOT NULL DEFAULT 'open',
        notes VARCHAR(255) NULL
      );

      CREATE TABLE IF NOT EXISTS payments (
        id INT AUTO_INCREMENT PRIMARY KEY,
        payment_no VARCHAR(50) NOT NULL,
        payment_type ENUM('customer_receipt','supplier_payment','expense','sale_refund','purchase_refund','cash_in','cash_out') NOT NULL,
        ref_type VARCHAR(40) NULL,
        ref_id INT NULL,
        customer_id INT NULL,
        supplier_id INT NULL,
        sale_id INT NULL,
        purchase_id INT NULL,
        method ENUM('cash','card','bank_transfer','credit','cheque') NOT NULL DEFAULT 'cash',
        bank_account_id INT NULL,
        cash_register_id INT NULL,
        amount DECIMAL(14,2) NOT NULL,
        reference VARCHAR(100) NULL,
        notes VARCHAR(255) NULL,
        user_id INT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_pay_date (created_at),
        INDEX idx_pay_type (payment_type)
      );

      CREATE TABLE IF NOT EXISTS sales_returns (
        id INT AUTO_INCREMENT PRIMARY KEY,
        return_no VARCHAR(50) UNIQUE NOT NULL,
        sale_id INT NOT NULL,
        customer_id INT NULL,
        refund_amount DECIMAL(14,2) NOT NULL DEFAULT 0,
        refund_method ENUM('cash','card','bank_transfer','credit') NOT NULL DEFAULT 'cash',
        reason VARCHAR(255) NOT NULL,
        notes TEXT NULL,
        user_id INT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (sale_id) REFERENCES sales(id)
      );

      CREATE TABLE IF NOT EXISTS sales_return_items (
        id INT AUTO_INCREMENT PRIMARY KEY,
        sales_return_id INT NOT NULL,
        sale_item_id INT NULL,
        product_id INT NOT NULL,
        qty DECIMAL(14,4) NOT NULL,
        unit_price DECIMAL(14,2) NOT NULL,
        unit_cost DECIMAL(14,2) NOT NULL DEFAULT 0,
        condition_type ENUM('restock','damaged') NOT NULL DEFAULT 'restock',
        line_total DECIMAL(14,2) NOT NULL,
        FOREIGN KEY (sales_return_id) REFERENCES sales_returns(id) ON DELETE CASCADE,
        FOREIGN KEY (product_id) REFERENCES products(id)
      );

      CREATE TABLE IF NOT EXISTS purchase_returns (
        id INT AUTO_INCREMENT PRIMARY KEY,
        return_no VARCHAR(50) UNIQUE NOT NULL,
        purchase_id INT NOT NULL,
        supplier_id INT NOT NULL,
        credit_amount DECIMAL(14,2) NOT NULL DEFAULT 0,
        reason VARCHAR(255) NOT NULL,
        notes TEXT NULL,
        user_id INT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (purchase_id) REFERENCES purchases(id),
        FOREIGN KEY (supplier_id) REFERENCES suppliers(id)
      );

      CREATE TABLE IF NOT EXISTS purchase_return_items (
        id INT AUTO_INCREMENT PRIMARY KEY,
        purchase_return_id INT NOT NULL,
        purchase_item_id INT NULL,
        product_id INT NOT NULL,
        qty DECIMAL(14,4) NOT NULL,
        unit_cost DECIMAL(14,2) NOT NULL,
        line_total DECIMAL(14,2) NOT NULL,
        FOREIGN KEY (purchase_return_id) REFERENCES purchase_returns(id) ON DELETE CASCADE,
        FOREIGN KEY (product_id) REFERENCES products(id)
      );

      CREATE TABLE IF NOT EXISTS expense_categories (
        id INT AUTO_INCREMENT PRIMARY KEY,
        name VARCHAR(80) UNIQUE NOT NULL,
        status ENUM('active','inactive') NOT NULL DEFAULT 'active'
      );

      CREATE TABLE IF NOT EXISTS expenses (
        id INT AUTO_INCREMENT PRIMARY KEY,
        expense_no VARCHAR(50) UNIQUE NOT NULL,
        category_id INT NOT NULL,
        description VARCHAR(255) NOT NULL,
        amount DECIMAL(14,2) NOT NULL,
        method ENUM('cash','card','bank_transfer','cheque') NOT NULL DEFAULT 'cash',
        bank_account_id INT NULL,
        expense_date DATE NOT NULL,
        receipt_url VARCHAR(255) NULL,
        user_id INT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (category_id) REFERENCES expense_categories(id)
      );

      CREATE TABLE IF NOT EXISTS quotations (
        id INT AUTO_INCREMENT PRIMARY KEY,
        quotation_no VARCHAR(50) UNIQUE NOT NULL,
        customer_id INT NULL,
        subtotal DECIMAL(14,2) NOT NULL DEFAULT 0,
        discount DECIMAL(14,2) NOT NULL DEFAULT 0,
        tax_rate DECIMAL(6,2) NOT NULL DEFAULT 0,
        tax DECIMAL(14,2) NOT NULL DEFAULT 0,
        total DECIMAL(14,2) NOT NULL DEFAULT 0,
        valid_until DATE NULL,
        terms TEXT NULL,
        status ENUM('draft','sent','accepted','rejected','expired','converted') NOT NULL DEFAULT 'draft',
        converted_sale_id INT NULL,
        user_id INT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS quotation_items (
        id INT AUTO_INCREMENT PRIMARY KEY,
        quotation_id INT NOT NULL,
        product_id INT NOT NULL,
        unit_name VARCHAR(30) NULL,
        qty DECIMAL(14,4) NOT NULL,
        conversion_factor DECIMAL(14,4) NOT NULL DEFAULT 1,
        price DECIMAL(14,2) NOT NULL,
        discount DECIMAL(14,2) NOT NULL DEFAULT 0,
        line_total DECIMAL(14,2) NOT NULL,
        FOREIGN KEY (quotation_id) REFERENCES quotations(id) ON DELETE CASCADE,
        FOREIGN KEY (product_id) REFERENCES products(id)
      );
    `);

    // 4. Backfill invoice numbers & barcodes & subtotals for existing rows
    await c.query(`UPDATE sales SET invoice_no = CONCAT('INV-', LPAD(id, 5, '0')) WHERE invoice_no IS NULL`);
    await c.query(`UPDATE sales SET subtotal = total + discount WHERE subtotal = 0 AND total > 0`);
    await c.query(`UPDATE sale_items SET base_qty = qty, line_total = qty * price - discount WHERE base_qty = 0`);
    await c.query(`UPDATE products SET barcode = CONCAT('890', LPAD(id, 9, '0')) WHERE barcode IS NULL`);
    await c.query(`UPDATE products SET wholesale_price = ROUND(price * 0.94, 2) WHERE wholesale_price = 0`);
    await c.query(`UPDATE products SET min_selling_price = ROUND(cost * 1.05, 2) WHERE min_selling_price = 0`);
    await c.query(`UPDATE suppliers SET code = CONCAT('SUP-', LPAD(id, 4, '0')) WHERE code IS NULL`);
    await c.query(`UPDATE customers SET code = CONCAT('CUS-', LPAD(id, 4, '0')) WHERE code IS NULL`);

    // 5. Seed default settings
    const defaultSettings = [
      ['business_name', 'Lanka Industrial Hardware (Pvt) Ltd'],
      ['business_address', 'No. 245, Galle Road, Colombo 03, Sri Lanka'],
      ['business_phone', '+94 11 234 5678'],
      ['business_email', 'info@lankahardware.lk'],
      ['business_reg_no', 'PV-00248912'],
      ['currency', 'LKR'],
      ['currency_symbol', 'Rs.'],
      ['timezone', 'Asia/Colombo'],
      ['date_format', 'YYYY-MM-DD'],
      ['decimal_precision', '2'],
      ['invoice_prefix', 'INV'],
      ['receipt_footer', 'Thank you for shopping with us! Goods sold cannot be returned without the original receipt.'],
      ['default_tax_rate', '0'],
      ['low_stock_default', '5'],
      ['receipt_width', '80mm'],
    ];
    for (const [k, v] of defaultSettings) {
      await c.query(`INSERT IGNORE INTO settings (setting_key, setting_value) VALUES (?, ?)`, [k, v]);
    }

    // 6. Seed default units, brands, expense categories, bank accounts
    const defaultUnits = [
      ['Piece', 'pcs', 1], ['Bag', 'bag', 1], ['Kilogram', 'kg', 1], ['Gram', 'g', 0.001],
      ['Metre', 'm', 1], ['Roll', 'roll', 1], ['Length', 'length', 1], ['Box', 'box', 1],
      ['Packet', 'pkt', 1], ['Can / Tin', 'can', 1], ['Litre', 'L', 1], ['Cube', 'cube', 1],
      ['Square Metre', 'sqm', 1], ['Set', 'set', 1]
    ];
    for (const [name, short_name, cf] of defaultUnits) {
      await c.query(`INSERT IGNORE INTO units (name, short_name, conversion_factor) VALUES (?, ?, ?)`, [name, short_name, cf]);
    }

    const defaultBrands = ['Tokyo Cement', 'Nippolac', 'S-Lon', 'ACL Cables', 'Stanley', 'Dulux', 'Anton', 'General'];
    for (const b of defaultBrands) {
      await c.query(`INSERT IGNORE INTO brands (name) VALUES (?)`, [b]);
    }

    const defaultExpCats = ['Electricity', 'Water', 'Rent', 'Employee Salary', 'Transport', 'Maintenance', 'Other Expenses'];
    for (const ec of defaultExpCats) {
      await c.query(`INSERT IGNORE INTO expense_categories (name) VALUES (?)`, [ec]);
    }

    const [[bankCount]] = await c.query(`SELECT COUNT(*) cnt FROM bank_accounts`);
    if (bankCount.cnt === 0) {
      await c.query(`INSERT INTO bank_accounts (name, bank_name, account_number, branch, balance) VALUES ('Main Business Account', 'Commercial Bank', '1002345678', 'Colombo 03', 250000)`);
    }

    // 7. Seed users for all 4 roles
    const seedUsers = [
      ['System Admin', 'admin', 'admin123', 'admin', 'admin@lankahardware.lk'],
      ['Shop Manager', 'manager', 'manager123', 'manager', 'manager@lankahardware.lk'],
      ['Main Cashier', 'cashier', 'cashier123', 'cashier', 'cashier@lankahardware.lk'],
      ['Store Keeper', 'storekeeper', 'store123', 'storekeeper', 'store@lankahardware.lk'],
    ];
    for (const [name, username, pass, role, email] of seedUsers) {
      await c.query(
        `INSERT IGNORE INTO users (name, username, password_hash, role, email) VALUES (?, ?, ?, ?, ?)`,
        [name, username, await bcrypt.hash(pass, 10), role, email]
      );
    }

    // 8. Seed sample customers if none exist
    const [[cusCount]] = await c.query(`SELECT COUNT(*) cnt FROM customers`);
    if (cusCount.cnt === 0) {
      await c.query(`
        INSERT INTO customers (code, name, business_name, phone, email, address, customer_type, credit_limit, opening_balance) VALUES
        ('CUS-0001', 'Kamal Perera', 'Perera Constructions', '0771234567', 'kamal@perera.lk', 'Negombo', 'wholesale', 250000, 0),
        ('CUS-0002', 'Nimal Silva', NULL, '0719876543', 'nimal@mail.lk', 'Maharagama', 'retail', 50000, 0)
      `);
    }

    // 9. Seed role permissions matrix
    const allPerms = [
      'dashboard', 'pos', 'products', 'categories', 'brands', 'units',
      'inventory', 'stock_adjustments', 'purchases', 'suppliers', 'customers',
      'quotations', 'sales_returns', 'purchase_returns', 'expenses',
      'payments', 'cash_management', 'reports', 'users', 'settings', 'audit_logs',
      'edit_price_pos', 'cancel_sale'
    ];
    const roleMap = {
      admin: allPerms,
      manager: allPerms.filter(p => !['users', 'settings'].includes(p)),
      cashier: ['dashboard', 'pos', 'customers', 'quotations', 'sales_returns', 'cash_management'],
      storekeeper: ['dashboard', 'products', 'categories', 'brands', 'units', 'inventory', 'stock_adjustments', 'purchases', 'suppliers', 'purchase_returns'],
    };
    for (const [role, perms] of Object.entries(roleMap)) {
      for (const p of allPerms) {
        await c.query(
          `INSERT IGNORE INTO role_permissions (role, permission_key, allowed) VALUES (?, ?, ?)`,
          [role, p, perms.includes(p) ? 1 : 0]
        );
      }
    }

    console.log('Migration completed successfully!');
  } finally {
    await c.end();
  }
}

run().catch(err => {
  console.error('Migration failed:', err);
  process.exit(1);
});
