export type ScoliosisType = "THORACIC" | "LUMBAR" | "S_CURVE";

export type User = {
  user_id: string;
  name: string;
  email: string;
  email_verified_at: string | null;
  scoliosis_type: ScoliosisType | null;
  target_daily_exercise_min: number | null;
  posture_alert_threshold_sec: number | null;
  exercise_guidance_restricted: boolean;
  created_at: string;
  updated_at: string;
};

export type PairedDevice = {
  device_id: string;
  serial_number: string;
  mac_address: string | null;
  device_model: string | null;
  firmware_version: string | null;
  is_active: boolean;
  paired_at: string | null;
  battery_level: number | null;
  last_seen_at: string | null;
  last_synced_at: string | null;
  created_at: string;
  updated_at: string;
};

export type DeviceCredential = {
  deviceId: string;
  secret: string;
  authorization: string;
  expiresAt?: string;
};

export type Calibration = {
  calibration_id: string;
  device_id: string;
  baseline_pitch: number;
  baseline_roll: number;
  sample_count: number | null;
  sampling_rate_hz: number | null;
  pitch_std_dev: number | null;
  roll_std_dev: number | null;
  algorithm_version: string | null;
  captured_at: string | null;
  is_active: boolean;
  calibrated_at: string;
};

export type CalibrationCommand = {
  command_id: string;
  device_id: string;
  status: "PENDING" | "PROCESSING" | "COMPLETED" | "EXPIRED" | "CANCELLED";
  required_pose: string;
  sample_count: number;
  sampling_rate_hz: number;
  requested_at: string;
  expires_at: string;
  last_delivered_at: string | null;
  delivery_count: number;
  completed_at: string | null;
};

export type SessionStatus =
  | "ACTIVE"
  | "FINISHING"
  | "PROCESSING"
  | "COMPLETED"
  | "FAILED";

export type Session = {
  session_id: string;
  user_id: string;
  device_id: string;
  calibration_id: string | null;
  start_time: string | null;
  end_time: string | null;
  total_good_posture_sec: number | null;
  total_slouch_sec: number | null;
  status: SessionStatus | null;
  telemetry_revision: number;
  calibration?: {
    calibration_id: string;
    baseline_pitch: number;
    baseline_roll: number;
    algorithm_version: string | null;
    calibrated_at: string;
  } | null;
};

export type SessionAnalysisWindow = {
  session_analysis_window_id: string;
  start_offset_ms: number;
  label: string;
  activity: "SITTING" | "STANDING" | "WALKING" | "BENDING";
  is_unfavorable: boolean;
  confidence: number;
};

export type SessionAnalysis = {
  session_analysis_id: string;
  session_id: string;
  status: "PENDING" | "PROCESSING" | "COMPLETED" | "FAILED";
  model_version: string | null;
  window_count: number | null;
  slouch_percent: number | null;
  percent_by_label: Record<string, number> | null;
  attempt_count: number;
  processing_started_at: string | null;
  completed_at: string | null;
  error_message: string | null;
  windows: SessionAnalysisWindow[];
};

export type DifficultyLevel = "BEGINNER" | "INTERMEDIATE" | "ADVANCED";

export type Exercise = {
  exercise_id: string;
  code: string;
  title: string;
  description: string | null;
  target_area: string | null;
  difficulty_level: DifficultyLevel | null;
  duration_sec: number | null;
  instructions: string | null;
  safety_note: string | null;
  image_url: string | null;
};

export type ExerciseLog = {
  log_id: string;
  completed_at: string;
  duration_performed_sec: number | null;
  is_completed: boolean;
};

export type ExerciseRecommendation = {
  recommendation_id: string;
  user_id: string;
  exercise_id: string;
  session_id: string;
  reason_pattern: string | null;
  created_at: string;
  exercise: Exercise;
  exercise_logs: ExerciseLog[];
};

export type Alert = {
  alert_id: string;
  session_id: string;
  user_id: string;
  triggered_at: string | null;
  trigger_reason: string | null;
  slouch_duration_sec: number | null;
  dismissed_or_corrected: boolean | null;
};

export type PostureStatusValue = "NEUTRAL" | "UNFAVORABLE" | "UNKNOWN";

export type LivePostureStatusEvent = {
  type: "posture_status";
  deviceId: string;
  sessionId: string | null;
  calibrationId: string | null;
  status: PostureStatusValue;
  pitchDeviation: number | null;
  rollDeviation: number | null;
  observedAt: string;
};

export type LivePostureAlertEvent = {
  type: "posture_alert";
  alertId: string;
  sessionId: string;
  deviceId: string;
  reason: string;
  slouchDurationSec: number;
  triggeredAt: string;
};
