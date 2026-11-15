import docx

doc1 = docx.Document("NIKOLA_ai_Project_Report_VTU.docx")
doc2 = docx.Document("NIKOLA_ai_Project_Report_VTU_FINAL.docx")

p1_texts = [p.text for p in doc1.paragraphs]
p2_texts = [p.text for p in doc2.paragraphs]

print(f"Doc1 (VTU.docx) paragraphs: {len(p1_texts)}")
print(f"Doc2 (VTU_FINAL.docx) paragraphs: {len(p2_texts)}")

diffs = 0
for idx, (t1, t2) in enumerate(zip(p1_texts, p2_texts)):
    if t1 != t2:
        diffs += 1
        if diffs <= 10:
            print(f"Diff at P{idx}:")
            print(f"  Doc1: {t1[:100]}")
            print(f"  Doc2: {t2[:100]}")
print(f"Total paragraph differences in first min(len): {diffs}")

