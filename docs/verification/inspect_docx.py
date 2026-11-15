import docx
from pathlib import Path

for doc_path in ["NIKOLA_ai_Project_Report_VTU.docx", "NIKOLA_ai_Project_Report_VTU_FINAL.docx"]:
    p = Path(doc_path)
    if not p.exists():
        print(f"{doc_path} does not exist.")
        continue
    try:
        doc = docx.Document(doc_path)
        paragraphs = [p.text for p in doc.paragraphs if p.text.strip()]
        tables = doc.tables
        print(f"\n========================================================")
        print(f"{doc_path}: {len(paragraphs)} non-empty paragraphs, {len(tables)} tables")
        print(f"========================================================")
        
        # Check text in paragraphs and tables
        full_text_list = paragraphs.copy()
        for t in tables:
            for row in t.rows:
                for cell in row.cells:
                    if cell.text.strip():
                        full_text_list.append(cell.text.strip())
        full_text = " ".join(full_text_list)
        full_text_lower = full_text.lower()

        keywords = [
            "stt", "tts", "speech-to-text", "text-to-speech",
            "28 tokens", "tpm 2.0", "aes-256-gcm", "pwned",
            "screenshots below must be replaced", "placeholder",
            "whisper", "piper", "ollama", "cloud vision", "vtu",
            "bm25", "hybrid", "recall", "precision", "mrr", "180", "120", "300"
        ]
        for kw in keywords:
            count = full_text_lower.count(kw)
            print(f"  keyword '{kw}': count = {count}")

        # Check for placeholder phrases
        for i, para in enumerate(paragraphs):
            if any(term in para.lower() for term in ["screenshots below must be replaced", "todo", "insert screenshot", "placeholder"]):
                print(f"  [Para {i}] Placeholder detected: {para[:100]}...")

    except Exception as e:
        print(f"{doc_path}: Error: {e}")

