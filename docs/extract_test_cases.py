import docx
import csv

doc = docx.Document("docs/NIKOLA_ai_Project_Report_VTU_user_supplied.docx")

# Tables 47, 48, 49 contain TC-01 to TC-42
# Tables 51, 52 contain RAG-01 to RAG-27

system_tests = []
for t_idx in [47, 48, 49]:
    t = doc.tables[t_idx]
    for r in t.rows[1:]:
        cells = [c.text.strip().replace("\n", " ") for c in r.cells]
        if cells[0].startswith("TC-"):
            system_tests.append({
                "id": cells[0],
                "module": cells[1],
                "case": cells[2],
                "expected": cells[3],
                "result_doc": cells[4] if len(cells) > 4 else ""
            })

rag_tests = []
for t_idx in [51, 52]:
    t = doc.tables[t_idx]
    for r in t.rows[1:]:
        cells = [c.text.strip().replace("\n", " ") for c in r.cells]
        if cells[0].startswith("RAG-"):
            rag_tests.append({
                "id": cells[0],
                "area": cells[1],
                "test": cells[2],
                "why": cells[3] if len(cells) > 3 else "",
                "criterion": cells[4] if len(cells) > 4 else "",
                "result_doc": cells[5] if len(cells) > 5 else ""
            })

print(f"Discovered {len(system_tests)} system test cases (TC-01..42)")
print(f"Discovered {len(rag_tests)} RAG test cases (RAG-01..27)")

