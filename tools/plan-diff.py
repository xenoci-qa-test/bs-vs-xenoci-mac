import collections, glob, json, os
root = os.path.realpath(os.path.expanduser('~/Library/Developer/Xcode/DerivedData'))
plans = sorted(glob.glob(root + '/*/Build/Intermediates.noindex/XCBuildData/*.xcbuilddata/manifest.json'), key=os.path.getmtime)
print('X100P mount plans', [(p.split('/')[-6][-12:], p.split('/')[-2][:10], int(os.path.getmtime(p)), os.path.getsize(p)) for p in plans[-8:]])
folders = collections.Counter(p.split('/')[-6] for p in plans)
newest = plans[-1].split('/')[-6]
same = [p for p in plans if p.split('/')[-6] == newest]
if len(same) < 2:
    raise SystemExit
old, new = (json.load(open(p))['commands'] for p in same[-2:])
print('X100P mount commands', len(old), len(new), 'only_old', len(set(old) - set(new)), 'only_new', len(set(new) - set(old)))
fields, tools, shown = collections.Counter(), collections.Counter(), collections.Counter()
for name in new:
    if name not in old or old[name] == new[name]:
        continue
    tools[new[name].get('description', name).split(' ')[0]] += 1
    for k in set(old[name]) | set(new[name]):
        a, b = old[name].get(k), new[name].get(k)
        if a == b:
            continue
        kind = new[name].get('description', name).split(' ')[0]
        fields[(kind, k)] += 1
        if shown[(kind, k)] < 2:
            shown[(kind, k)] += 1
            if isinstance(a, dict) and isinstance(b, dict):
                keys = sorted(x for x in set(a) | set(b) if a.get(x) != b.get(x))
                print('X100P mount changed', kind, k, [(x, str(a.get(x))[:120], str(b.get(x))[:120]) for x in keys[:12]])
            elif isinstance(a, list) and isinstance(b, list):
                print('X100P mount changed', kind, k, 'gone', [str(x)[-160:] for x in a if x not in b][:5], 'came', [str(x)[-160:] for x in b if x not in a][:5], 'len', len(a), len(b))
            else:
                print('X100P mount changed', kind, k, str(a)[-200:], '=>', str(b)[-200:])
print('X100P mount tools', tools.most_common(12))
print('X100P mount fields', fields.most_common(16))
one = next((c for n, c in new.items() if c.get('description', '').startswith('Ld ')), None)
if one:
    print('X100P mount ld_keys', sorted(one), 'env', sorted(one.get('env', {})))
