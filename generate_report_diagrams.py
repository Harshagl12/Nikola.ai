import os
import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt
import matplotlib.patches as patches
from pathlib import Path

# Create output folders
diagrams_dir = Path("report-assets/diagrams")
diagrams_dir.mkdir(parents=True, exist_ok=True)
sources_dir = Path("report-assets/diagram-source")
sources_dir.mkdir(parents=True, exist_ok=True)

# Styling palette
NAVY = "#0F172A"       # Headers / Primary boundary
DARK_BLUE = "#1E293B"  # Primary boxes
SLATE = "#334155"      # Secondary boxes
CYAN = "#0284C7"       # Accents / Communication
EMERALD = "#059669"    # Storage / DB
AMBER = "#D97706"      # AI / Runtime
LIGHT_BG = "#F8FAFC"   # Background
BOX_BG = "#FFFFFF"     # Box background
BORDER = "#94A3B8"     # Border grey
TEXT_COLOR = "#0F172A" # Dark text

def setup_canvas(width=10, height=6.5):
    fig, ax = plt.subplots(figsize=(width, height), dpi=300)
    fig.patch.set_facecolor(LIGHT_BG)
    ax.set_facecolor(LIGHT_BG)
    ax.set_xlim(0, 100)
    ax.set_ylim(0, 100)
    ax.axis('off')
    return fig, ax

def draw_box(ax, x, y, w, h, title, subtitle="", bg=BOX_BG, edge=BORDER, lw=1.5, title_color=NAVY, sub_color=SLATE, rx=2):
    rect = patches.FancyBboxPatch((x, y), w, h, boxstyle=f"round,pad=0.5,rounding_size={rx}",
                                  facecolor=bg, edgecolor=edge, linewidth=lw, zorder=2)
    ax.add_patch(rect)
    if subtitle:
        ax.text(x + w/2, y + h*0.62, title, ha='center', va='center', fontsize=9.5, fontweight='bold', color=title_color, zorder=3)
        ax.text(x + w/2, y + h*0.32, subtitle, ha='center', va='center', fontsize=7.5, color=sub_color, zorder=3)
    else:
        ax.text(x + w/2, y + h*0.5, title, ha='center', va='center', fontsize=9, fontweight='bold', color=title_color, zorder=3)

def draw_group(ax, x, y, w, h, label, edge=DARK_BLUE, bg="#F1F5F9"):
    rect = patches.FancyBboxPatch((x, y), w, h, boxstyle="round,pad=1,rounding_size=3",
                                  facecolor=bg, edgecolor=edge, linewidth=1.5, linestyle="--", zorder=1)
    ax.add_patch(rect)
    ax.text(x + 2, y + h - 3, label, ha='left', va='top', fontsize=8.5, fontweight='bold', color=edge, zorder=3)

def draw_arrow(ax, x1, y1, x2, y2, label="", color=CYAN, lw=1.5, rad=0.0):
    connectionstyle = f"arc3,rad={rad}" if rad != 0.0 else "arc3"
    ax.annotate("", xy=(x2, y2), xytext=(x1, y1),
                arrowprops=dict(arrowstyle="-|>", color=color, lw=lw, shrinkA=3, shrinkB=3, connectionstyle=connectionstyle),
                zorder=4)
    if label:
        mx, my = (x1 + x2)/2, (y1 + y2)/2
        ax.text(mx, my + 1.5, label, ha='center', va='bottom', fontsize=7, fontweight='semibold', color=SLATE,
                bbox=dict(boxstyle="round,pad=0.2", facecolor=LIGHT_BG, edgecolor="none", alpha=0.9), zorder=5)

