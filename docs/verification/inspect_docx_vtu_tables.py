import docx

doc = docx.Document("NIKOLA_ai_Project_Report_VTU.docx")
tables = doc.tables

print(f"Total tables in NIKOLA_ai_Project_Report_VTU.docx: {len(tables)}")
for idx in [60, 61, 62, 63, 64, 65, 66]:
    if idx < len(tables):
        print(f"\n--- TABLE {idx} ---")
        t = tables[idx]
        for r in t.rows:
            print(" | ".join(c.text.strip().replace("\n", " ") for c in r.cells))

