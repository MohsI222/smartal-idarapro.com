import express from "express";
import { randomUUID } from "node:crypto";
import { db } from "./db";
import { uploadToCloudinary } from "./cloudinaryService";
import sharp from "sharp";
import { authMiddleware } from "./index";

const router = express.Router();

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
    
    const card = await db.prepare(
      "SELECT * FROM nfc_business_cards WHERE user_id = ? AND is_active = 1"
    ).get(userId) as any;
    
    if (!card) {
      res.json({ card: null });
      return;
    }
    
    res.json({ card });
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
    } = req.body;

    // Validate username (alphanumeric, lowercase, no spaces)
    const validUsername = username.toLowerCase().replace(/[^a-z0-9]/g, "");
    if (!validUsername || validUsername.length < 3) {
      res.status(400).json({ error: "Username must be at least 3 characters (letters and numbers only)" });
      return;
    }

    // Check if username already exists
    const existing = await db.prepare("SELECT id FROM nfc_business_cards WHERE username = ?").get(validUsername);
    if (existing) {
      res.status(400).json({ error: "Username already taken" });
      return;
    }

    const id = randomUUID();
    await db.prepare(`
      INSERT INTO nfc_business_cards (
        id, user_id, username, full_name, job_title, company_name,
        whatsapp, email, website, instagram, facebook, linkedin,
        is_active, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, NOW(), NOW())
    `).run(
      id, userId, validUsername, full_name, job_title, company_name,
      whatsapp, email, website, instagram, facebook, linkedin
    );

    const card = await db.prepare("SELECT * FROM nfc_business_cards WHERE id = ?").get(id);
    res.json({ card });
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
    } = req.body;

    console.log("[NFC] PUT request for user:", userId, "with data:", { full_name, job_title, company_name });

    // Check if card exists
    let existingCard = await db.prepare("SELECT * FROM nfc_business_cards WHERE user_id = ? AND is_active = 1").get(userId) as any;
    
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
      db.prepare(`
        INSERT INTO nfc_business_cards (
          id, user_id, username, full_name, job_title, company_name,
          whatsapp, email, website, instagram, facebook, linkedin,
          is_active, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, NOW(), NOW())
      `).run(
        id, userId, validUsername, full_name || "", job_title || "", company_name || "",
        whatsapp || "", email || "", website || "", instagram || "", facebook || "", linkedin || ""
      );
      
      existingCard = await db.prepare("SELECT * FROM nfc_business_cards WHERE id = ?").get(id) as any;
      console.log("[NFC] Card created:", existingCard);
    } else {
      console.log("[NFC] Updating existing card");
      // Generate username if it doesn't exist
      let username = existingCard.username;
      if (!username && full_name) {
        username = full_name.toLowerCase().replace(/[^a-z0-9]/g, "") + Math.random().toString(36).substring(2, 6);
        await db.prepare("UPDATE nfc_business_cards SET username = ? WHERE id = ?").run(username, existingCard.id);
        console.log("[NFC] Updated username:", username);
      }

      await db.prepare(`
        UPDATE nfc_business_cards
        SET full_name = ?, job_title = ?, company_name = ?,
            whatsapp = ?, email = ?, website = ?,
            instagram = ?, facebook = ?, linkedin = ?,
            updated_at = NOW()
        WHERE user_id = ? AND is_active = 1
      `).run(
        full_name || "", job_title || "", company_name || "",
        whatsapp || "", email || "", website || "",
        instagram || "", facebook || "", linkedin || "",
        userId
      );
    }

    const card = await db.prepare("SELECT * FROM nfc_business_cards WHERE user_id = ? AND is_active = 1").get(userId);
    console.log("[NFC] Returning card:", card);
    res.json({ card });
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

    db.prepare(`
      UPDATE nfc_business_cards
      SET logo_url = ?, updated_at = NOW()
      WHERE user_id = ? AND is_active = 1
    `).run(logoUrl, userId);

    const card = await db.prepare("SELECT * FROM nfc_business_cards WHERE user_id = ? AND is_active = 1").get(userId);
    res.json({ card });
  } catch (error) {
    console.error("[NFC] Error uploading logo:", error);
    res.status(500).json({ error: "Failed to upload logo" });
  }
});

