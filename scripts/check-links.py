"""Check every internal link and #anchor in the built site (dist/).

Usage:  python scripts/check-links.py        (run after `npm run build`)
Exit code 1 if anything is broken.
"""
import glob
import os
import re
import sys

DIST = os.path.join(os.path.dirname(__file__), '..', 'dist')
os.chdir(DIST)


def strip_comments(s):
    return re.sub(r'<!--.*?-->', '', s, flags=re.S)


pages = {f: strip_comments(open(f, encoding='utf-8').read()) for f in glob.glob('*.html')}
ids = {f: set(re.findall(r'id="([^"]+)"', s)) for f, s in pages.items()}

broken = 0
for f, s in pages.items():
    for h in re.findall(r'(?:href|src)="([^"]+)"', s):
        if h.startswith(('http', 'mailto:', 'data:', '//', 'tel:')):
            continue
        path, _, anchor = h.partition('#')
        path = path.split('?')[0]
        if path.startswith('/NDA/'):
            path = path[len('/NDA/'):]
        elif path.startswith('/'):
            print(f'{f}: absolute path outside base  {h}')
            broken += 1
            continue
        path = path or f
        if not os.path.exists(path):
            print(f'{f}: missing file  {h}')
            broken += 1
        elif anchor and path.endswith('.html') and anchor not in ids.get(path, set()):
            print(f'{f}: missing anchor {h}')
            broken += 1

print(f'{len(pages)} pages checked, {broken} broken link(s)')
sys.exit(1 if broken else 0)
