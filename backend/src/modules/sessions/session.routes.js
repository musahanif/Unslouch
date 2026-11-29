import { Router } from "express";
import { authenticate } from "../../middlewares/authMiddleware.js";
import { authenticateDevice } from "../../middlewares/deviceAuthMiddleware.js";
import { asyncHandler } from "../../utils/asyncHandler.js";
import {
  completeSession,
  createSession,
  getActiveDeviceSession,
  getSession,
  listSessions,
  finalizeDeviceSession,
} from "./session.controller.js";
import {
  getSessionAnalysis,
  retrySessionAnalysis,
} from "../analyses/analysis.controller.js";
import { getSessionRecommendations } from "../exercises/exercise.controller.js";
import {
  validateCreateSession,
  validateListSessions,
  validateSessionIdParam,
} from "./session.validator.js";
import { getSessionAlerts } from "../alerts/alert.routes.js";

const userSessionRoutes = Router();
const firmwareSessionRoutes = Router();

/**
 * @swagger
 * tags:
 *   - name: User Sessions
 *     description: User-facing endpoints for creating, retrieving, and completing tracking sessions
 *   - name: Firmware Sessions
 *     description: Hardware-facing endpoints for devices to check active session status
 */

/**
 * @swagger
 * /api/sessions:
 *   post:
 *     summary: Start a new tracking session for a specific device
 *     tags: [User Sessions]
 *     security:
 *       - cookieAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - deviceId
 *             properties:
 *               deviceId:
 *                 type: string
 *                 description: The CUID of the device to start a session for
 *     responses:
 *       201:
 *         description: Session started successfully
 *       400:
 *         description: Request validation failed (e.g., invalid deviceId format)
 *       404:
 *         description: Device was not found or is not owned by the user
 *       409:
 *         description: Device is inactive, lacks an active calibration, or already has an active session
 */
userSessionRoutes.post(
  "/",
  authenticate,
  validateCreateSession,
  asyncHandler(createSession),
);

/**
 * @swagger
 * /api/sessions:
 *   get:
 *     summary: List all tracking sessions for the current user
 *     tags: [User Sessions]
 *     security:
 *       - cookieAuth: []
 *     parameters:
 *       - in: query
 *         name: limit
 *         required: false
 *         schema:
 *           type: integer
 *           minimum: 1
 *           maximum: 100
 *           default: 50
 *         description: Maximum number of sessions to return
 *     responses:
 *       200:
 *         description: Sessions retrieved successfully
 *       400:
 *         description: Request validation failed for query parameters
 */
userSessionRoutes.get(
  "/",
  authenticate,
  validateListSessions,
  asyncHandler(listSessions),
);

/**
 * @swagger
 * /api/sessions/{sessionId}/analysis:
 *   get:
 *     summary: Get ML analysis results for a completed session
 *     tags: [User Sessions]
 *     security:
 *       - cookieAuth: []
 *     parameters:
 *       - in: path
 *         name: sessionId
 *         required: true
 *         schema:
 *           type: string
 *         description: The CUID of the session
 *     responses:
 *       200:
 *         description: Session analysis retrieved successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                   example: true
 *                 message:
 *                   type: string
 *                   example: Session analysis retrieved successfully
 *                 data:
 *                   type: object
 *                   properties:
 *                     analysis:
 *                       type: object
 *                       properties:
 *                         session_analysis_id:
 *                           type: string
 *                         session_id:
 *                           type: string
 *                         status:
 *                           type: string
 *                           enum: [PENDING, PROCESSING, COMPLETED, FAILED]
 *                         model_version:
 *                           type: string
 *                           example: et-v1
 *                         window_count:
 *                           type: integer
 *                           example: 58
 *                         slouch_percent:
 *                           type: number
 *                           format: float
 *                           example: 24.1
 *                         percent_by_label:
 *                           type: object
 *                           example:
 *                             sit_upright: 65.5
 *                             sit_slouch: 24.1
 *                             bend: 10.4
 *                         completed_at:
 *                           type: string
 *                           format: date-time
 *                         error_message:
 *                           type: string
 *                           nullable: true
 *                         windows:
 *                           type: array
 *                           items:
 *                             type: object
 *                             properties:
 *                               start_offset_ms:
 *                                 type: integer
 *                                 example: 2000
 *                               label:
 *                                 type: string
 *                                 example: sit_slouch
 *                               activity:
 *                                 type: string
 *                                 example: SITTING
 *                               is_unfavorable:
 *                                 type: boolean
 *                                 example: true
 *                               confidence:
 *                                 type: number
 *                                 format: float
 *                                 example: 0.91
 *       400:
 *         description: Invalid session ID format
 *       401:
 *         description: Authentication cookie is missing, expired, or invalid
 *       404:
 *         description: Session analysis is not available or does not belong to the current user
 */
userSessionRoutes.get(
  "/:sessionId/analysis",
  authenticate,
  validateSessionIdParam,
  asyncHandler(getSessionAnalysis),
);

