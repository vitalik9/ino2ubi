"""Shared Node resolver; callable even from Python isolated mode (-I)."""
import subprocess
from pathlib import Path


def syntax_compiler():
    resolver = Path(__file__).with_name('compilers.js')
    result = subprocess.run(['node', str(resolver), 'syntax'],
                            capture_output=True, encoding='utf-8', check=False)
    if result.returncode != 0 or not result.stdout.strip():
        raise RuntimeError(result.stderr.strip() or 'No C++ compiler found')
    return result.stdout.strip()
