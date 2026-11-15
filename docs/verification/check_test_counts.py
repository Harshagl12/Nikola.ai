import ast
import re
from pathlib import Path

# Python test discovery
py_files = sorted(Path("tests/rag").glob("test_*.py"))
py_test_defs = []
for f in py_files:
    tree = ast.parse(f.read_text(encoding="utf-8"))
    for node in ast.walk(tree):
        if isinstance(node, ast.FunctionDef) and node.name.startswith("test_"):
            py_test_defs.append((str(f).replace("\\", "/"), node.name))

print(f"Discovered Python test functions in tests/rag: {len(py_test_defs)}")

# Also check other test directories in repo
all_py_test_files = sorted(Path(".").glob("**/test_*.py"))
print(f"All Python test files in repo: {[str(p).replace('\\', '/') for p in all_py_test_files]}")

# Node test discovery
js_files = sorted(Path("test").glob("*.test.js"))
node_test_defs = []
for f in js_files:
    content = f.read_text(encoding="utf-8")
    # match it('...', test('...
    pattern = r"(?:it|test)\s*\(\s*['\"`](.*?)['\"`]"
    matches = re.findall(pattern, content)
    for m in matches:
        node_test_defs.append((str(f).replace("\\", "/"), m))

print(f"Discovered Node test declarations in test/*.test.js: {len(node_test_defs)}")