# =========================================================================
# FIGURE 1: Overall NIKOLA.ai System Architecture
# =========================================================================
def make_fig1():
    fig, ax = setup_canvas(10, 6.5)
    ax.text(50, 96, "FIGURE 1: NIKOLA.ai Overall System Architecture", ha='center', fontsize=12, fontweight='bold', color=NAVY)
    
    # Layer 1: Renderer
    draw_group(ax, 5, 70, 90, 22, "LAYER 1: PRESENTATION & UI (SANDBOXED CHROMIUM)", DARK_BLUE)
    draw_box(ax, 7, 73, 20, 14, "Local AI Chat", "Streaming Qwen UI", "#E0F2FE", CYAN)
    draw_box(ax, 29, 73, 20, 14, "Knowledge Base", "Hybrid RAG & Uploads", "#E0F2FE", CYAN)
    draw_box(ax, 51, 73, 20, 14, "Screen Snipping", "Visual Area Selection", "#E0F2FE", CYAN)
    draw_box(ax, 73, 73, 20, 14, "Auto Vault UI", "Masked Credential View", "#E0F2FE", CYAN)

    # Layer 2: Main Process & Services
    draw_group(ax, 5, 36, 90, 28, "LAYER 2: APPLICATION CONTROL & ORCHESTRATION (ELECTRON MAIN / NODE.JS)", NAVY)
    draw_box(ax, 7, 39, 18, 20, "Preload & IPC", "contextBridge Whitelist", BOX_BG, BORDER)
    draw_box(ax, 27, 39, 21, 20, "RAG Orchestrator", "Lock & Generation Loop", "#FEF3C7", AMBER)
    draw_box(ax, 50, 39, 20, 20, "Auto Vault Core", "safeStorage / DPAPI", "#DCFCE7", EMERALD)
    draw_box(ax, 72, 39, 21, 20, "Telegram Adapter", "HTTPS Polling & Allowlist", BOX_BG, BORDER)

    # Layer 3: Backends & AI Runtime
    draw_group(ax, 5, 4, 90, 26, "LAYER 3: LOCAL PROCESSING, RUNTIME & PERSISTENCE", SLATE)
    draw_box(ax, 7, 7, 26, 19, "Python RAG Bridge", "stdio JSON-Lines Worker\nFTS5 BM25 + ONNX Embeddings", "#FEF3C7", AMBER)
    draw_box(ax, 36, 7, 28, 19, "llama-server.exe", "127.0.0.1 Loopback (Random Port)\nQwen3-VL 4B + mmproj Q8_0", "#FEF3C7", AMBER)
    draw_box(ax, 67, 7, 26, 19, "Local Persistence", "SQLite (rag.db & vault.db)\nEncrypted DPAPI Blobs", "#DCFCE7", EMERALD)

    # Connecting arrows
    draw_arrow(ax, 17, 73, 17, 59, "IPC Invoke", CYAN)
    draw_arrow(ax, 39, 73, 39, 59, "rag:ask / index", CYAN)
    draw_arrow(ax, 61, 73, 61, 59, "desktopCapture", CYAN)
    draw_arrow(ax, 83, 73, 83, 59, "vault:copy", CYAN)

    draw_arrow(ax, 37, 39, 20, 26, "stdio JSON-lines", AMBER)
    draw_arrow(ax, 40, 39, 45, 26, "HTTP /chat/completions", AMBER)
    draw_arrow(ax, 60, 39, 80, 26, "Encrypted Disk I/O", EMERALD)
    draw_arrow(ax, 20, 7, 75, 7, "SQLite FTS5 & Vectors", EMERALD, rad=-0.15)

    plt.tight_layout()
    plt.savefig(diagrams_dir / "figure_01_overall_architecture.png", dpi=300)
    plt.close()

# =========================================================================
# FIGURE 2: Electron Application Architecture
# =========================================================================
def make_fig2():
    fig, ax = setup_canvas(10, 6.5)
    ax.text(50, 96, "FIGURE 2: Electron Multi-Process & Security Isolation Architecture", ha='center', fontsize=12, fontweight='bold', color=NAVY)

    # Renderer box
    draw_group(ax, 5, 55, 42, 36, "UNPRIVILEGED RENDERER (CHROMIUM)", CYAN)
    draw_box(ax, 7, 68, 38, 12, "DOM & Application Views", "HTML5 / Vanilla ES6 / CSS3", "#E0F2FE", CYAN)
    draw_box(ax, 7, 57, 38, 9, "Window Object", "window.api.* (Only)", BOX_BG, BORDER)

    # Preload boundary
    draw_box(ax, 51, 55, 44, 36, "PRELOAD SECURITY BRIDGE (src/main/preload.js)", "contextBridge.exposeInMainWorld('api', ...)\n\n• Strict IPC Channel Whitelisting\n• No Direct Node.js Primitives Exposed\n• Zero 'require' in DOM Context\n• Sanitized Parameter Passing", "#FEF3C7", AMBER, rx=3)

    # Main Process box
    draw_group(ax, 5, 5, 90, 44, "PRIVILEGED MAIN PROCESS (NODE.JS COMMONJS)", DARK_BLUE)
    draw_box(ax, 7, 23, 27, 22, "Window & LifeCycle Manager", "BrowserWindow (sandbox:true)\ncontextIsolation: true\nnodeIntegration: false", BOX_BG, BORDER)
    draw_box(ax, 38, 23, 26, 22, "IPC Router & Dispatcher", "ipcMain.handle / on\nInput Validation & Limits", BOX_BG, BORDER)
    draw_box(ax, 68, 23, 25, 22, "Hardware & Secret Security", "safeStorage (Windows DPAPI)\nruntime.exclusive() Mutex", "#DCFCE7", EMERALD)

    draw_box(ax, 12, 8, 35, 12, "Python Bridge Subprocess", "child_process.spawn('python')\nstdio JSON-lines (0 Open Ports)", "#FEF3C7", AMBER)
    draw_box(ax, 53, 8, 37, 12, "Local llama-server.exe Daemon", "127.0.0.1:<random-port>\nPer-Session 48-char Bearer Token", "#FEF3C7", AMBER)

    draw_arrow(ax, 26, 57, 51, 70, "Unprivileged Call", CYAN)
    draw_arrow(ax, 73, 55, 51, 45, "ipcRenderer.invoke", CYAN)
    draw_arrow(ax, 51, 23, 30, 20, "stdin / stdout", AMBER)
    draw_arrow(ax, 51, 23, 71, 20, "Loopback HTTP", AMBER)

    plt.tight_layout()
    plt.savefig(diagrams_dir / "figure_02_electron_architecture.png", dpi=300)
    plt.close()

