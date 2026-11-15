import docx

for doc_path in ["NIKOLA_ai_Project_Report_VTU.docx", "NIKOLA_ai_Project_Report_VTU_FINAL.docx"]:
    doc = docx.Document(doc_path)
    rels = doc.part.rels
    images = [rel.target_ref for rel in rels.values() if "image" in rel.target_ref]
    print(f"{doc_path}: contains {len(images)} embedded images.")

