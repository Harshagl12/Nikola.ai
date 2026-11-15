import docx

doc = docx.Document("NIKOLA_ai_Project_Report_VTU_FINAL.docx")
for i, p in enumerate(doc.paragraphs):
    t = p.text
    t_low = t.lower()
    for phrase in ["96.0%", "24 answers", "hardware-backed", "1.7b", "28 tokens", "tpm"]:
        if phrase in t_low:
            print(f"[P{i}] Matches '{phrase}':\n  {t}\n")

