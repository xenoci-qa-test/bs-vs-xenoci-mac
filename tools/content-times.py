import hashlib, os, sys
n = 0
for root in sys.argv[1:]:
    for d, dirs, files in os.walk(root):
        dirs[:] = [x for x in dirs if x != '.git']
        for f in files:
            p = os.path.join(d, f)
            if os.path.islink(p):
                continue
            with open(p, 'rb') as h:
                t = 946684800 + int(hashlib.sha1(h.read()).hexdigest()[:12], 16) % 315360000
            os.utime(p, (t, t))
            n += 1
print('CONTENT_TIMES', n)
