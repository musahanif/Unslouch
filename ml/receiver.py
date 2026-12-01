# Wireless recorder for collect.ino:
#   1. Calibrates upright sensor orientation (NOT recorded)
#   2. Waits 5 s for you to get into position (setup batch discarded)
#   3. Records 60 s of clean labeled samples in ml/data/*.csv
import csv
import math
import os
import socket
import statistics
import time
from datetime import datetime
from http.server import BaseHTTPRequestHandler, HTTPServer

PORT = 5000                      # must match SERVER_URL in collect.ino
DURATION = 60                    # seconds of device time to record
COUNTDOWN_SEC = 5                # seconds to get into position before recording
CALIB_MAX_STD_DEV_DEG = 3.0      # stability limit during upright calibration
HEADER = ["t_ms", "ax", "ay", "az", "gx", "gy", "gz", "pitch", "roll", "label", "person"]


def get_local_ip():
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
            s.connect(("8.8.8.8", 80))
            return s.getsockname()[0]
    except OSError:
        return socket.gethostbyname(socket.gethostname())


def parse_batch(body):
    parsed = []
    for line in body.strip().splitlines():
        parts = line.split(",")
        if len(parts) != 9:
            continue
        try:
            values = [float(p) for p in parts]
        except ValueError:
            continue
        parsed.append([int(values[0])] + values[1:])
    return parsed


def batch_orientation_stats(batch):
    fwd_angles = [math.degrees(math.atan2(-r[3], r[1])) for r in batch]
    side_angles = [math.degrees(math.atan2(r[2], r[1])) for r in batch]
    ax_mean = statistics.mean(r[1] for r in batch)
    fwd_mean = statistics.mean(fwd_angles)
    side_mean = statistics.mean(side_angles)
    fwd_sd = statistics.stdev(fwd_angles) if len(fwd_angles) > 1 else 0.0
    side_sd = statistics.stdev(side_angles) if len(side_angles) > 1 else 0.0
    return ax_mean, fwd_mean, side_mean, fwd_sd, side_sd


def main():
    label = input("Label (sit_upright / sit_slouch / bend): ").strip()
    person = input("Person (e.g. aurel): ").strip()

    state = {
        "phase": "calibrate",   # calibrate -> countdown -> record -> done
        "countdown_end": 0.0,
        "t0": None,
        "rows": [],
    }

    class Handler(BaseHTTPRequestHandler):
        def do_POST(self):
            length = int(self.headers.get("Content-Length", "0"))
            body = self.rfile.read(length).decode(errors="ignore")
            self.send_response(200)
            self.end_headers()

            batch = parse_batch(body)
            if not batch:
                return

            phase = state["phase"]

            if phase == "calibrate":
                ax_mean, fwd_mean, side_mean, fwd_sd, side_sd = batch_orientation_stats(batch)
                print(
                    f"  [Calibrating - NOT recorded] "
                    f"fwd={fwd_mean:+.1f}° (sd={fwd_sd:.2f}°), "
                    f"side={side_mean:+.1f}° (sd={side_sd:.2f}°), ax={ax_mean:+.2f}"
                )

                if ax_mean <= 0 or abs(fwd_mean) > 90 or abs(side_mean) > 90:
                    print("  ! Sensor appears upside-down (ax <= 0). Flip MPU6050 so +X points UP.")
                    return

                if fwd_sd > CALIB_MAX_STD_DEV_DEG or side_sd > CALIB_MAX_STD_DEV_DEG:
                    print(f"  ! Too much movement (sd > {CALIB_MAX_STD_DEV_DEG:.1f}°). Stand upright and hold still...")
                    return

                if abs(fwd_mean) > 15 or abs(side_mean) > 15:
                    print("  ! Note: Upright tilt is >15°. Adjust mount closer to 0° if possible (continuing check).")

                print(
                    f"\nCalibration OK! Upright anchor: fwd={fwd_mean:+.1f}°, side={side_mean:+.1f}° (not recorded)."
                )
                print(f"Get into position for '{label}'! Recording begins after {COUNTDOWN_SEC} s countdown...\n")
                state["phase"] = "countdown"
                state["countdown_end"] = time.monotonic() + COUNTDOWN_SEC
                return

            if phase == "countdown":
                # Discard any batch captured while getting into position; once the
                # countdown has elapsed, the *next* batch starts clean recording.
                if time.monotonic() >= state["countdown_end"]:
                    state["phase"] = "record"
                    print("Setup batch discarded. RECORDING NOW...")
                return

            if phase == "record":
                for row in batch:
                    t = row[0]
                    if state["t0"] is None:
                        state["t0"] = t
                    if t - state["t0"] >= DURATION * 1000:
                        state["phase"] = "done"
                        return
                    state["rows"].append(row + [label, person])

                elapsed = (state["rows"][-1][0] - state["t0"]) / 1000 if state["rows"] else 0
                print(f"  {len(state['rows'])} readings ({elapsed:.0f} / {DURATION} s)")

        def log_message(self, *args):
            pass

    ip = get_local_ip()
    print(f"Receiver on http://{ip}:{PORT}/ingest  (put this URL in collect.ino's SERVER_URL)")
    print("Step 1: Stand/sit UPRIGHT and STILL to verify orientation (NOT recorded).")

    server = HTTPServer(("0.0.0.0", PORT), Handler)
    server.timeout = 0.25
    last_printed_sec = None

    while state["phase"] != "done":
        server.handle_request()
        if state["phase"] == "countdown":
            remaining = math.ceil(state["countdown_end"] - time.monotonic())
            if remaining > 0 and remaining != last_printed_sec:
                last_printed_sec = remaining
                print(f"  Get into position... {remaining}")
            elif remaining <= 0 and last_printed_sec != 0:
                last_printed_sec = 0
                print("  Finishing setup batch, hold your target pose...")

    rows = state["rows"]
    os.makedirs("data", exist_ok=True)
    filename = f"data/{person}_{label}_{datetime.now().strftime('%Y%m%d_%H%M%S')}.csv"
    with open(filename, "w", newline="") as f:
        writer = csv.writer(f)
        writer.writerow(HEADER)
        writer.writerows(rows)

    print(f"\nSaved {len(rows)} rows to {filename}")
    print(f"Average rate: {len(rows) / DURATION:.1f} Hz (expect about 19-20)")
    if rows:
        ax_m, fwd_m, side_m, _, _ = batch_orientation_stats(rows)
        print(f"Recorded stats: ax_mean={ax_m:+.2f}, fwd_mean={fwd_m:+.1f}°, side_mean={side_m:+.1f}°")


if __name__ == "__main__":
    main()
