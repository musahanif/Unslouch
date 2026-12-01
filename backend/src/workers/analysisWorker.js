import { env } from "../config/env.js";
import { disconnectDB } from "../config/db.js";
import { analysisRepository } from "../modules/analyses/analysis.repository.js";
import { analyzeSessionWithMl } from "../modules/analyses/mlClient.js";

const toMlSamples = (rows) => {
  if (rows.length === 0) {
    return [];
  }

  const firstTimestamp = rows[0].batch.started_at.getTime() + rows[0].offset_ms;

  return rows.map((row) => ({
    offsetMs: row.batch.started_at.getTime() + row.offset_ms - firstTimestamp,
    ax: row.ax,
    ay: row.ay,
    az: row.az,
    gx: row.gx,
    gy: row.gy,
    gz: row.gz,
  }));
};

const processOneAnalysis = async () => {
  const job = await analysisRepository.claimNextPending();

  if (!job) {
    return false;
  }

  try {
    const rows = await analysisRepository.getSessionSamples(job.session_id);
    const samples = toMlSamples(rows);

    if (samples.length < 30) {
      throw new Error(
        "Session does not contain enough telemetry samples for ML analysis",
      );
    }

    const result = await analyzeSessionWithMl(samples);

    await analysisRepository.completeAnalysis(job.session_analysis_id, result);

    console.log(`Analysis completed for session ${job.session_id}`);
  } catch (error) {
    console.error(
      `Analysis failed for session ${job.session_id}:`,
      error.message,
    );

    await analysisRepository.failAnalysis(
      job.session_analysis_id,
      error.message || "Unknown analysis error",
    );
  }

  return true;
};

let isStopping = false;

const run = async () => {
  console.log("Unslouch analysis worker started");

  while (!isStopping) {
    const processed = await processOneAnalysis();

    if (!processed) {
      await new Promise((resolve) => {
        setTimeout(resolve, env.ANALYSIS_WORKER_POLL_MS);
      });
    }
  }

  await disconnectDB();
};

const stop = () => {
  isStopping = true;
};

process.on("SIGTERM", stop);
process.on("SIGINT", stop);

void run().catch(async (error) => {
  console.error("Analysis worker crashed:", error);
  await disconnectDB().catch(() => undefined);
  process.exit(1);
});
