import { getPool } from '../server/db.ts';

async function linkVendorToDeliveryStore() {
  try {
    const pool = getPool();

    // Get all delivery_hub_stores
    const deliveryStores = await pool.query(`
      SELECT id, name, user_id FROM delivery_hub_stores
    `);

    console.log(`Found ${deliveryStores.rows.length} delivery_hub_stores`);

    // Get vendor store
    const vendorStore = await pool.query(`
      SELECT id, user_id, store_name FROM vendor_stores
      LIMIT 1
    `);

    if (vendorStore.rows.length === 0) {
      console.log('No vendor store found');
      process.exit(0);
    }

    const vs = vendorStore.rows[0];
    console.log(`Vendor store: ${vs.store_name} (user_id: ${vs.user_id})`);

    // Find matching delivery_hub_store by name or user_id
    const matchingStore = deliveryStores.rows.find(ds => 
      ds.name.includes(vs.store_name) || ds.user_id === vs.user_id
    );

    if (matchingStore) {
      console.log(`Found matching delivery store: ${matchingStore.name} (id: ${matchingStore.id})`);
      
      // Update vendor store with delivery_hub_store_id
      await pool.query(`
        UPDATE vendor_stores
        SET delivery_hub_store_id = $1
        WHERE id = $2
      `, [matchingStore.id, vs.id]);
      
      console.log('✅ Linked vendor store to delivery hub store');
    } else {
      console.log('No matching delivery hub store found');
    }

    pool.end();
    process.exit(0);
  } catch (error) {
    console.error('Error:', error);
    process.exit(1);
  }
}

linkVendorToDeliveryStore();
