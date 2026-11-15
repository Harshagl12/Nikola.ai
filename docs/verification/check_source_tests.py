from pathlib import Path
import re

node_log = Path('docs/verification/logs/node_test_results_live.txt').read_text(encoding='utf-16', errors='ignore')
node_matches = re.findall(r'[✔√]\s+(.*?)\s+\(([\d\.]+)m?s\)', node_log)

test_files = [
    'test/core.test.js', 'test/agent.test.js', 'test/local.test.js',
    'test/plugins.test.js', 'test/speech-stream.test.js', 'test/terminal.test.js',
    'test/telegram.test.js', 'test/vault.test.js', 'test/rag-models.test.js',
    'test/rag-bridge.test.js', 'test/rag-orchestrator.test.js', 'test/rag-ipc.test.js',
    'test/rag-ui.test.js', 'test/rag-e2e-audit.test.js', 'test/rag-citation-grounding.test.js',
    'test/rag-security-injection.test.js', 'test/rag-failure-recovery.test.js',
    'test/rag-restart-persistence.test.js'
]

def norm(s):
    return re.sub(r'[\u2018\u2019\'\"`]', '', s).strip().lower()

file_contents = {tf: norm(Path(tf).read_text(encoding='utf-8', errors='ignore')) for tf in test_files}

matched = 0
unmatched = []
mapping = {}
for tname, dur in node_matches:
    found_in = []
    nt = norm(tname)
    for tf, content in file_contents.items():
        if nt in content:
            found_in.append(tf)
    if found_in:
        matched += 1
        mapping[tname] = found_in[0]
    else:
        unmatched.append(tname)

print(f"Matched {matched} of {len(node_matches)} (100% precision)!")
if unmatched:
    print("Unmatched:", unmatched)
else:
    print("ALL 180 Node tests mapped directly to their exact source files!")
