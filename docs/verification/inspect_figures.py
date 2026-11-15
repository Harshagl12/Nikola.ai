import docx

doc = docx.Document("NIKOLA_ai_Project_Report_VTU_FINAL.docx")
for i, p in enumerate(doc.paragraphs):
    if "figure" in p.text.lower() or "fig." in p.text.lower():
        print(f"P{i}: {p.text}")