/**
 * @swagger
 * /api/sessions/{sessionId}/analysis/retry:
 *   post:
 *     summary: Re-queue a failed ML session analysis
 *     tags: [User Sessions]
 *     security:
 *       - cookieAuth: []
 *     parameters:
 *       - in: path
 *         name: sessionId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Analysis re-queued for worker processing
 *       404:
 *         description: Session analysis not found
 *       409:
 *         description: Completed analysis cannot be retried
 */
userSessionRoutes.post(
  "/:sessionId/analysis/retry",
  authenticate,
  validateSessionIdParam,
  asyncHandler(retrySessionAnalysis),
);

/**
 * @swagger
 * /api/sessions/{sessionId}/recommendations:
 *   get:
 *     summary: Get exercise recommendations generated for a completed session
 *     tags: [User Sessions]
 *     security:
 *       - cookieAuth: []
 *     parameters:
 *       - in: path
 *         name: sessionId
 *         required: true
 *         schema:
 *           type: string
 *         description: The CUID of the session
 *     responses:
 *       200:
 *         description: Session exercise recommendations retrieved successfully
 *       400:
 *         description: Invalid session ID format
 *       401:
 *         description: Authentication cookie is missing, expired, or invalid
 *       404:
 *         description: Session was not found or is not owned by the user
 */
userSessionRoutes.get(
  "/:sessionId/recommendations",
  authenticate,
  validateSessionIdParam,
  asyncHandler(getSessionRecommendations),
);

/**
 * @swagger
 * /api/sessions/{sessionId}/alerts:
 *   get:
 *     summary: Get live posture alerts triggered during a session
 *     tags: [User Sessions]
 *     security:
 *       - cookieAuth: []
 *     parameters:
 *       - in: path
 *         name: sessionId
 *         required: true
 *         schema:
 *           type: string
 *         description: The CUID of the session
 *     responses:
 *       200:
 *         description: Session alerts retrieved successfully
 *       400:
 *         description: Invalid session ID format
 *       401:
 *         description: Authentication cookie is missing, expired, or invalid
 *       404:
 *         description: Session was not found or is not owned by the user
 */
userSessionRoutes.get(
  "/:sessionId/alerts",
  authenticate,
  validateSessionIdParam,
  asyncHandler(getSessionAlerts),
);

/**
 * @swagger
 * /api/sessions/{sessionId}:
 *   get:
 *     summary: Get details of a specific tracking session
 *     tags: [User Sessions]
 *     security:
 *       - cookieAuth: []
 *     parameters:
 *       - in: path
 *         name: sessionId
 *         required: true
 *         schema:
 *           type: string
 *         description: The CUID of the session
 *     responses:
 *       200:
 *         description: Session retrieved successfully
 *       400:
 *         description: Invalid session ID format
 *       404:
 *         description: Session was not found or is not owned by the user
 */
userSessionRoutes.get(
  "/:sessionId",
  authenticate,
  validateSessionIdParam,
  asyncHandler(getSession),
);

/**
 * @swagger
 * /api/sessions/{sessionId}/complete:
 *   post:
 *     summary: Complete an active tracking session
 *     tags: [User Sessions]
 *     security:
 *       - cookieAuth: []
 *     parameters:
 *       - in: path
 *         name: sessionId
 *         required: true
 *         schema:
 *           type: string
 *         description: The CUID of the session to complete
 *     responses:
 *       200:
 *         description: Session was already completed previously (safe retry)
 *       201:
 *         description: Session completed successfully
 *       400:
 *         description: Invalid session ID format
 *       404:
 *         description: Session was not found or is not owned by the user
 *       409:
 *         description: Only an active session can be completed, or session state changed concurrently
 */
userSessionRoutes.post(
  "/:sessionId/complete",
  authenticate,
  validateSessionIdParam,
  asyncHandler(completeSession),
);

// Firmware Session Routes

/**
 * @swagger
 * /api/device/sessions/active:
 *   get:
 *     summary: Get the current active session for the authenticated device
 *     tags: [Firmware Sessions]
 *     security:
 *       - deviceAuth: []
 *     responses:
 *       200:
 *         description: Active session retrieved successfully (returns session metadata and calibration baseline, or null if no active session exists)
 *       401:
 *         description: Device authentication failed
 */
firmwareSessionRoutes.get(
  "/sessions/active",
  authenticateDevice,
  asyncHandler(getActiveDeviceSession),
);

/**
 * @swagger
 * /api/device/sessions/{sessionId}/finalize:
 *   post:
 *     summary: Finalize a finishing session after the device uploads all pending telemetry
 *     tags: [Firmware Sessions]
 *     security:
 *       - deviceAuth: []
 *     parameters:
 *       - in: path
 *         name: sessionId
 *         required: true
 *         schema:
 *           type: string
 *         description: The active session CUID
 *     responses:
 *       200:
 *         description: Session finalized and queued for ML analysis
 *       400:
 *         description: Invalid session ID format
 *       401:
 *         description: Device authentication failed
 *       404:
 *         description: Session was not found
 *       409:
 *         description: Session is not in FINISHING state or does not belong to this device
 */
firmwareSessionRoutes.post(
  "/sessions/:sessionId/finalize",
  authenticateDevice,
  validateSessionIdParam,
  asyncHandler(finalizeDeviceSession),
);

export { userSessionRoutes, firmwareSessionRoutes };
