import hmac
import math
import os                                # read settings from environment variables
import sys                               # to tell Python where your code\ folder is
from pathlib import Path
from typing import Literal               # "only these exact values are allowed"

import joblib                            # load model.joblib
import pandas as pd
from fastapi import Depends, FastAPI, Header, HTTPException
from pydantic import BaseModel, Field, field_validator, model_validator

ROOT = Path(__file__).resolve().parent.parent   # ml/ (service/ -> up one level)
sys.path.append(str(ROOT / "code"))             # lets us import training feature code
from features import window_features            # SAME feature code as training
from windowing import WINDOW_MS, STEP_MS, MIN_SAMPLES, SIGNAL_COLS

MODEL_PATH = Path(os.getenv("MODEL_PATH", ROOT / "output" / "model.joblib"))
MODEL_VERSION = os.getenv("MODEL_VERSION", "et-v1")
ML_SERVICE_TOKEN = os.getenv("ML_SERVICE_TOKEN", "unslouch-dev-ml-token")
G = 9.80665                              # 1 g in m/s², to convert if the backend sends g

LABEL_INFO = {
    "sit_upright": {"activity": "SITTING", "is_unfavorable": False},
    "sit_slouch": {"activity": "SITTING", "is_unfavorable": True},
    "bend": {"activity": "BENDING", "is_unfavorable": False},
}

R2_BUCKET = os.getenv("R2_BUCKET")
if R2_BUCKET:
    import boto3
    s3 = boto3.client(
        "s3",
        endpoint_url=os.environ["R2_ENDPOINT"],
        aws_access_key_id=os.environ["R2_ACCESS_KEY_ID"],
        aws_secret_access_key=os.environ["R2_SECRET_ACCESS_KEY"],
        region_name="auto",
    )
    MODEL_PATH.parent.mkdir(parents=True, exist_ok=True)
    s3.download_file(R2_BUCKET, os.getenv("R2_MODEL_KEY", "model.joblib"), str(MODEL_PATH))
    print(f"Downloaded model from R2 bucket '{R2_BUCKET}'", flush=True)

bundle = joblib.load(MODEL_PATH)
model = bundle["model"]
FEATURES = bundle["features"]

app = FastAPI(title="Unslouch ML service", version=MODEL_VERSION)


def verify_ml_token(
    authorization: str | None = Header(default=None),
    x_ml_token: str | None = Header(default=None),
) -> None:
    if not ML_SERVICE_TOKEN:
        return

    candidate = ""
    if authorization and authorization.startswith("Bearer "):
        candidate = authorization[7:].strip()
    elif x_ml_token:
        candidate = x_ml_token.strip()

    if not candidate or not hmac.compare_digest(candidate, ML_SERVICE_TOKEN):
        raise HTTPException(
            status_code=401,
            detail="Unauthorized: missing or invalid ML service token",
        )


class Sample(BaseModel):
    offsetMs: int = Field(ge=0)
    ax: float
    ay: float
    az: float
    gx: float
    gy: float
    gz: float

    @field_validator("ax", "ay", "az", "gx", "gy", "gz")
    @classmethod
    def check_finite(cls, value: float) -> float:
        if not math.isfinite(value):
            raise ValueError("Sensor reading must be a finite number (NaN/Inf not allowed)")
        return value


def _validate_sample_ranges(samples: list[Sample], accel_unit: str) -> None:
    max_accel = 20.0 if accel_unit == "g" else 200.0
    max_gyro = 2500.0

    for idx, sample in enumerate(samples):
        for axis in ("ax", "ay", "az"):
            val = getattr(sample, axis)
            if abs(val) > max_accel:
                raise ValueError(
                    f"samples.{idx}.{axis}: value {val} exceeds valid accelerometer range (±{max_accel} {accel_unit})"
                )
        for axis in ("gx", "gy", "gz"):
            val = getattr(sample, axis)
            if abs(val) > max_gyro:
                raise ValueError(
                    f"samples.{idx}.{axis}: value {val} exceeds valid gyroscope range (±{max_gyro} deg/s)"
                )


class WindowRequest(BaseModel):
    accelUnit: Literal["m/s2", "g"] = "g"
    samples: list[Sample] = Field(min_length=MIN_SAMPLES, max_length=200)

    @model_validator(mode="after")
    def validate_ranges(self) -> "WindowRequest":
        _validate_sample_ranges(self.samples, self.accelUnit)
        return self


class SessionRequest(BaseModel):
    accelUnit: Literal["m/s2", "g"] = "g"
    samples: list[Sample] = Field(min_length=MIN_SAMPLES, max_length=200_000)

    @model_validator(mode="after")
    def validate_ranges(self) -> "SessionRequest":
        _validate_sample_ranges(self.samples, self.accelUnit)
        return self


def to_frame(samples: list[Sample], unit: str) -> pd.DataFrame:
    df = pd.DataFrame([s.model_dump() for s in samples]).sort_values("offsetMs").reset_index(drop=True)
    if unit == "g":
        df[["ax", "ay", "az"]] *= G
    return df


def classify(window: pd.DataFrame) -> dict:
    feats = pd.DataFrame([window_features(window[SIGNAL_COLS])])[FEATURES]
    probs = model.predict_proba(feats)[0]
    best = probs.argmax()
    label = model.classes_[best]
    return {"label": label, **LABEL_INFO[label], "confidence": round(float(probs[best]), 3)}


@app.get("/health")
def health():
    return {"status": "ok", "modelVersion": MODEL_VERSION, "classes": list(model.classes_)}


@app.post("/predict", dependencies=[Depends(verify_ml_token)])
def predict(req: WindowRequest):
    df = to_frame(req.samples, req.accelUnit)
    span = df["offsetMs"].iloc[-1] - df["offsetMs"].iloc[0]
    if span > WINDOW_MS * 1.5:
        raise HTTPException(422, "Send one ~2 s window here; use /analyze-session for longer data")
    return {"modelVersion": MODEL_VERSION, **classify(df)}


@app.post("/analyze-session", dependencies=[Depends(verify_ml_token)])
def analyze_session(req: SessionRequest):
    df = to_frame(req.samples, req.accelUnit)
    t = df["offsetMs"].values
    windows = []
    start = t[0]
    while start + WINDOW_MS <= t[-1]:
        w = df[(t >= start) & (t < start + WINDOW_MS)]
        if len(w) >= MIN_SAMPLES:
            windows.append({"startMs": int(start), **classify(w)})
        start += STEP_MS
    if not windows:
        raise HTTPException(422, "Not enough data for a single 2 s window")
    share = pd.Series([w["label"] for w in windows]).value_counts(normalize=True) * 100
    return {
        "modelVersion": MODEL_VERSION,
        "windowCount": len(windows),
        "percentByLabel": share.round(1).to_dict(),
        "slouchPercent": round(float(share.get("sit_slouch", 0.0)), 1),
        "windows": windows,
    }