# =========================================================================
# FIGURE 3: Complete Application Data Flow
# =========================================================================
def make_fig3():
    fig, ax = setup_canvas(10, 6.5)
    ax.text(50, 96, "FIGURE 3: Complete End-to-End Application Data Flow", ha='center', fontsize=12, fontweight='bold', color=NAVY)

    # 5 Stages in a clean horizontal pipeline
    draw_box(ax, 5, 50, 16, 36, "1. User Input", "Question / Upload\nScreen Snipping\nVault Query", "#E0F2FE", CYAN)
    draw_box(ax, 24, 50, 16, 36, "2. IPC Bridge", "Parameter Check\nSize Limit (50MB)\nPath Traversal Check", BOX_BG, BORDER)
    draw_box(ax, 43, 50, 18, 36, "3. Orchestrator", "Lock Acquisition\nBM25 + Semantic\nContext Building", "#FEF3C7", AMBER)
    draw_box(ax, 64, 50, 16, 36, "4. Generation", "llama-server.exe\nQwen3-VL 4B\nSSE Token Stream", "#FEF3C7", AMBER)
    draw_box(ax, 83, 50, 14, 36, "5. Response", "Citation Filter\nUI Streaming\nClickable Sources", "#DCFCE7", EMERALD)

    draw_arrow(ax, 21, 68, 24, 68, "DOM Event", CYAN)
    draw_arrow(ax, 40, 68, 43, 68, "IPC Dispatch", CYAN)
    draw_arrow(ax, 61, 68, 64, 68, "HTTP Prompt", AMBER)
    draw_arrow(ax, 80, 68, 83, 68, "SSE Tokens", EMERALD)

    # Lower feedback loops
    draw_group(ax, 5, 8, 92, 34, "INTERNAL DATA ROUTING & TRANSFORMATION", SLATE)
    draw_box(ax, 8, 12, 26, 24, "Knowledge Ingestion Path", "Files -> Text Extraction\n-> Smart Chunking (512c)\n-> SQLite FTS5 + ONNX (384-d)", "#F8FAFC", SLATE)
    draw_box(ax, 38, 12, 26, 24, "Dual Retrieval & RRF", "SQLite BM25 Keyword Search\n+ Dense Cosine Scanning\n-> Reciprocal Rank Fusion (k=60)", "#F8FAFC", SLATE)
    draw_box(ax, 68, 12, 26, 24, "Vault & Security Path", "safeStorage Windows DPAPI\nFail-Closed Encryption\nClipboard Direct Write", "#F8FAFC", SLATE)

    draw_arrow(ax, 34, 24, 38, 24, "Index Chunks", SLATE)
    draw_arrow(ax, 51, 36, 51, 50, "Enriched Context", AMBER)
    draw_arrow(ax, 81, 36, 88, 50, "Decrypted Secrets", EMERALD)

    plt.tight_layout()
    plt.savefig(diagrams_dir / "figure_03_application_data_flow.png", dpi=300)
    plt.close()

# =========================================================================
# FIGURE 4: Local AI Inference Workflow
# =========================================================================
def make_fig4():
    fig, ax = setup_canvas(10, 6.5)
    ax.text(50, 96, "FIGURE 4: Local AI Request & Inference Lifecycle (Qwen3-VL 4B)", ha='center', fontsize=12, fontweight='bold', color=NAVY)

    # Sequence of 6 steps
    draw_box(ax, 5, 54, 25, 34, "1. UI Chat Submission", "User types prompt in Chat UI\nRenderer triggers api.chat.send()\nUI switches to streaming state", "#E0F2FE", CYAN)
    draw_box(ax, 37, 54, 26, 34, "2. Main IPC & Semaphore", "runtime.exclusive() lock acquired\nPrevents GPU VRAM collisions\nConstructs chat template JSON", "#FEF3C7", AMBER)
    draw_box(ax, 70, 54, 25, 34, "3. Local Server POST", "POST /v1/chat/completions\nAuth: Bearer <48-char session key>\nStream: true, ctx: 4096", "#FEF3C7", AMBER)

    draw_box(ax, 70, 10, 25, 34, "4. Qwen3-VL 4B Generation", "llama-server offload (Vulkan/GPU)\nPrompt batch prefill (TTFT ~780ms)\nActive streaming: ~8-14 tok/s", "#FEF3C7", AMBER)
    draw_box(ax, 37, 10, 26, 34, "5. SSE Token Receiver", "localhttp.js reads chunks\nWatchdog arms (no stall)\nEmits IPC token to renderer", BOX_BG, BORDER)
    draw_box(ax, 5, 10, 25, 34, "6. UI Token Rendering", "DOM appends tokens dynamically\nAuto-scrolls chat log\nUnlocks on [DONE] signal", "#DCFCE7", EMERALD)

    draw_arrow(ax, 30, 71, 37, 71, "IPC Invoke", CYAN)
    draw_arrow(ax, 63, 71, 70, 71, "HTTP Send", AMBER)
    draw_arrow(ax, 82, 54, 82, 44, "Load Weights", AMBER)
    draw_arrow(ax, 70, 27, 63, 27, "SSE Chunks", EMERALD)
    draw_arrow(ax, 37, 27, 30, 27, "IPC Emit", EMERALD)

    plt.tight_layout()
    plt.savefig(diagrams_dir / "figure_04_local_ai_workflow.png", dpi=300)
    plt.close()

