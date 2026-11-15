import docx

doc = docx.Document("NIKOLA_ai_Project_Report_VTU_FINAL.docx")
for t_idx, t in enumerate(doc.tables):
    for r_idx, r in enumerate(t.rows):
        txt = " | ".join(c.text.strip().replace("\n", " ") for c in r.cells)
        txt_low = txt.lower()
        for phrase in ["96.0%", "24 answers", "hardware-backed", "1.7b", "28 tokens", "tpm"]:
            if phrase in txt_low:
                print(f"[T{t_idx} R{r_idx}] Matches '{phrase}':\n  {txt}\n")

