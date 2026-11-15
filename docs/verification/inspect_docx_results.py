import docx

doc = docx.Document("NIKOLA_ai_Project_Report_VTU_FINAL.docx")
tables = doc.tables

print(f"Total tables: {len(tables)}")
for idx in [60, 61, 62, 63, 64, 65, 66]:
    if idx < len(tables):
        print(f"\n--- TABLE {idx} ---")
        t = tables[idx]
        for r in t.rows:
            print(" | ".join(c.text.strip().replace("\n", " ") for c in r.cells))

# Let's search paragraphs for "24 answers" or "96.0%"
for i, p in enumerate(doc.paragraphs):
    if "96.0%" in p.text or "faithfulness" in p.text.lower() or "tpm" in p.text.lower() or "aes-256" in p.text.lower():
        print(f"\n[P{i}] {p.text}")

