import { Router } from "express";
import { z } from "zod";
import { authenticate } from "../../middlewares/authMiddleware.js";
import { asyncHandler } from "../../utils/asyncHandler.js";
import { sendSuccess } from "../../utils/apiResponse.js";
import { AppError } from "../../utils/AppError.js";
import { alertService } from "./alert.service.js";

const alertRoutes = Router();
const idSchema = z.object({ alertId: z.string().cuid("Alert ID is invalid") }).strict();

export const getSessionAlerts = async (req, res) => {
  const alerts = await alertService.listForOwnedSession(
    req.validatedParams.sessionId,
    req.user.user_id,
  );
  return sendSuccess(res, {
    message: "Session alerts retrieved successfully",
    data: { alerts },
  });
};

/**
 * @swagger
 * tags:
 *   - name: Alerts
 *     description: Live posture alert history and dismissal
 */

/**
 * @swagger
 * /api/alerts/{alertId}/dismiss:
 *   patch:
 *     summary: Dismiss or mark a posture alert as corrected
 *     tags: [Alerts]
 *     security:
 *       - cookieAuth: []
 *     parameters:
 *       - in: path
 *         name: alertId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Alert dismissed
 *       400:
 *         description: Alert ID is invalid
 *       401:
 *         description: Authentication required
 *       404:
 *         description: Alert was not found
 */
alertRoutes.patch(
  "/:alertId/dismiss",
  authenticate,
  asyncHandler(async (req, res) => {
    const parsed = idSchema.safeParse(req.params);
    if (!parsed.success) {
      throw new AppError("Alert ID is invalid", 400);
    }
    const alert = await alertService.dismissOwnedAlert(
      parsed.data.alertId,
      req.user.user_id,
    );
    return sendSuccess(res, {
      message: "Alert dismissed",
      data: { alert },
    });
  }),
);

export { alertRoutes };