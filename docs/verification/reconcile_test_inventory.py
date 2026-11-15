import csv
from pathlib import Path

csv_path = Path("docs/verification/TEST_INVENTORY.csv")
with open(csv_path, "r", encoding="utf-8") as f:
    reader = csv.DictReader(f)
    rows = list(reader)

print(f"Total rows in TEST_INVENTORY.csv: {len(rows)}")

py_rows = [r for r in rows if r["Test Suite"].startswith("Python")]
node_rows = [r for r in rows if r["Test Suite"].startswith("Node")]

print(f"Python rows: {len(py_rows)}")
print(f"Node rows: {len(node_rows)}")

# Check duplicate Test IDs
ids = [r["Test ID"] for r in rows]
print(f"Unique Test IDs: {len(set(ids))}")

# Check source files
py_files = set(r["Source File"] for r in py_rows)
print(f"Unique Python source files: {len(py_files)}")
for pf in sorted(py_files):
    count = sum(1 for r in py_rows if r["Source File"] == pf)
    print(f"  {pf}: {count} tests")

node_files = set(r["Source File"] for r in node_rows)
print(f"Unique Node source files: {len(node_files)}")
for nf in sorted(node_files):
    count = sum(1 for r in node_rows if r["Source File"] == nf)
    print(f"  {nf}: {count} tests")

# Check execution status
py_live_pass = sum(1 for r in py_rows if r["Live Execution Status"] == "PASS")
py_sb_pass = sum(1 for r in py_rows if r["Sandboxed Container Status"] == "PASS")
node_live_pass = sum(1 for r in node_rows if r["Live Execution Status"] == "PASS")
node_sb_pass = sum(1 for r in node_rows if r["Sandboxed Container Status"] == "PASS")
node_sb_fail = sum(1 for r in node_rows if r["Sandboxed Container Status"] == "FAIL")

print(f"Python Live Pass: {py_live_pass} / {len(py_rows)}")
print(f"Python Sandbox Pass: {py_sb_pass} / {len(py_rows)}")
print(f"Node Live Pass: {node_live_pass} / {len(node_rows)}")
print(f"Node Sandbox Pass: {node_sb_pass} / {len(node_rows)} (Fails: {node_sb_fail})")
