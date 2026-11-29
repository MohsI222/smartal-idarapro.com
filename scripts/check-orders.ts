import { getPool } from '../server/db.ts';

async function checkOrders() {
  try {
    const pool = getPool();
    
    console.log('Step 1: Checking recent orders...');
    const orders = await pool.query(
      `SELECT id, customer_name, status, created_at 
       FROM public.delivery_hub_orders 
       ORDER BY created_at DESC 
       LIMIT 5`
    );
    console.log('Recent orders:', orders.rows);
    
    console.log('Step 2: Checking order items...');
    for (const order of orders.rows) {
      const items = await pool.query(
        `SELECT product_id, quantity FROM public.delivery_hub_order_items WHERE order_id = $1`,
        [order.id]
      );
      console.log(`Order ${order.id} items:`, items.rows);
    }
    
    console.log('Step 3: Checking stores...');
    const stores = await pool.query(
      `SELECT id, name, user_id FROM public.delivery_hub_stores LIMIT 5`
    );
    console.log('Stores:', stores.rows);
    
    console.log('Step 4: Checking recipes...');
    const recipes = await pool.query(
      `SELECT id, product_id, tenant_id FROM inventory_recipes LIMIT 5`
    );
    console.log('Recipes:', recipes.rows);
    
    await pool.end();
    process.exit(0);
  } catch (error) {
    console.error('Error:', error);
    process.exit(1);
  }
}

checkOrders();
