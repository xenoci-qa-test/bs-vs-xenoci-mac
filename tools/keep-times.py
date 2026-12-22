import hashlib, json, os, subprocess, sys
mode, store = sys.argv[1:3]
names = subprocess.check_output(['git', 'ls-files', '-z', '.']).decode().split('\0')
known = json.load(open(store)) if os.path.exists(store) else {}
now = {}
kept = 0
for name in filter(None, names):
    if not os.path.isfile(name) or os.path.islink(name):
        continue
    with open(name, 'rb') as h:
        digest = hashlib.sha256(h.read()).hexdigest()
    if mode == 'restore' and known.get(name, [None])[0] == digest:
        ns = known[name][1]
        kept += 1
    else:
        ns = os.stat(name).st_mtime_ns // 1000000 * 1000000
    os.utime(name, ns=(ns, ns))
    now[name] = [digest, ns]
json.dump(now, open(store, 'w'))
print('KEEP_TIMES', mode, 'kept', kept, 'of', len(now))
