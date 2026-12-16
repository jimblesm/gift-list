#!/usr/bin/env python3
"""Second pass: try alternative sources for items whose photo failed.
usage: resolve.py <project_dir> <alt.json> [keys]"""
import json, os, re, sys
from concurrent.futures import ThreadPoolExecutor
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import importlib.util
spec = importlib.util.spec_from_file_location("fx", os.path.join(os.path.dirname(os.path.abspath(__file__)), "fetch.py"))
fx = importlib.util.module_from_spec(spec)
sys.argv_backup = sys.argv
sys.argv = [sys.argv[0], sys.argv[1], os.path.join(os.path.dirname(os.path.abspath(__file__)), "fetch_spec.json")]
spec.loader.exec_module(fx)
sys.argv = sys.argv_backup

OUT = sys.argv[1]
ALT = json.load(open(sys.argv[2]))
ONLY = set(k for k in (sys.argv[3].split(",") if len(sys.argv) > 3 else []) if k)
_shopcache = {}


def shop_products(domain):
    if domain in _shopcache:
        return _shopcache[domain]
    out = []
    for page in range(1, 5):
        code, ct, eff, data = fx.curl(f"https://{domain}/products.json?limit=250&page={page}", "application/json")
        if code != 200:
            break
        try:
            ps = json.loads(data).get("products", [])
        except Exception:
            break
        out += ps
        if len(ps) < 250:
            break
    _shopcache[domain] = out
    return out


def try_img(url, referer, outp):
    code, ct, eff, data = fx.curl(url, fx.IMG_ACCEPT, referer=referer)
    if code == 200 and data and len(data) > 1500:
        fx.process(data, outp)
        return True
    return False


def resolve(key, cands):
    d = "bundles" if not key.isdigit() else "ideas"
    outp = os.path.join(OUT, d, key + ".jpg")
    log = []
    for c in cands:
        kind = c[0]
        try:
            if kind == "img":
                if try_img(c[1], c[2] if len(c) > 2 else None, outp):
                    return dict(key=key, ok=True, via=c, link=None)
                log.append(f"img fail {c[1][:60]}")
            elif kind == "page":
                r, err = fx.from_html(c[1])
                if not r:
                    log.append(f"page {err} {c[1][:50]}"); continue
                imgs = r["imgs"]
                if len(c) > 2:  # grep filter
                    pat = re.compile(c[2], re.I)
                    imgs = [i for i in imgs if pat.search(i)] or imgs
                ok = False
                for i in imgs[:4]:
                    if try_img(i, c[1], outp):
                        return dict(key=key, ok=True, via=c, img=i, price=r["price"], title=r["title"], link=None)
                log.append(f"page no-good-img {c[1][:50]}")
            elif kind == "grep":  # fetch page, regex for image urls
                code, ct, eff, data = fx.curl(c[1], fx.HTML_ACCEPT)
                h = data.decode("utf-8", "ignore")
                urls = re.findall(r'(https?:)?(//[^"\'\s>]+?' + c[2] + r'[^"\'\s>]*?\.(?:jpg|jpeg|png|webp)[^"\'\s>]*)', h, re.I)
                seen = []
                for a, b in urls:
                    u = ("https:" + b) if b.startswith("//") else b
                    if u not in seen: seen.append(u)
                for u in seen[:5]:
                    if try_img(u, c[1], outp):
                        return dict(key=key, ok=True, via=c, img=u, link=None)
                log.append(f"grep {code} found {len(seen)}")
            elif kind == "shop":
                dom, kws = c[1], [k.lower() for k in c[2]]
                bad = [k.lower() for k in (c[3] if len(c) > 3 else [])]
                ps = shop_products(dom)
                hit = None
                for p in ps:
                    t = (p.get("title", "") + " " + p.get("handle", "")).lower()
                    if all(k in t for k in kws) and not any(b in t for b in bad) and p.get("images"):
                        hit = p; break
                if not hit:
                    log.append(f"shop {dom} {len(ps)} no match"); continue
                src = hit["images"][0]["src"]
                link = f"https://{dom}/products/{hit['handle']}"
                price = float(hit["variants"][0]["price"]) if hit.get("variants") else None
                avail = any(v.get("available") for v in hit.get("variants", []))
                if try_img(src, link, outp):
                    return dict(key=key, ok=True, via=["shop", dom], img=src, title=hit["title"], price=price, avail=avail, link=link)
                log.append(f"shop img fail {dom}")
            elif kind == "ol":
                data, iu = fx.openlib(c[1] if c[1] else None, c[2] if len(c) > 2 else None)
                if data:
                    fx.process(data, outp)
                    return dict(key=key, ok=True, via=c, img=iu, link=None)
                log.append("ol none")
        except Exception as e:
            log.append(f"{kind} err {e}")
    return dict(key=key, ok=False, log=log)


if __name__ == "__main__":
    items = [(k, v) for k, v in ALT.items() if not ONLY or k in ONLY]
    with ThreadPoolExecutor(12) as ex:
        res = list(ex.map(lambda kv: resolve(*kv), items))
    rp = os.path.join(OUT, "_fetch", "resolve.json")
    old = {}
    if os.path.exists(rp):
        try: old = {r["key"]: r for r in json.load(open(rp))}
        except Exception: pass
    for r in res: old[r["key"]] = r
    json.dump(list(old.values()), open(rp, "w"), indent=1)
    for r in res:
        if r["ok"]:
            print("OK  ", r["key"], r["via"][0], (r.get("link") or ""), r.get("price", ""), (r.get("title") or "")[:50], "" if r.get("avail", True) else "SOLDOUT")
        else:
            print("FAIL", r["key"], r["log"])
