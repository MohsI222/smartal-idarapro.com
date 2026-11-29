import express from "express";
import { randomUUID } from "node:crypto";
import { getPool } from "./db";
import { uploadToCloudinary } from "./cloudinaryService";
import sharp from "sharp";
import { authMiddleware } from "./index";

const router = express.Router();
const pool = getPool();

// Helper: Compress image before upload
async function compressAndUploadImage(
  fileBuffer: Buffer,
  folder: string = "nfc-cards",
  fileName: string = "image"
): Promise<string> {
  try {
    // Compress image using sharp
    const compressedBuffer = await sharp(fileBuffer)
      .resize(800, 800, { fit: "inside", withoutEnlargement: true })
      .jpeg({ quality: 80 })
      .toBuffer();

    // Upload to Cloudinary
    const url = await uploadToCloudinary(compressedBuffer, folder, fileName, "image/jpeg");
    return url;
  } catch (error) {
    console.error("[NFC] Error compressing/uploading image:", error);
    throw new Error("Failed to process image");
  }
}

// Get user's NFC card
router.get("/api/nfc/my-card", authMiddleware, async (req, res) => {
  try {
    const userId = (req as express.Request & { userId: string }).userId;

    const result = await pool.query(
      "SELECT * FROM nfc_business_cards WHERE user_id = $1 AND is_active = 1",
      [userId]
    );

    if (result.rows.length === 0) {
      res.json({ card: null });
      return;
    }

    res.json({ card: result.rows[0] });
  } catch (error) {
    console.error("[NFC] Error fetching card:", error);
    res.status(500).json({ error: "Failed to fetch card" });
  }
});

// Create NFC card
router.post("/api/nfc/my-card", authMiddleware, async (req, res) => {
  try {
    const userId = (req as express.Request & { userId: string }).userId;
    const {
      username,
      full_name,
      job_title,
      company_name,
      whatsapp,
      email,
      website,
      instagram,
      facebook,
      linkedin,
      tiktok,
      snapchat,
      twitter,
      youtube,
      custom_link_1_name,
      custom_link_1_url,
      custom_link_2_name,
      custom_link_2_url,
      cv_url,
      certificates_url,
    } = req.body;

    // Validate username (alphanumeric, lowercase, no spaces)
    const validUsername = username.toLowerCase().replace(/[^a-z0-9]/g, "");
    if (!validUsername || validUsername.length < 3) {
      res.status(400).json({ error: "Username must be at least 3 characters (letters and numbers only)" });
      return;
    }

    // Check if username already exists
    const existing = await pool.query("SELECT id FROM nfc_business_cards WHERE username = $1", [validUsername]);
    if (existing.rows.length > 0) {
      res.status(400).json({ error: "Username already taken" });
      return;
    }

    const id = randomUUID();
    await pool.query(`
      INSERT INTO nfc_business_cards (
        id, user_id, username, full_name, job_title, company_name,
        whatsapp, email, website, instagram, facebook, linkedin,
        tiktok, snapchat, twitter, youtube,
        custom_link_1_name, custom_link_1_url,
        custom_link_2_name, custom_link_2_url,
        cv_url, certificates_url,
        is_active, created_at, updated_at
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, 1, NOW(), NOW())
    `, [
      id, userId, validUsername, full_name, job_title, company_name,
      whatsapp, email, website, instagram, facebook, linkedin,
      tiktok, snapchat, twitter, youtube,
      custom_link_1_name, custom_link_1_url,
      custom_link_2_name, custom_link_2_url,
      cv_url, certificates_url
    ]);

    const card = await pool.query("SELECT * FROM nfc_business_cards WHERE id = $1", [id]);
    res.json({ card: card.rows[0] });
  } catch (error) {
    console.error("[NFC] Error creating card:", error);
    res.status(500).json({ error: "Failed to create card" });
  }
});

