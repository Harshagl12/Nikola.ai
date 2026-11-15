import docx

def inspect_matches(doc_name):
    print(f"\n====================== {doc_name} ======================")
    doc = docx.Document(doc_name)
    paras = doc.paragraphs
    for i, p in enumerate(paras):
        text = p.text.strip()
        t_low = text.lower()
        if "speech" in t_low or "vision" in t_low or "cloud" in t_low or "recall" in t_low or "accuracy" in t_low:
            # show short snippet
            if any(term in t_low for term in ["speech-to-text", "text-to-speech", "cloud vision", "speech"]):
                print(f"P{i}: {text[:140]}...")

    # Also check tables for metrics
    for t_idx, table in enumerate(doc.tables):
        for r_idx, row in enumerate(table.rows):
            row_txt = " | ".join(c.text.strip() for c in row.cells)
            if any(k in row_txt.lower() for k in ["recall", "faithfulness", "accuracy", "bm25", "hybrid", "test case"]):
                print(f"T{t_idx} R{r_idx}: {row_txt[:140]}...")

inspect_matches("NIKOLA_ai_Project_Report_VTU.docx")
inspect_matches("NIKOLA_ai_Project_Report_VTU_FINAL.docx")

