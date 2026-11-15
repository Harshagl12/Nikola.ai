import os
import shutil
from pathlib import Path

evidence_dir = Path("docs/evidence")
screenshots_dst = evidence_dir / "screenshots"
logs_dst = evidence_dir / "logs"

screenshots_dst.mkdir(parents=True, exist_ok=True)
logs_dst.mkdir(parents=True, exist_ok=True)

# Copy screenshots
screenshots_src = Path("docs/report-assets/screenshots")
if screenshots_src.exists():
    for f in screenshots_src.glob("*.png"):
        shutil.copy2(f, screenshots_dst / f.name)
    print(f"Copied {len(list(screenshots_dst.glob('*.png')))} screenshots to {screenshots_dst}")

# Copy logs
logs_src = Path("docs/verification/logs")
if logs_src.exists():
    for f in logs_src.glob("*.*"):
        shutil.copy2(f, logs_dst / f.name)
    print(f"Copied {len(list(logs_dst.glob('*.*')))} logs to {logs_dst}")