# =========================================================================
# FIGURE 5: Complete Hybrid RAG Architecture
# =========================================================================
def make_fig5():
    fig, ax = setup_canvas(10, 6.5)
    ax.text(50, 96, "FIGURE 5: Complete Hybrid RAG System Architecture", ha='center', fontsize=12, fontweight='bold', color=NAVY)

    # Ingestion column (left)
    draw_group(ax, 5, 8, 28, 82, "INGESTION & PERSISTENCE", SLATE)
    draw_box(ax, 7, 72, 24, 13, "Multi-Format Input", "PDF, DOCX, TXT, MD, CSV, JSON", "#E0F2FE", CYAN)
    draw_box(ax, 7, 54, 24, 13, "Smart Chunker", "512 chars / 64 overlap", BOX_BG, BORDER)
    draw_box(ax, 7, 34, 24, 15, "Dual Indexing Engine", "FTS5 BM25 Inverted Index\n+ ONNX all-MiniLM-L6-v2", "#FEF3C7", AMBER)
    draw_box(ax, 7, 12, 24, 16, "SQLite Storage (rag.db)", "tables: documents, chunks,\nchunks_fts, vectors (BLOB)", "#DCFCE7", EMERALD)

    draw_arrow(ax, 19, 72, 19, 67, "", CYAN)
    draw_arrow(ax, 19, 54, 19, 49, "", CYAN)
    draw_arrow(ax, 19, 34, 19, 28, "", EMERALD)

    # Retrieval column (middle)
    draw_group(ax, 37, 8, 30, 82, "DUAL-PATH RETRIEVAL & FUSION", SLATE)
    draw_box(ax, 39, 70, 26, 15, "Incoming User Query", "Sanitized against FTS5 injection\nOperators quoted & escaped", "#E0F2FE", CYAN)
    draw_box(ax, 39, 47, 26, 17, "Parallel Retrieval", "Path 1: SQLite FTS5 (BM25)\nPath 2: Cosine Similarity", "#FEF3C7", AMBER)
    draw_box(ax, 39, 26, 26, 16, "Reciprocal Rank Fusion", "RRF Score = SUM(1 / (k + rank))\nk = 60 constant factor", "#FEF3C7", AMBER)
    draw_box(ax, 39, 12, 26, 10, "Threshold Filter", "Prunes low-score chunks", BOX_BG, BORDER)

    draw_arrow(ax, 52, 70, 52, 64, "", CYAN)
    draw_arrow(ax, 52, 47, 52, 42, "", AMBER)
    draw_arrow(ax, 52, 26, 52, 22, "", AMBER)
    draw_arrow(ax, 31, 20, 39, 55, "Fetch Data", EMERALD, rad=0.2)

    # Generation column (right)
    draw_group(ax, 71, 8, 25, 82, "CONTEXT & GENERATION", SLATE)
    draw_box(ax, 73, 68, 21, 17, "Context Builder", "Delimiter defanging\n4,000 token budget cap", "#FEF3C7", AMBER)
    draw_box(ax, 73, 44, 21, 17, "Local Qwen3-VL 4B", "llama-server inference\nGrounded System Prompt", "#FEF3C7", AMBER)
    draw_box(ax, 73, 23, 21, 15, "Citation Validator", "Validates [Source X]\nStrips fake citations", "#DCFCE7", EMERALD)
    draw_box(ax, 73, 11, 21, 9, "Grounded Output", "Final answer + pills", "#E0F2FE", CYAN)

    draw_arrow(ax, 65, 17, 73, 76, "Top Chunks", AMBER, rad=-0.2)
    draw_arrow(ax, 83, 68, 83, 61, "", AMBER)
    draw_arrow(ax, 83, 44, 83, 38, "", EMERALD)
    draw_arrow(ax, 83, 23, 83, 20, "", CYAN)

    plt.tight_layout()
    plt.savefig(diagrams_dir / "figure_05_hybrid_rag_architecture.png", dpi=300)
    plt.close()

# =========================================================================
# FIGURE 6: RAG Document Ingestion Flowchart
# =========================================================================
def make_fig6():
    fig, ax = setup_canvas(10, 6.5)
    ax.text(50, 96, "FIGURE 6: RAG Document Ingestion & Chunking Flowchart", ha='center', fontsize=12, fontweight='bold', color=NAVY)

    draw_box(ax, 35, 83, 30, 9, "Start: User Drops File / Folder", "", "#E0F2FE", CYAN)
    draw_box(ax, 30, 69, 40, 10, "IPC Check: Size < 50MB & Valid Ext?", "Blocks .exe, .dll, .bat, .ps1", BOX_BG, BORDER)
    draw_box(ax, 80, 69, 16, 10, "Reject File", "Error Banner", "#FEE2E2", "#EF4444")

    draw_box(ax, 30, 53, 40, 11, "SHA-256 Content Hash Check", "Query `documents` table by hash", BOX_BG, BORDER)
    draw_box(ax, 80, 53, 16, 11, "Skip Re-index", "Already Current", "#FEF3C7", AMBER)

    draw_box(ax, 28, 37, 44, 11, "Extract Text & SmartChunker", "Split by paragraphs/tables (512 chars, 64 overlap)", BOX_BG, BORDER)
    draw_box(ax, 28, 20, 44, 12, "Parallel Embedding & BM25 Storage", "Insert SQLite FTS5 + ONNX 384-d float32 BLOBs", "#FEF3C7", AMBER)
    draw_box(ax, 35, 6, 30, 9, "End: Commit SQLite Transaction", "Status: Ready for Search", "#DCFCE7", EMERALD)

    draw_arrow(ax, 50, 83, 50, 79, "", CYAN)
    draw_arrow(ax, 70, 74, 80, 74, "No", "#EF4444")
    draw_arrow(ax, 50, 69, 50, 64, "Yes", CYAN)
    draw_arrow(ax, 70, 58, 80, 58, "Matches", AMBER)
    draw_arrow(ax, 50, 53, 50, 48, "New/Edited", CYAN)
    draw_arrow(ax, 50, 37, 50, 32, "", CYAN)
    draw_arrow(ax, 50, 20, 50, 15, "", EMERALD)

    plt.tight_layout()
    plt.savefig(diagrams_dir / "figure_06_rag_ingestion_flowchart.png", dpi=300)
    plt.close()

