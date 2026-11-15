import shutil
from pathlib import Path

dst_ss = Path("report-assets/screenshots")
dst_ss.mkdir(parents=True, exist_ok=True)

src_ss = Path("docs/evidence/screenshots")
for f in src_ss.glob("*.png"):
    shutil.copy2(f, dst_ss / f.name)

# Copy diagram generator source
shutil.copy2("generate_report_diagrams.py", "report-assets/diagram-source/generate_report_diagrams.py")
print(f"Copied {len(list(dst_ss.glob('*.png')))} screenshots to report-assets/screenshots")