// Update NFC card (or create if doesn't exist)
router.put("/api/nfc/my-card", authMiddleware, async (req, res) => {
  try {
    const userId = (req as express.Request & { userId: string }).userId;
    const {
      full_name,
      job_title,
      company_name,
      whatsapp,
      email,
      website,
      instagram,
      facebook,
      linkedin,
      tiktok,
      snapchat,
      twitter,
      youtube,
      custom_link_1_name,
      custom_link_1_url,
      custom_link_2_name,
      custom_link_2_url,
      cv_url,
      certificates_url,
    } = req.body;

    console.log("[NFC] PUT request for user:", userId, "with data:", { full_name, job_title, company_name });

    // Check if card exists
    let existingCardResult = await pool.query("SELECT * FROM nfc_business_cards WHERE user_id = $1 AND is_active = 1", [userId]);
    let existingCard = existingCardResult.rows.length > 0 ? existingCardResult.rows[0] : null;

    console.log("[NFC] Existing card:", existingCard ? "found" : "not found");

    // If card doesn't exist, create it
    if (!existingCard) {
      console.log("[NFC] Creating new card");
      // Generate username from full_name
      const validUsername = full_name
        ? full_name.toLowerCase().replace(/[^a-z0-9]/g, "") + Math.random().toString(36).substring(2, 6)
        : "user" + Math.random().toString(36).substring(2, 8);

      console.log("[NFC] Generated username:", validUsername);

      const id = randomUUID();
      await pool.query(`
        INSERT INTO nfc_business_cards (
          id, user_id, username, full_name, job_title, company_name,
          whatsapp, email, website, instagram, facebook, linkedin,
          tiktok, snapchat, twitter, youtube,
          custom_link_1_name, custom_link_1_url,
          custom_link_2_name, custom_link_2_url,
          cv_url, certificates_url,
          is_active, created_at, updated_at
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, 1, NOW(), NOW())
      `, [
        id, userId, validUsername, full_name || "", job_title || "", company_name || "",
        whatsapp || "", email || "", website || "", instagram || "", facebook || "", linkedin || "",
        tiktok || "", snapchat || "", twitter || "", youtube || "",
        custom_link_1_name || "", custom_link_1_url || "",
        custom_link_2_name || "", custom_link_2_url || "",
        cv_url, certificates_url
      ]);

      existingCardResult = await pool.query("SELECT * FROM nfc_business_cards WHERE id = $1", [id]);
      existingCard = existingCardResult.rows[0];
      console.log("[NFC] Card created:", existingCard);
    } else {
      console.log("[NFC] Updating existing card");
      // Generate username if it doesn't exist
      let username = existingCard.username;
      if (!username && full_name) {
        username = full_name.toLowerCase().replace(/[^a-z0-9]/g, "") + Math.random().toString(36).substring(2, 6);
        await pool.query("UPDATE nfc_business_cards SET username = $1 WHERE id = $2", [username, existingCard.id]);
        console.log("[NFC] Updated username:", username);
      }

      await pool.query(`
        UPDATE nfc_business_cards
        SET full_name = $1, job_title = $2, company_name = $3,
            whatsapp = $4, email = $5, website = $6,
            instagram = $7, facebook = $8, linkedin = $9,
            tiktok = $10, snapchat = $11, twitter = $12, youtube = $13,
            custom_link_1_name = $14, custom_link_1_url = $15,
            custom_link_2_name = $16, custom_link_2_url = $17,
            cv_url = $18, certificates_url = $19,
            updated_at = NOW()
        WHERE user_id = $20 AND is_active = 1
      `, [
        full_name || "", job_title || "", company_name || "",
        whatsapp || "", email || "", website || "",
        instagram || "", facebook || "", linkedin || "",
        tiktok || "", snapchat || "", twitter || "", youtube || "",
        custom_link_1_name || "", custom_link_1_url || "",
        custom_link_2_name || "", custom_link_2_url || "",
        cv_url, certificates_url,
        userId
      ]);
    }

    const cardResult = await pool.query("SELECT * FROM nfc_business_cards WHERE user_id = $1 AND is_active = 1", [userId]);
    console.log("[NFC] Returning card:", cardResult.rows[0]);
    res.json({ card: cardResult.rows[0] });
  } catch (error) {
    console.error("[NFC] Error updating card:", error);
    res.status(500).json({ error: "Failed to update card" });
  }
});

// Upload logo
router.post("/api/nfc/my-card/logo", authMiddleware, async (req, res) => {
  try {
    const userId = (req as express.Request & { userId: string }).userId;

    // Handle file upload (using base64 or multipart)
    const { image } = req.body;
    if (!image) {
      res.status(400).json({ error: "No image provided" });
      return;
    }

    // Convert base64 to buffer
    const base64Data = image.replace(/^data:image\/\w+;base64,/, "");
    const buffer = Buffer.from(base64Data, "base64");

    // Compress and upload
    const logoUrl = await compressAndUploadImage(buffer, "nfc-logos", `logo-${userId}`);

    await pool.query(`
      UPDATE nfc_business_cards
      SET logo_url = $1, updated_at = NOW()
      WHERE user_id = $2 AND is_active = 1
    `, [logoUrl, userId]);

    const card = await pool.query("SELECT * FROM nfc_business_cards WHERE user_id = $1 AND is_active = 1", [userId]);
    res.json({ card: card.rows[0] });
  } catch (error) {
    console.error("[NFC] Error uploading logo:", error);
    res.status(500).json({ error: "Failed to upload logo" });
  }
});

// Toggle card active status
router.put("/api/nfc/my-card/toggle-active", authMiddleware, async (req, res) => {
  try {
    const userId = (req as express.Request & { userId: string }).userId;

    const existingCardResult = await pool.query("SELECT * FROM nfc_business_cards WHERE user_id = $1 AND is_active = 1", [userId]);
    const existingCard = existingCardResult.rows.length > 0 ? existingCardResult.rows[0] : null;

    if (!existingCard) {
      res.status(404).json({ error: "Card not found" });
      return;
    }

    const newStatus = existingCard.is_active === 1 ? 0 : 1;

    await pool.query(`
      UPDATE nfc_business_cards
      SET is_active = $1, updated_at = NOW()
      WHERE id = $2
    `, [newStatus, existingCard.id]);

    const card = await pool.query("SELECT * FROM nfc_business_cards WHERE id = $1", [existingCard.id]);
    res.json({ card: card.rows[0] });
  } catch (error) {
    console.error("[NFC] Error toggling card status:", error);
    res.status(500).json({ error: "Failed to toggle card status" });
  }
});