# =========================================================================
# FIGURE 7: RAG Query Processing Flowchart
# =========================================================================
def make_fig7():
    fig, ax = setup_canvas(10, 6.5)
    ax.text(50, 96, "FIGURE 7: RAG Query Processing & Grounded Generation Flowchart", ha='center', fontsize=12, fontweight='bold', color=NAVY)

    draw_box(ax, 35, 85, 30, 8, "User Submits Document Question", "", "#E0F2FE", CYAN)
    draw_box(ax, 25, 71, 50, 10, "Query Sanitizer & Parallel Dispatch", "Strip FTS operators -> Run BM25 & ONNX Embeddings", BOX_BG, BORDER)

    draw_box(ax, 10, 54, 38, 12, "Path A: SQLite FTS5", "Porter Stemmer BM25 Ranking\n(Avg: 1.57 ms; 100% Keyword Recall)", "#FEF3C7", AMBER)
    draw_box(ax, 52, 54, 38, 12, "Path B: ONNX Vector Search", "Cosine Similarity over 384-d BLOBs\n(Avg: 5.26 ms; 96.0% Semantic Recall)", "#FEF3C7", AMBER)

    draw_box(ax, 28, 38, 44, 11, "Reciprocal Rank Fusion (RRF k=60)", "RRF Score = Sum(1 / (60 + rank_i))", "#FEF3C7", AMBER)
    draw_box(ax, 28, 22, 44, 11, "Evidence Confidence Check", "Are any retrieved chunks >= threshold?", BOX_BG, BORDER)

    draw_box(ax, 5, 22, 18, 11, "Abstain Cleanly", "Refusal: 'Not found'", "#FEF3C7", AMBER)
    draw_box(ax, 28, 6, 44, 11, "Context Defanging & LLM Generation", "Escape delimiters -> Qwen3-VL 4B -> Validate Citations", "#DCFCE7", EMERALD)

    draw_arrow(ax, 50, 85, 50, 81, "", CYAN)
    draw_arrow(ax, 38, 71, 29, 66, "", CYAN)
    draw_arrow(ax, 62, 71, 71, 66, "", CYAN)
    draw_arrow(ax, 29, 54, 45, 49, "", AMBER)
    draw_arrow(ax, 71, 54, 55, 49, "", AMBER)
    draw_arrow(ax, 50, 38, 50, 33, "", AMBER)
    draw_arrow(ax, 28, 27, 23, 27, "No", AMBER)
    draw_arrow(ax, 50, 22, 50, 17, "Yes", EMERALD)

    plt.tight_layout()
    plt.savefig(diagrams_dir / "figure_07_rag_query_flowchart.png", dpi=300)
    plt.close()

# =========================================================================
# FIGURE 8: Telegram Integration Architecture
# =========================================================================
def make_fig8():
    fig, ax = setup_canvas(10, 6.5)
    ax.text(50, 96, "FIGURE 8: Authenticated Telegram Remote Interface Architecture", ha='center', fontsize=12, fontweight='bold', color=NAVY)

    # Cloud boundary
    draw_group(ax, 5, 52, 42, 38, "EXTERNAL CLOUD (INTERNET REQUIRED)", "#EF4444", "#FEF2F2")
    draw_box(ax, 8, 65, 36, 12, "Authorized Mobile User", "Telegram Client (@user)", "#FEE2E2", "#EF4444")
    draw_box(ax, 8, 55, 36, 8, "Telegram Cloud API", "api.telegram.org (TLS 1.3)", BOX_BG, BORDER)

    # Local boundary
    draw_group(ax, 52, 8, 44, 82, "LOCAL WORKSTATION (AIR-GAPPED AI)", DARK_BLUE)
    draw_box(ax, 55, 72, 38, 14, "TelegramService Long-Poller", "getUpdates HTTPS daemon\nZero Open Inbound Ports", BOX_BG, BORDER)
    draw_box(ax, 55, 51, 38, 15, "Authorization Entry Gate", "Validate sender_id against allowedUserIds\nDrops unlisted users without reply", "#FEF3C7", AMBER)
    draw_box(ax, 55, 30, 38, 15, "Command Dispatcher", "/status, /ask, /folders, /ls\nFile upload (<50MB limit)", BOX_BG, BORDER)
    draw_box(ax, 55, 11, 38, 14, "Local AI & RAG Subsystems", "Acquires runtime.exclusive() lock\nZero token exposure in replies", "#DCFCE7", EMERALD)

    draw_arrow(ax, 26, 65, 26, 63, "", "#EF4444")
    draw_arrow(ax, 44, 59, 55, 76, "HTTPS Poll", CYAN)
    draw_arrow(ax, 74, 72, 74, 66, "", CYAN)
    draw_arrow(ax, 74, 51, 74, 45, "Pass", EMERALD)
    draw_arrow(ax, 74, 30, 74, 25, "Dispatch", EMERALD)

    # Return arrow
    draw_arrow(ax, 55, 78, 44, 61, "Safe Chunks (<=4000c)", CYAN, rad=-0.2)

    plt.tight_layout()
    plt.savefig(diagrams_dir / "figure_08_telegram_architecture.png", dpi=300)
    plt.close()

