/**
 * Migration Script: Convert Base64 images/videos to Cloudinary URLs
 * 
 * This script finds all records with Base64 data URLs in:
 * - delivery_hub_products (image_url, video_url)
 * - delivery_hub_stores (logo_url, banner_url, promo_video_url)
 * - inventory_products (image_url)
 * 
 * Uploads them to Cloudinary and updates the database with the new URLs.
 * 
 * Usage: npx tsx server/scripts/migrateBase64ToCloudinary.ts
 */

import { db } from "../db.js";
import { uploadToCloudinary } from "../cloudinaryService.js";

async function migrateDeliveryHubProducts() {
  console.log("[Migration] Migrating delivery_hub_products...");
  
  const products = await db.prepare(`
    SELECT id, title, image_url, video_url
    FROM delivery_hub_products
    WHERE image_url LIKE 'data:%' OR video_url LIKE 'data:%'
  `).all();
  
  console.log(`[Migration] Found ${products.length} products with Base64 media`);
  
  let successCount = 0;
  let failCount = 0;
  
  for (const product of products as any[]) {
    try {
      let newImageUrl = product.image_url;
      let newVideoUrl = product.video_url;
      
      // Process image_url
      if (product.image_url && product.image_url.startsWith('data:')) {
        const matches = product.image_url.match(/^data:([a-zA-Z0-9]+\/[a-zA-Z0-9-.+]+);base64,(.+)$/);
        if (matches) {
          const mimeType = matches[1];
          const base64Data = matches[2];
          const buffer = Buffer.from(base64Data, 'base64');
          
          console.log(`[Migration] Uploading image for product ${product.id} (${product.title})...`);
          newImageUrl = await uploadToCloudinary(buffer, 'delivery-hub/products', `product-${product.id}`, mimeType);
          console.log(`[Migration] Image uploaded: ${newImageUrl}`);
        }
      }
      
      // Process video_url
      if (product.video_url && product.video_url.startsWith('data:')) {
        const matches = product.video_url.match(/^data:([a-zA-Z0-9]+\/[a-zA-Z0-9-.+]+);base64,(.+)$/);
        if (matches) {
          const mimeType = matches[1];
          const base64Data = matches[2];
          const buffer = Buffer.from(base64Data, 'base64');
          
          console.log(`[Migration] Uploading video for product ${product.id} (${product.title})...`);
          newVideoUrl = await uploadToCloudinary(buffer, 'delivery-hub/videos', `video-${product.id}`, mimeType);
          console.log(`[Migration] Video uploaded: ${newVideoUrl}`);
        }
      }
      
      // Update database
      await db.prepare(`
        UPDATE delivery_hub_products
        SET image_url = ?, video_url = ?
        WHERE id = ?
      `).run(newImageUrl, newVideoUrl, product.id);
      
      successCount++;
      console.log(`[Migration] Updated product ${product.id}`);
    } catch (error) {
      failCount++;
      console.error(`[Migration] Failed to migrate product ${product.id}:`, error);
    }
  }
  
  console.log(`[Migration] delivery_hub_products: ${successCount} succeeded, ${failCount} failed`);
  return { successCount, failCount };
}

