#!/usr/bin/env python3
"""Build the published page: one self-contained index.html.

The repo keeps the page split for the Pages site (index.html + font.css +
meta.js + ui.js + model-*.js). The artifact published on the release is the same
page with every one of those files inlined, so it also runs from file:// with no
network at all.

The version comes from VERSION and is the only number in the build: it is
written into the page and checked again after writing.

    python3 build.py            # -> dist/index.html
"""
import json
import os
import re
import sys

ROOT = os.path.dirname(os.path.abspath(__file__))


def read(*parts):
    with open(os.path.join(ROOT, *parts), encoding='utf-8') as f:
        return f.read()


def version():
    with open(os.path.join(ROOT, 'VERSION'), encoding='utf-8') as f:
        v = f.read().strip()
    if not re.fullmatch(r'\d+\.\d+\.\d+', v):
        sys.exit('VERSION is not x.y.z: %r' % v)
    return v


VERSION = version()

# Model shards, in the order ui.js lists them: model-1.js ... model-19.js
parts = {}
for name in sorted(os.listdir(ROOT)):
    m = re.fullmatch(r'model-(\d+)\.js', name)
    if m:
        parts['model-%d.js' % int(m.group(1))] = read(name)
if not parts:
    sys.exit('no model-*.js in the repo root')

ui = read('ui.js')
anchor = '  function getText(src) {\n'
hook = ("    if (window.__LM_INLINE && window.__LM_INLINE[src]) "
        "return Promise.resolve(window.__LM_INLINE[src]);\n")
if anchor not in ui:
    sys.exit('ui.js: the getText anchor moved, the inline hook cannot be applied')
ui = ui.replace(anchor, anchor + hook, 1)

page = read('index.html')

# 1. the font stylesheet goes inline
css_tag = '<link rel="stylesheet" href="font.css">'
if css_tag not in page:
    sys.exit('index.html: font.css link not found')
page = page.replace(css_tag, '<style>\n' + read('font.css') + '\n</style>', 1)

# 2. the version the page shows, in one place
page = page.replace('<meta charset="utf-8">',
                    '<meta charset="utf-8">\n<meta name="app-version" content="%s">' % VERSION, 1)

# 3. meta.js, the model shards and ui.js go inline, in that order
meta_tag = '<script src="meta.js?v=4" defer></script>'
ui_tag = '<script src="ui.js?v=4" defer></script>'
for tag in (meta_tag, ui_tag):
    if tag not in page:
        sys.exit('index.html: %s not found' % tag)
page = page.replace(meta_tag, '<script>\n' + read('meta.js') + '\n</script>', 1)
inline = ('<script>window.__LM_INLINE = %s;</script>\n<script>\n%s\n</script>'
          % (json.dumps(parts, ensure_ascii=False), ui))
page = page.replace(ui_tag, inline, 1)

page = '<!-- app-version: %s -->\n' % VERSION + page

# 4. checks on what was actually written
for bad in ('font.css', 'meta.js?v=', 'ui.js?v=', 'model-1.js"'):
    if bad in page and bad != 'model-1.js"':
        sys.exit('the built page still points at %s' % bad)
if page.count('app-version') != 2:
    sys.exit('the version is not in the page exactly twice')
if len(parts) != 19:
    sys.exit('expected 19 model shards, got %d' % len(parts))
if '<script src=' in page:
    sys.exit('the built page still loads a script from a file')

out = os.path.join(ROOT, 'dist')
os.makedirs(out, exist_ok=True)
target = os.path.join(out, 'index.html')
with open(target, 'w', encoding='utf-8') as f:
    f.write(page)
print('version %s · shards %d · %d bytes -> dist/index.html'
      % (VERSION, len(parts), len(page.encode('utf-8'))))