// Toggle card active status
router.put("/api/nfc/my-card/toggle-active", authMiddleware, async (req, res) => {
  try {
    const userId = (req as express.Request & { userId: string }).userId;
    
    const existingCard = await db.prepare("SELECT * FROM nfc_business_cards WHERE user_id = ? AND is_active = 1").get(userId) as any;
    
    if (!existingCard) {
      res.status(404).json({ error: "Card not found" });
      return;
    }

    const newStatus = existingCard.is_active === 1 ? 0 : 1;
    
    await db.prepare(`
      UPDATE nfc_business_cards
      SET is_active = ?, updated_at = NOW()
      WHERE id = ?
    `).run(newStatus, existingCard.id);

    const card = await db.prepare("SELECT * FROM nfc_business_cards WHERE id = ?").get(existingCard.id);
    res.json({ card });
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

    await db.prepare(`
      UPDATE nfc_business_cards
      SET profile_image_url = ?, updated_at = NOW()
      WHERE user_id = ? AND is_active = 1
    `).run(profileImageUrl, userId);

    const card = await db.prepare("SELECT * FROM nfc_business_cards WHERE user_id = ? AND is_active = 1").get(userId);
    res.json({ card });
  } catch (error) {
    console.error("[NFC] Error uploading profile image:", error);
    res.status(500).json({ error: "Failed to upload profile image" });
  }
});

// Public: Get card by username (for public profile view)
router.get("/api/nfc/public/card/:username", async (req, res) => {
  try {
    const { username } = req.params;
    
    const card = await db.prepare(
      "SELECT * FROM nfc_business_cards WHERE username = ? AND is_active = 1"
    ).get(username) as any;
    
    if (!card) {
      res.status(404).json({ error: "Card not found" });
      return;
    }
    
    res.json({ card });
  } catch (error) {
    console.error("[NFC] Error fetching public card:", error);
    res.status(500).json({ error: "Failed to fetch card" });
  }
});

// Super Admin: Get all NFC cards
router.get("/api/super-admin/nfc-cards", async (req, res) => {
  try {
    const userId = (req as express.Request & { userId: string }).userId;
    const role = (req as express.Request & { role: string }).role;
    
    if (role !== "superadmin") {
      res.status(403).json({ error: "Super Admin only" });
      return;
    }

    const cards = db.prepare(`
      SELECT nfc.*, u.name as user_name, u.email as user_email
      FROM nfc_business_cards nfc
      JOIN users u ON nfc.user_id = u.id
      ORDER BY nfc.created_at DESC
    `).all();
    
    res.json({ cards });
  } catch (error) {
    console.error("[NFC] Error fetching all cards:", error);
    res.status(500).json({ error: "Failed to fetch cards" });
  }
});

// Super Admin: Toggle card active status
router.put("/api/super-admin/nfc-cards/:id/status", async (req, res) => {
  try {
    const userId = (req as express.Request & { userId: string }).userId;
    const role = (req as express.Request & { role: string }).role;
    const { id } = req.params;
    const { is_active } = req.body;
    
    if (role !== "superadmin") {
      res.status(403).json({ error: "Super Admin only" });
      return;
    }

    await db.prepare(`
      UPDATE nfc_business_cards
      SET is_active = ?, updated_at = NOW()
      WHERE id = ?
    `).run(is_active ? 1 : 0, id);
    
    res.json({ message: "Card status updated successfully" });
  } catch (error) {
    console.error("[NFC] Error updating card status:", error);
    res.status(500).json({ error: "Failed to update card status" });
  }
});

export default router;