// Upload profile image
router.post("/api/nfc/my-card/profile-image", authMiddleware, async (req, res) => {
  try {
    const userId = (req as express.Request & { userId: string }).userId;

    const { image } = req.body;
    if (!image) {
      res.status(400).json({ error: "No image provided" });
      return;
    }

    const base64Data = image.replace(/^data:image\/\w+;base64,/, "");
    const buffer = Buffer.from(base64Data, "base64");

    const profileImageUrl = await compressAndUploadImage(buffer, "nfc-profiles", `profile-${userId}`);

    await pool.query(`
      UPDATE nfc_business_cards
      SET profile_image_url = $1, updated_at = NOW()
      WHERE user_id = $2 AND is_active = 1
    `, [profileImageUrl, userId]);

    const card = await pool.query("SELECT * FROM nfc_business_cards WHERE user_id = $1 AND is_active = 1", [userId]);
    res.json({ card: card.rows[0] });
  } catch (error) {
    console.error("[NFC] Error uploading profile image:", error);
    res.status(500).json({ error: "Failed to upload profile image" });
  }
});

// Upload QR code image
router.post("/api/nfc/my-card/qr-code", authMiddleware, async (req, res) => {
  try {
    const userId = (req as express.Request & { userId: string }).userId;

    const { image } = req.body;
    if (!image) {
      res.status(400).json({ error: "No image provided" });
      return;
    }

    const base64Data = image.replace(/^data:image\/\w+;base64,/, "");
    const buffer = Buffer.from(base64Data, "base64");

    console.log("[NFC] Uploading QR code for user:", userId);
    const qrCodeUrl = await compressAndUploadImage(buffer, "nfc-qr-codes", `qr-${userId}`);
    console.log("[NFC] QR code uploaded to:", qrCodeUrl);

    await pool.query(`
      UPDATE nfc_business_cards
      SET qr_code_url = $1, updated_at = NOW()
      WHERE user_id = $2 AND is_active = 1
    `, [qrCodeUrl, userId]);

    const card = await pool.query("SELECT * FROM nfc_business_cards WHERE user_id = $1 AND is_active = 1", [userId]);
    console.log("[NFC] Updated card with QR code:", card.rows[0]?.qr_code_url);
    res.json({ card: card.rows[0] });
  } catch (error) {
    console.error("[NFC] Error uploading QR code:", error);
    res.status(500).json({ error: "Failed to upload QR code" });
  }
});

// Public: Get card by username (for public profile view)
router.get("/api/nfc/public/card/:username", async (req, res) => {
  try {
    const { username } = req.params;

    const cardResult = await pool.query(
      "SELECT * FROM nfc_business_cards WHERE username = $1 AND is_active = 1",
      [username]
    );

    if (cardResult.rows.length === 0) {
      res.status(404).json({ error: "Card not found" });
      return;
    }

    res.json({ card: cardResult.rows[0] });
  } catch (error) {
    console.error("[NFC] Error fetching public card:", error);
    res.status(500).json({ error: "Failed to fetch card" });
  }
});

// Super Admin: Get all NFC cards
router.get("/api/super-admin/nfc-cards", authMiddleware, async (req, res) => {
  try {
    const userId = (req as express.Request & { userId: string }).userId;
    const role = (req as express.Request & { role: string }).role;

    if (role !== "superadmin") {
      res.status(403).json({ error: "Super Admin only" });
      return;
    }

    const cardsResult = await pool.query(`
      SELECT nfc.*, u.name as user_name, u.email as user_email
      FROM nfc_business_cards nfc
      JOIN users u ON nfc.user_id = u.id
      ORDER BY nfc.created_at DESC
    `);

    res.json({ cards: cardsResult.rows });
  } catch (error) {
    console.error("[NFC] Error fetching all cards:", error);
    res.status(500).json({ error: "Failed to fetch cards" });
  }
});

// Super Admin: Toggle card active status
router.put("/api/super-admin/nfc-cards/:id/status", authMiddleware, async (req, res) => {
  try {
    const userId = (req as express.Request & { userId: string }).userId;
    const role = (req as express.Request & { role: string }).role;
    const { id } = req.params;
    const { is_active } = req.body;

    if (role !== "superadmin") {
      res.status(403).json({ error: "Super Admin only" });
      return;
    }

    await pool.query(`
      UPDATE nfc_business_cards
      SET is_active = $1, updated_at = NOW()
      WHERE id = $2
    `, [is_active ? 1 : 0, id]);

    res.json({ message: "Card status updated successfully" });
  } catch (error) {
    console.error("[NFC] Error updating card status:", error);
    res.status(500).json({ error: "Failed to update card status" });
  }
});

export default router;
