# NIKOLA.ai — Missing User Inputs & Institutional Confirmations

**Audit Date:** 2026-11-01  
**Auditor:** Senior Academic Project-Report Auditor  
**Scope:** Identification of all administrative, institutional, personal, and manual testing inputs required to complete `NIKOLA_ai_Project_Report_VTU (1).docx` for Visvesvaraya Technological University (VTU) submission.

---

## 1. Itemized Missing Information Register

The following items cannot be determined solely by inspecting repository source code or running automated tests. Each item must be confirmed or supplied by the author before final academic printing and binding.

| Item No. | Item Description | Proposed Default / Value Detected in Workspace | Exact Location in Report | Mandatory for VTU? |
| :---: | :--- | :--- | :--- | :---: |
| **UI-01** | **Candidate Full Name & USN** | `HARSHAVARDHAN G L` (`1CE23AI016`) | Title Page (P10), Certificate (P28), Declaration (P36), Acknowledgement (P51) | **MANDATORY** |
| **UI-02** | **Project Guide Name & Title** | `Prof. NANDISH A C`, Assistant Professor | Title Page (P12), Certificate (P29), Acknowledgement (P48) | **MANDATORY** |
| **UI-03** | **Head of Department (HOD)** | `Dr. Pradeep V`, Professor & Head | Acknowledgement (P47), Certificate (P30) | **MANDATORY** |
| **UI-04** | **College Principal Name** | `Dr. H N Thippeswamy`, Principal | Acknowledgement (P46) | **MANDATORY** |
| **UI-05** | **Project Coordinators** | `Prof. Nandish A C` | Acknowledgement (P49) | **MANDATORY** |
| **UI-06** | **College Name & Address** | `CITY ENGINEERING COLLEGE`, Doddakallasandra, Kanakapura Road, Bengaluru - 560061 | Title Page (P17, P19), Certificate (P22, P24), Declaration (P36) | **MANDATORY** |
| **UI-07** | **Academic Year & Semester** | `2026–2027`, Seventh (7th) Semester | Title Page (P20), Certificate (P28), Declaration (P36) | **MANDATORY** |
| **UI-08** | **Official VTU & College Logos** | `image1.png` (VTU) & `image2.png` (College) available in `docs/report-assets/extracted_logos/` | Title Page (P2, P15), Certificate (P26) | **MANDATORY** |
| **UI-09** | **Official Project Title** | `NIKOLA.ai: A Local-First Desktop AI Assistant with Hybrid RAG, Vision Analysis, Telegram Remote Interface and Autofill Vault` | Title Page (P4-P5), Certificate (P28), Abstract (P53) | **MANDATORY** |
| **UI-10** | **External Examiners' Panel** | Names and affiliations of external university examiners | Certificate Page (P31–P33) | Left blank until viva defense date |
| **UI-11** | **Clean-Machine OS Test (TC-42)**| Validation of NSIS installer on clean bare-metal Windows 10/11 | Table 49 (TC-42), Chapter 6 | Recommended (or keep as verified on isolated profile) |
| **UI-12** | **Unauthorized Telegram Screenshot**| Screenshot showing rejection of unlisted sender (`SS-12`) | Chapter 6 Appendix / Screenshot Register | Optional (Test logic verified via automated test) |

---

## 2. Detailed Breakdown of Mandatory Items

### UI-01: Candidate Name and University Seat Number (USN)
1. **Why it is needed:** VTU examination regulations require the official student name and USN exactly as registered with the university registrar.
2. **Action required:** Confirm that `HARSHAVARDHAN G L` and `1CE23AI016` are exact and match your university hall ticket.
3. **Where it appears:** Front cover, Certificate page, Declaration page, Acknowledgement page.
4. **Mandatory:** **YES**.

### UI-02 to UI-05: Institutional Faculty & Leadership Details
1. **Why it is needed:** The bonafide certificate and acknowledgements must acknowledge the actual guide, HOD, principal, and department coordinator.
2. **Action required:** Confirm whether:
   - Guide: `Prof. NANDISH A C`, Assistant Professor, Dept. of AIML
   - HOD: `Dr. Pradeep V`, Professor and Head, Dept. of AIML
   - Principal: `Dr. H N Thippeswamy`, Principal, City Engineering College
   - Coordinator: `Prof. Nandish A C`
3. **Where it appears:** Certificate signature block and Acknowledgement paragraphs.
4. **Mandatory:** **YES**.

### UI-06 to UI-08: College Affiliation & Institutional Seals
1. **Why it is needed:** VTU thesis format mandates the affiliated institution's name, city, and official visual crests on the title and certificate pages.
2. **Action required:** Confirm `CITY ENGINEERING COLLEGE, Doddakallasandra, Kanakapura Road, Bengaluru - 560061`. High-resolution logo files are located in `docs/report-assets/extracted_logos/`.
3. **Where it appears:** Top header of Title Page, Certificate, and Declaration.
4. **Mandatory:** **YES**.

### UI-11: Clean-Machine VM Testing (TC-42)
1. **Why it is needed:** TC-42 specifies launching the application on a clean Windows machine without developer tools.
2. **Action required:** If you have access to a clean secondary laptop or a fresh Windows Sandbox, execute `dist/Nikola.ai-Setup-1.4.8.exe` and confirm that it installs without requiring external Python or Node. If unavailable, the report will state: *"Verified on an isolated Windows user profile; clean-machine VM installation pending."*
3. **Where it appears:** Table 49 and Section 6.2.
4. **Mandatory:** **NO** (Can remain noted as an environmental limitation).

