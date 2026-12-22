import json, os, sys
mode, root, store = sys.argv[1:4]
if mode == 'save':
    out = {}
    for d, dirs, files in os.walk(root):
        for name in [*dirs, *files]:
            p = os.path.join(d, name)
            st = os.lstat(p)
            out[os.path.relpath(p, root)] = [st.st_size, st.st_mtime_ns]
    out['.'] = [0, os.lstat(root).st_mtime_ns]
    json.dump(out, open(store, 'w'))
    print('TREE_TIMES saved', len(out), 'bytes', os.path.getsize(store))
else:
    want = json.load(open(store))
    cut = same = 0
    for rel, (size, ns) in sorted(want.items(), key=lambda x: -x[0].count('/')):
        p = os.path.join(root, rel)
        now = os.lstat(p).st_mtime_ns
        if now == ns:
            same += 1
            continue
        cut += now // 10**9 == ns // 10**9
        if mode == 'restore':
            os.utime(p, ns=(ns, ns), follow_symlinks=False)
    print('TREE_TIMES', mode, 'entries', len(want), 'already_same', same, 'only_fraction_lost', cut)
