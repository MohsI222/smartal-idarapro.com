import express from "express";

const router = express.Router();

// GPS Tracking - DISABLED to reduce Shared Pooler egress
// All GPS endpoints return 204 No Content without any database queries or auth

/**
 * POST /api/gps/track
 * DISABLED - Returns 204 without database operations
 */
router.post("/track", async (req, res) => {
  console.log('[GPS] Track endpoint disabled for egress reduction');
  res.status(204).end();
});

/**
 * DELETE /api/gps/delete-all
 * DISABLED - Returns 204 without database operations
 */
router.delete("/delete-all", async (req, res) => {
  console.log('[GPS] Delete-all endpoint disabled for egress reduction');
  res.status(204).end();
});

/**
 * GET /api/gps/history/:userId
 * DISABLED - Returns 204 without database operations
 */
router.get("/history/:userId", async (req, res) => {
  console.log('[GPS] History endpoint disabled for egress reduction');
  res.status(204).end();
});

/**
 * GET /api/gps/public/:publicLinkId
 * DISABLED - Returns 204 without database operations
 */
router.get("/public/:publicLinkId", async (req, res) => {
  console.log('[GPS] Public endpoint disabled for egress reduction');
  res.status(204).end();
});

/**
 * GET /api/gps/latest
 * DISABLED - Returns 204 without database operations
 */
router.get("/latest", async (req, res) => {
  console.log('[GPS] Latest endpoint disabled for egress reduction');
  res.status(204).end();
});

/**
 * GET /api/gps/user
 * DISABLED - Returns 204 without database operations
 */
router.get("/user", async (req, res) => {
  console.log('[GPS] User endpoint disabled for egress reduction');
  res.status(204).end();
});

/**
 * GET /api/gps/active-persons
 * DISABLED - Returns 204 without database operations
 */
router.get("/active-persons", async (req, res) => {
  console.log('[GPS] Active persons endpoint disabled for egress reduction');
  res.status(204).end();
});

/**
 * GET /api/gps/worker/:workerId
 * DISABLED - Returns 204 without database operations
 */
router.get("/worker/:workerId", async (req, res) => {
  console.log('[GPS] Worker endpoint disabled for egress reduction');
  res.status(204).end();
});

/**
 * GET /api/gps/phone/:phoneNumber
 * DISABLED - Returns 204 without database operations
 */
router.get("/phone/:phoneNumber", async (req, res) => {
  console.log('[GPS] Phone endpoint disabled for egress reduction');
  res.status(204).end();
});

/**
 * DELETE /api/gps/delete
 * DISABLED - Returns 204 without database operations
 */
router.delete("/delete", async (req, res) => {
  console.log('[GPS] Delete endpoint disabled for egress reduction');
  res.status(204).end();
});

export default router;