# =========================================================================
# FIGURE 9: Vision / Screen Analysis Architecture
# =========================================================================
def make_fig9():
    fig, ax = setup_canvas(10, 6.5)
    ax.text(50, 96, "FIGURE 9: Multimodal Vision & Screen Analysis Architecture", ha='center', fontsize=12, fontweight='bold', color=NAVY)

    draw_box(ax, 5, 55, 26, 32, "1. Capture Layer", "desktopCapturer.getSources()\nNative display screen grab\nRegional crop via Canvas", "#E0F2FE", CYAN)
    draw_box(ax, 37, 55, 26, 32, "2. Processing Layer", "In-Memory PNG Buffer\nBase64 Data URI Conversion\nCoordinate Grid Scaling (1000x1000)", BOX_BG, BORDER)
    draw_box(ax, 69, 55, 26, 32, "3. Multimodal Projector", "mmproj-Qwen3VL-4B-Q8_0\nTransforms image patches\ninto LLM embedding tokens", "#FEF3C7", AMBER)

    draw_box(ax, 69, 10, 26, 34, "4. Qwen3-VL 4B Reasoning", "Evaluates visual UI context\nDiagnoses desktop errors\nSuggests human remediation", "#FEF3C7", AMBER)
    draw_box(ax, 37, 10, 26, 34, "5. Policy Approval Gate", "User must explicitly consent\nBlocks arbitrary execution\nHuman-in-the-loop control", "#DCFCE7", EMERALD)
    draw_box(ax, 5, 10, 26, 34, "6. User Remediation", "Diagnosis displayed beside crop\nStep-by-step fix guidance\nManual user action applied", "#E0F2FE", CYAN)

    draw_arrow(ax, 31, 71, 37, 71, "Raw Frame", CYAN)
    draw_arrow(ax, 63, 71, 69, 71, "Base64 URI", AMBER)
    draw_arrow(ax, 82, 55, 82, 44, "Patch Tokens", AMBER)
    draw_arrow(ax, 69, 27, 63, 27, "Proposed Action", EMERALD)
    draw_arrow(ax, 37, 27, 31, 27, "User Approved", EMERALD)

    plt.tight_layout()
    plt.savefig(diagrams_dir / "figure_09_vision_architecture.png", dpi=300)
    plt.close()

# =========================================================================
# FIGURE 10: Vision Analysis End-to-End Flowchart
# =========================================================================
def make_fig10():
    fig, ax = setup_canvas(10, 6.5)
    ax.text(50, 96, "FIGURE 10: Vision Analysis End-to-End Operational Flowchart", ha='center', fontsize=12, fontweight='bold', color=NAVY)

    draw_box(ax, 35, 85, 30, 8, "User Triggers Screen Snipping", "", "#E0F2FE", CYAN)
    draw_box(ax, 30, 70, 40, 10, "Select Display Region via Overlay", "Draws bounding box over target error", BOX_BG, BORDER)
    draw_box(ax, 28, 54, 44, 11, "Crop Frame & Encode to In-Memory Buffer", "Never persisted unencrypted to disk", BOX_BG, BORDER)
    draw_box(ax, 28, 38, 44, 11, "Dispatch to Qwen3-VL 4B + mmproj", "Multimodal visual reasoning & diagnosis", "#FEF3C7", AMBER)
    draw_box(ax, 28, 22, 44, 11, "Does Model Propose Desktop Action?", "Check proposed tool against security policy", BOX_BG, BORDER)

    draw_box(ax, 78, 22, 18, 11, "Policy Consent Gate", "Show UI Approval Modal", "#DCFCE7", EMERALD)
    draw_box(ax, 28, 6, 44, 11, "Display Diagnosis & Resolution Steps", "Side-by-side display with screenshot", "#E0F2FE", CYAN)

    draw_arrow(ax, 50, 85, 50, 80, "", CYAN)
    draw_arrow(ax, 50, 70, 50, 65, "", CYAN)
    draw_arrow(ax, 50, 54, 50, 49, "", AMBER)
    draw_arrow(ax, 50, 38, 50, 33, "", AMBER)
    draw_arrow(ax, 72, 27, 78, 27, "Yes", EMERALD)
    draw_arrow(ax, 50, 22, 50, 17, "No (Info Only)", CYAN)
    draw_arrow(ax, 87, 22, 72, 11, "Approved", EMERALD, rad=0.2)

    plt.tight_layout()
    plt.savefig(diagrams_dir / "figure_10_vision_flowchart.png", dpi=300)
    plt.close()

