import collections, glob, os, re
root = os.path.realpath(os.path.expanduser('~/Library/Developer/Xcode/DerivedData'))
found = [p for p in glob.glob(root + '/**/*', recursive=True) if os.path.isfile(p) and re.search(r'(trace|XCBuildData/[^/]*debug)', os.path.basename(p) + p[-60:])]
found.sort(key=os.path.getmtime)
print('X100P mount traces', [(p[len(root):][-90:], os.path.getsize(p)) for p in found[-5:]])
if not found:
    raise SystemExit
names, kinds, reasons, shown = {}, collections.Counter(), collections.Counter(), 0
lines = open(found[-1], errors='replace').read().splitlines()
for l in lines:
    f = re.findall(r'"((?:[^"\\\\]|\\\\.)*)"', l)
    if not f:
        continue
    kinds[f[0]] += 1
    if f[0] == 'new-rule' and len(f) > 2:
        names[f[1]] = f[2]
for l in lines:
    f = re.findall(r'"((?:[^"\\\\]|\\\\.)*)"', l)
    if len(f) > 2 and 'needs-to-run' in f[0]:
        reasons[f[2]] += 1
        if 'Ld' in names.get(f[1], '') and shown < 12:
            shown += 1
            print('X100P mount why', [names.get(x, x)[:170] for x in f[1:]])
print('X100P mount kinds', kinds.most_common(12))
print('X100P mount reasons', reasons.most_common(8))
for l in lines[:6]:
    print('X100P mount sample', l[:200])
bad = [names.get(re.findall(r'"([^"]*)"', l)[1], '')[-170:] for l in lines if 'needs-to-run' in l and 'invalid-value' in l]
print('X100P mount invalid', len(bad))
for b in bad[:25]:
    print('X100P mount invalid', b)
