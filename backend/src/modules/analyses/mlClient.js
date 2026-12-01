import { env } from "../../config/env.js";
import { AppError } from "../../utils/AppError.js";

export const analyzeSessionWithMl = async (samples) => {
  const controller = new AbortController();

  const timeout = setTimeout(() => {
    controller.abort();
  }, env.ML_SERVICE_TIMEOUT_MS);

  try {
    const response = await fetch(
      `${env.ML_SERVICE_URL}/analyze-session`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${env.ML_SERVICE_TOKEN}`,
          "X-ML-Token": env.ML_SERVICE_TOKEN,
        },
        signal: controller.signal,
        body: JSON.stringify({
          accelUnit: "g",
          samples,
        }),
      },
    );

    const payload = await response.json().catch(() => null);

    if (!response.ok) {
      throw new AppError(
        payload?.detail || "ML analysis service rejected the session data",
        502,
      );
    }

    if (
      !payload ||
      typeof payload.modelVersion !== "string" ||
      !Number.isInteger(payload.windowCount) ||
      typeof payload.slouchPercent !== "number" ||
      !payload.percentByLabel ||
      !Array.isArray(payload.windows)
    ) {
      throw new AppError(
        "ML analysis service returned an invalid response",
        502,
      );
    }

    return payload;
  } catch (error) {
    if (error instanceof AppError) {
      throw error;
    }

    if (error.name === "AbortError") {
      throw new AppError("ML analysis service timed out", 504);
    }

    throw new AppError(
      "ML analysis service is unavailable",
      503,
    );
  } finally {
    clearTimeout(timeout);
  }
};