# =========================================================================
# FIGURE 11: Autofill Vault Architecture
# =========================================================================
def make_fig11():
    fig, ax = setup_canvas(10, 6.5)
    ax.text(50, 96, "FIGURE 11: Autofill Vault Architecture & Credential Protection", ha='center', fontsize=12, fontweight='bold', color=NAVY)

    # Left: UI
    draw_group(ax, 5, 10, 26, 80, "VAULT UI (RENDERER)", CYAN)
    draw_box(ax, 7, 65, 22, 18, "Category List", "Credentials, Work,\nSystem Keys, Pinned", BOX_BG, BORDER)
    draw_box(ax, 7, 38, 22, 20, "Record List View", "Masked Values (••••)\nSearch by Label & Tag\nZero Plaintext Rendering", BOX_BG, BORDER)
    draw_box(ax, 7, 15, 22, 16, "Explicit User Action", "Copy Button Click\n(No DOM autofill injection)", "#E0F2FE", CYAN)

    # Middle: Vault Service
    draw_group(ax, 37, 10, 28, 80, "VAULT SERVICE (MAIN)", NAVY)
    draw_box(ax, 39, 65, 24, 18, "VaultStorage Manager", "Category taxonomy\nSearch index (metadata)\nAtomic record persistence", BOX_BG, BORDER)
    draw_box(ax, 39, 38, 24, 20, "VaultEncryption", "safeStorage.isEncryptionAvailable()\nFail-Closed Exception if false\nsafeStorage.encryptString()", "#DCFCE7", EMERALD)
    draw_box(ax, 39, 15, 24, 16, "Clipboard Dispatcher", "clipboard.writeText(decrypted)\nDirect OS buffer injection\nZero diagnostic logging", "#DCFCE7", EMERALD)

    # Right: OS / Storage
    draw_group(ax, 71, 10, 24, 80, "OS & HARDWARE LAYER", DARK_BLUE)
    draw_box(ax, 73, 55, 20, 28, "Windows DPAPI", "Windows Data Protection API\nUser Credential Master Key\nHardware Protected", "#DCFCE7", EMERALD)
    draw_box(ax, 73, 15, 20, 32, "SQLite Storage", "vault.db on filesystem\nEncrypted Binary Blobs\nZero Plaintext Stored", "#DCFCE7", EMERALD)

    draw_arrow(ax, 29, 74, 39, 74, "IPC", CYAN)
    draw_arrow(ax, 29, 23, 39, 23, "Copy Trigger", CYAN)
    draw_arrow(ax, 51, 38, 51, 31, "", EMERALD)
    draw_arrow(ax, 63, 48, 73, 65, "DPAPI Encrypt", EMERALD)
    draw_arrow(ax, 63, 48, 73, 30, "Store Ciphertext", EMERALD)

    plt.tight_layout()
    plt.savefig(diagrams_dir / "figure_11_vault_architecture.png", dpi=300)
    plt.close()

# =========================================================================
# FIGURE 12: Application Security Architecture
# =========================================================================
def make_fig12():
    fig, ax = setup_canvas(10, 6.5)
    ax.text(50, 96, "FIGURE 12: Application Security Boundaries & Trust Architecture", ha='center', fontsize=12, fontweight='bold', color=NAVY)

    # Boundary 1: Chromium
    draw_group(ax, 5, 52, 28, 38, "BOUNDARY 1: UNTRUSTED UI", "#EF4444", "#FEF2F2")
    draw_box(ax, 7, 56, 24, 28, "Chromium Renderer", "contextIsolation: true\nnodeIntegration: false\nsandbox: true\nZero direct OS access", BOX_BG, "#EF4444")

    # Boundary 2: Preload
    draw_box(ax, 37, 52, 26, 38, "BOUNDARY 2: PRELOAD GATE", "contextBridge.exposeInMainWorld\n• Strict IPC Channel Allowlist\n• Parameter Type Validation\n• Path Traversal Scrubbing\n• No Raw Sockets Exposed", "#FEF3C7", AMBER, rx=3)

    # Boundary 3: Main Process
    draw_group(ax, 67, 52, 28, 38, "BOUNDARY 3: PRIVILEGED MAIN", NAVY)
    draw_box(ax, 69, 56, 24, 28, "Electron Main Controller", "OS Dialogs Only\n50MB File Limits\nBlocked Extensions (.exe)\nRedact Secrets from Logs", BOX_BG, NAVY)

    # Boundary 4 & 5: Bottom
    draw_group(ax, 5, 8, 42, 38, "BOUNDARY 4: LOCAL RUNTIME ISOLATION", SLATE)
    draw_box(ax, 8, 12, 36, 28, "127.0.0.1 Loopback Model Daemon", "llama-server on dynamic port\nPer-session 48-char Bearer Token\nExternal incoming packets rejected\nPython Bridge: stdio only (0 sockets)", "#FEF3C7", AMBER)

    draw_group(ax, 53, 8, 42, 38, "BOUNDARY 5: EXTERNAL TELEGRAM GATEWAY", DARK_BLUE)
    draw_box(ax, 56, 12, 36, 28, "Telegram Long-Polling Guard", "allowedUserIds allowlist enforcement\nUnlisted senders dropped silently\nSafe message chunking (<=4000c)\nZero token disclosure in replies", "#DCFCE7", EMERALD)

    draw_arrow(ax, 31, 71, 37, 71, "IPC Request", CYAN)
    draw_arrow(ax, 63, 71, 67, 71, "Sanitized Call", CYAN)
    draw_arrow(ax, 81, 52, 74, 46, "Remote Actions", DARK_BLUE)
    draw_arrow(ax, 69, 52, 26, 46, "Local Inference", AMBER)

    plt.tight_layout()
    plt.savefig(diagrams_dir / "figure_12_security_architecture.png", dpi=300)
    plt.close()