async function migrateDeliveryHubStores() {
  console.log("[Migration] Migrating delivery_hub_stores...");
  
  const stores = await db.prepare(`
    SELECT id, name, logo_url, banner_url, promo_video_url
    FROM delivery_hub_stores
    WHERE logo_url LIKE 'data:%' OR banner_url LIKE 'data:%' OR promo_video_url LIKE 'data:%'
  `).all();
  
  console.log(`[Migration] Found ${stores.length} stores with Base64 media`);
  
  let successCount = 0;
  let failCount = 0;
  
  for (const store of stores as any[]) {
    try {
      let newLogoUrl = store.logo_url;
      let newBannerUrl = store.banner_url;
      let newVideoUrl = store.promo_video_url;
      
      // Process logo_url
      if (store.logo_url && store.logo_url.startsWith('data:')) {
        const matches = store.logo_url.match(/^data:([a-zA-Z0-9]+\/[a-zA-Z0-9-.+]+);base64,(.+)$/);
        if (matches) {
          const mimeType = matches[1];
          const base64Data = matches[2];
          const buffer = Buffer.from(base64Data, 'base64');
          
          console.log(`[Migration] Uploading logo for store ${store.id} (${store.name})...`);
          newLogoUrl = await uploadToCloudinary(buffer, 'delivery-hub/logos', `logo-${store.id}`, mimeType);
          console.log(`[Migration] Logo uploaded: ${newLogoUrl}`);
        }
      }
      
      // Process banner_url
      if (store.banner_url && store.banner_url.startsWith('data:')) {
        const matches = store.banner_url.match(/^data:([a-zA-Z0-9]+\/[a-zA-Z0-9-.+]+);base64,(.+)$/);
        if (matches) {
          const mimeType = matches[1];
          const base64Data = matches[2];
          const buffer = Buffer.from(base64Data, 'base64');
          
          console.log(`[Migration] Uploading banner for store ${store.id} (${store.name})...`);
          newBannerUrl = await uploadToCloudinary(buffer, 'delivery-hub/banners', `banner-${store.id}`, mimeType);
          console.log(`[Migration] Banner uploaded: ${newBannerUrl}`);
        }
      }
      
      // Process promo_video_url
      if (store.promo_video_url && store.promo_video_url.startsWith('data:')) {
        const matches = store.promo_video_url.match(/^data:([a-zA-Z0-9]+\/[a-zA-Z0-9-.+]+);base64,(.+)$/);
        if (matches) {
          const mimeType = matches[1];
          const base64Data = matches[2];
          const buffer = Buffer.from(base64Data, 'base64');
          
          console.log(`[Migration] Uploading promo video for store ${store.id} (${store.name})...`);
          newVideoUrl = await uploadToCloudinary(buffer, 'delivery-hub/videos', `promo-${store.id}`, mimeType);
          console.log(`[Migration] Promo video uploaded: ${newVideoUrl}`);
        }
      }
      
      // Update database
      await db.prepare(`
        UPDATE delivery_hub_stores
        SET logo_url = ?, banner_url = ?, promo_video_url = ?
        WHERE id = ?
      `).run(newLogoUrl, newBannerUrl, newVideoUrl, store.id);
      
      successCount++;
      console.log(`[Migration] Updated store ${store.id}`);
    } catch (error) {
      failCount++;
      console.error(`[Migration] Failed to migrate store ${store.id}:`, error);
    }
  }
  
  console.log(`[Migration] delivery_hub_stores: ${successCount} succeeded, ${failCount} failed`);
  return { successCount, failCount };
}

async function migrateInventoryProducts() {
  console.log("[Migration] Migrating inventory_products...");
  
  const products = await db.prepare(`
    SELECT id, name, image_url
    FROM inventory_products
    WHERE image_url LIKE 'data:%'
  `).all();
  
  console.log(`[Migration] Found ${products.length} inventory products with Base64 images`);
  
  let successCount = 0;
  let failCount = 0;
  
  for (const product of products as any[]) {
    try {
      let newImageUrl = product.image_url;
      
      // Process image_url
      if (product.image_url && product.image_url.startsWith('data:')) {
        const matches = product.image_url.match(/^data:([a-zA-Z0-9]+\/[a-zA-Z0-9-.+]+);base64,(.+)$/);
        if (matches) {
          const mimeType = matches[1];
          const base64Data = matches[2];
          const buffer = Buffer.from(base64Data, 'base64');
          
          console.log(`[Migration] Uploading image for inventory product ${product.id} (${product.name})...`);
          newImageUrl = await uploadToCloudinary(buffer, 'inventory/products', `product-${product.id}`, mimeType);
          console.log(`[Migration] Image uploaded: ${newImageUrl}`);
        }
      }
      
      // Update database
      await db.prepare(`
        UPDATE inventory_products
        SET image_url = ?
        WHERE id = ?
      `).run(newImageUrl, product.id);
      
      successCount++;
      console.log(`[Migration] Updated inventory product ${product.id}`);
    } catch (error) {
      failCount++;
      console.error(`[Migration] Failed to migrate inventory product ${product.id}:`, error);
    }
  }
  
  console.log(`[Migration] inventory_products: ${successCount} succeeded, ${failCount} failed`);
  return { successCount, failCount };
}

async function main() {
  console.log("========================================");
  console.log("Base64 to Cloudinary Migration Script");
  console.log("========================================");
  
  try {
    const productsResult = await migrateDeliveryHubProducts();
    const storesResult = await migrateDeliveryHubStores();
    const inventoryResult = await migrateInventoryProducts();
    
    console.log("========================================");
    console.log("Migration Summary:");
    console.log("========================================");
    console.log(`delivery_hub_products: ${productsResult.successCount} succeeded, ${productsResult.failCount} failed`);
    console.log(`delivery_hub_stores: ${storesResult.successCount} succeeded, ${storesResult.failCount} failed`);
    console.log(`inventory_products: ${inventoryResult.successCount} succeeded, ${inventoryResult.failCount} failed`);
    console.log("========================================");
    
    const totalSuccess = productsResult.successCount + storesResult.successCount + inventoryResult.successCount;
    const totalFail = productsResult.failCount + storesResult.failCount + inventoryResult.failCount;
    
    console.log(`Total: ${totalSuccess} succeeded, ${totalFail} failed`);
    
    if (totalFail > 0) {
      console.log("⚠️  Some migrations failed. Check the logs above for details.");
      process.exit(1);
    } else {
      console.log("✅ All migrations completed successfully!");
      process.exit(0);
    }
  } catch (error) {
    console.error("[Migration] Fatal error:", error);
    process.exit(1);
  }
}

main();