# =========================================================================
# FIGURE 13: Complete NIKOLA.ai End-to-End Workflow
# =========================================================================
def make_fig13():
    fig, ax = setup_canvas(10, 6.5)
    ax.text(50, 96, "FIGURE 13: Complete Unified End-to-End Application Workflow", ha='center', fontsize=12, fontweight='bold', color=NAVY)

    # 4 Quadrants
    draw_box(ax, 5, 52, 42, 38, "A. System Startup & Health Gating", "1. Main process checks free ephemeral ports\n2. Spawns llama-server with Qwen3-VL 4B\n3. Spawns Python stdio RAG bridge\n4. Status drawer signals Ready upon /health 200", "#E0F2FE", CYAN)
    draw_box(ax, 53, 52, 42, 38, "B. Knowledge Ingestion & Indexing", "1. User imports PDF / DOCX / TXT / MD\n2. File size verified (<50MB) and content hashed\n3. SmartChunker generates 512-char passages\n4. Dual indexing: SQLite FTS5 BM25 + ONNX vectors", "#FEF3C7", AMBER)
    draw_box(ax, 5, 8, 42, 38, "C. Hybrid Query Retrieval & Generation", "1. User submits question in Knowledge Base\n2. Parallel FTS5 BM25 + Dense Cosine search\n3. Reciprocal Rank Fusion (k=60) merges ranks\n4. ContextBuilder defangs delimiters (<4000 tokens)\n5. Qwen3-VL 4B streams answer; Citations verified", "#DCFCE7", EMERALD)
    draw_box(ax, 53, 8, 42, 38, "D. Remote Control & Credential Security", "1. Telegram service polls bot updates securely\n2. Senders verified against allowedUserIds\n3. Vault credentials encrypted via Windows DPAPI\n4. Sensitive fields masked; copied directly to clipboard", BOX_BG, DARK_BLUE)

    plt.tight_layout()
    plt.savefig(diagrams_dir / "figure_13_end_to_end_workflow.png", dpi=300)
    plt.close()

# =========================================================================
# FIGURE 14: Application Startup and Shutdown Lifecycle
# =========================================================================
def make_fig14():
    fig, ax = setup_canvas(10, 6.5)
    ax.text(50, 96, "FIGURE 14: Application Startup, Runtime Health Gating & Shutdown Lifecycle", ha='center', fontsize=12, fontweight='bold', color=NAVY)

    draw_box(ax, 5, 75, 26, 16, "1. App Launch", "Electron Main starts\nLoads user settings\nInitializes SQLite stores", "#E0F2FE", CYAN)
    draw_box(ax, 37, 75, 26, 16, "2. Port & Asset Check", "Scans ephemeral ports\nVerifies GGUF & mmproj\nGenerates session Bearer key", BOX_BG, BORDER)
    draw_box(ax, 69, 75, 26, 16, "3. Process Spawning", "Spawns llama-server.exe\nSpawns Python RAG bridge\nPolls loopback /health", "#FEF3C7", AMBER)

    draw_box(ax, 69, 44, 26, 18, "4. Status: READY", "Status drawer shows green\nUI modules unlocked\nTelegram polling starts", "#DCFCE7", EMERALD)
    draw_box(ax, 37, 44, 26, 18, "5. Active Operations", "runtime.exclusive() Mutex\nHandles Chat, RAG, Vision\nGraceful error recovery", BOX_BG, BORDER)
    draw_box(ax, 5, 44, 26, 18, "6. Degraded Fallback", "If model absent or crashed:\nDisables chat without freeze\nKnowledge Base browse active", "#FEF3C7", AMBER)

    draw_box(ax, 20, 10, 60, 20, "7. Safe Application Shutdown (window-all-closed / before-quit)", "• Sends SIGTERM to Python RAG bridge (stdio closed cleanly)\n• Terminates child llama-server.exe process (clears GPU VRAM)\n• Flushes SQLite WAL checkpoints for rag.db and vault.db\n• Clears sensitive clipboard buffers -> Process exit 0", "#FEE2E2", "#EF4444")

    draw_arrow(ax, 31, 83, 37, 83, "", CYAN)
    draw_arrow(ax, 63, 83, 69, 83, "", CYAN)
    draw_arrow(ax, 82, 75, 82, 62, "Health 200", EMERALD)
    draw_arrow(ax, 69, 53, 63, 53, "", EMERALD)
    draw_arrow(ax, 37, 53, 31, 53, "On Crash", AMBER)
    draw_arrow(ax, 50, 44, 50, 30, "User Quits", "#EF4444")

    plt.tight_layout()
    plt.savefig(diagrams_dir / "figure_14_lifecycle_startup_shutdown.png", dpi=300)
    plt.close()

if __name__ == "__main__":
    print("Generating Figure 1...")
    make_fig1()
    print("Generating Figure 2...")
    make_fig2()
    print("Generating Figure 3...")
    make_fig3()
    print("Generating Figure 4...")
    make_fig4()
    print("Generating Figure 5...")
    make_fig5()
    print("Generating Figure 6...")
    make_fig6()
    print("Generating Figure 7...")
    make_fig7()
    print("Generating Figure 8...")
    make_fig8()
    print("Generating Figure 9...")
    make_fig9()
    print("Generating Figure 10...")
    make_fig10()
    print("Generating Figure 11...")
    make_fig11()
    print("Generating Figure 12...")
    make_fig12()
    print("Generating Figure 13...")
    make_fig13()
    print("Generating Figure 14...")
    make_fig14()
    print("All 14 diagrams generated successfully in report-assets/diagrams/")

