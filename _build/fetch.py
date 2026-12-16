#!/usr/bin/env python3
"""Fetch one product photo per item, normalise to a 360px square JPEG.
usage: fetch.py <project_dir> <spec.json> [comma-separated keys to (re)do]"""
import json, os, re, sys, subprocess, tempfile, io, html as htmlmod
from concurrent.futures import ThreadPoolExecutor
from urllib.parse import urlparse, urljoin, quote
from PIL import Image, ImageOps, ImageDraw, ImageChops

OUT = sys.argv[1]
SPEC = json.load(open(sys.argv[2]))
ONLY = set(k for k in (sys.argv[3].split(",") if len(sys.argv) > 3 else []) if k)
UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
SIZE = 360
HTML_ACCEPT = "text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8"
IMG_ACCEPT = "image/webp,image/jpeg,image/png,image/*;q=0.8,*/*;q=0.5"


def curl(url, accept, referer=None, timeout=25):
    fd, path = tempfile.mkstemp(); os.close(fd)
    cmd = ["curl", "-sL", "--compressed", "--max-time", str(timeout), "-A", UA, "-H", "Accept: " + accept,
           "-H", "Accept-Language: en-US,en;q=0.9", "-o", path, "-w", "%{http_code}\t%{content_type}\t%{url_effective}"]
    if referer:
        cmd += ["-e", referer]
    cmd.append(url)
    try:
        r = subprocess.run(cmd, capture_output=True, text=True, timeout=timeout + 5)
        parts = (r.stdout.split("\t") + ["", "", ""])[:3]
        code = int(parts[0] or 0); ctype = parts[1]; eff = parts[2] or url
        data = open(path, "rb").read()
    except Exception:
        code, ctype, eff, data = 0, "", url, b""
    finally:
        try: os.unlink(path)
        except OSError: pass
    return code, ctype, eff, data


def shopify(url):
    u = urlparse(url)
    m = re.search(r"/products/([^/?#]+)", u.path)
    if not m:
        return None
    base = f"{u.scheme}://{u.netloc}/products/{m.group(1)}"
    code, ct, eff, data = curl(base + ".js", "application/json")
    if code != 200:
        return None
    try:
        d = json.loads(data)
    except Exception:
        return None
    img = d.get("featured_image") or (d.get("images") or [None])[0]
    if not img:
        return None
    if img.startswith("//"):
        img = "https:" + img
    return dict(img=img, price=(d.get("price") or 0) / 100, title=d.get("title"), avail=d.get("available"))


def walk(j):
    if isinstance(j, dict):
        yield j
        for v in j.values():
            yield from walk(v)
    elif isinstance(j, list):
        for v in j:
            yield from walk(v)


def img_of(v):
    if isinstance(v, str): return [v]
    if isinstance(v, dict): return [v.get("url") or v.get("contentUrl") or ""]
    if isinstance(v, list):
        out = []
        for x in v: out += img_of(x)
        return out
    return []


def from_html(url):
    code, ct, eff, data = curl(url, HTML_ACCEPT)
    if code != 200 or not data:
        return None, f"html {code}"
    h = data.decode("utf-8", "ignore")
    ld_imgs, og_imgs, price = [], [], None
    for blk in re.findall(r"<script[^>]+application/ld\+json[^>]*>(.*?)</script>", h, re.S | re.I):
        try:
            j = json.loads(blk.strip())
        except Exception:
            continue
        for node in walk(j):
            t = node.get("@type")
            if t == "Product" or (isinstance(t, list) and "Product" in t):
                ld_imgs += img_of(node.get("image"))
                off = node.get("offers")
                for o in (off if isinstance(off, list) else [off]):
                    if isinstance(o, dict) and price is None:
                        p = o.get("price") or o.get("lowPrice")
                        try: price = float(p)
                        except Exception: pass
    for pat in [r'<meta[^>]+(?:property|name)=["\'](?:og:image(?::secure_url)?|twitter:image(?::src)?)["\'][^>]*content=["\']([^"\']+)',
                r'<meta[^>]+content=["\']([^"\']+)["\'][^>]*(?:property|name)=["\'](?:og:image|twitter:image)']:
        og_imgs += re.findall(pat, h, re.I)
    if price is None:
        m = re.search(r'(?:product|og):price:amount["\'][^>]*content=["\']([0-9.]+)', h) or re.search(r'itemprop=["\']price["\'][^>]*content=["\']([0-9.]+)', h)
        if m:
            try: price = float(m.group(1))
            except Exception: pass
    t = re.search(r"<title[^>]*>(.*?)</title>", h, re.S | re.I)
    imgs = []
    for i in ld_imgs + og_imgs:
        i = htmlmod.unescape(i.strip())
        if not i or i.startswith("data:"):
            continue
        i = urljoin(eff, i)
        if i not in imgs:
            imgs.append(i)
    return dict(imgs=imgs, price=price, title=htmlmod.unescape(t.group(1).strip())[:120] if t else None), None


def openlib(isbn=None, q=None):
    if isbn:
        u = f"https://covers.openlibrary.org/b/isbn/{isbn}-L.jpg?default=false"
        code, ct, eff, data = curl(u, IMG_ACCEPT)
        if code == 200 and len(data) > 3000:
            return data, u
    if q:
        code, ct, eff, data = curl("https://openlibrary.org/search.json?limit=8&fields=title,author_name,cover_i&q=" + quote(q), "application/json")
        if code == 200:
            try:
                docs = json.loads(data).get("docs", [])
            except Exception:
                docs = []
            for d in docs:
                if d.get("cover_i"):
                    u = f"https://covers.openlibrary.org/b/id/{d['cover_i']}-L.jpg"
                    code, ct, eff, img = curl(u, IMG_ACCEPT)
                    if code == 200 and len(img) > 3000:
                        return img, u
    return None, None


def process(data, out_path):
    im = Image.open(io.BytesIO(data)); im.load()
    im = ImageOps.exif_transpose(im)
    if im.mode in ("RGBA", "LA") or (im.mode == "P" and "transparency" in im.info):
        im = im.convert("RGBA")
        bg = Image.new("RGBA", im.size, (255, 255, 255, 255)); bg.alpha_composite(im); im = bg.convert("RGB")
    else:
        im = im.convert("RGB")
    w, h = im.size
    if w < 140 or h < 140:
        raise ValueError(f"tiny {w}x{h}")
    sm = im.resize((64, 64)); px = sm.load()
    border = [px[x, 0] for x in range(64)] + [px[x, 63] for x in range(64)] + [px[0, y] for y in range(64)] + [px[63, y] for y in range(64)]
    avg = tuple(sum(c[i] for c in border) // len(border) for i in range(3))
    var = sum(sum(abs(c[i] - avg[i]) for i in range(3)) for c in border) / len(border)
    if min(avg) >= 228 and var < 30:
        diff = ImageChops.difference(im, Image.new("RGB", im.size, avg)).convert("L").point(lambda v: 255 if v > 20 else 0)
        bbox = diff.getbbox()
        if bbox:
            x0, y0, x1, y1 = bbox; bw, bh = x1 - x0, y1 - y0
            pad = int(max(bw, bh) * 0.07)
            im = im.crop((max(0, x0 - pad), max(0, y0 - pad), min(w, x1 + pad), min(h, y1 + pad)))
        fill = (255, 255, 255)
    else:
        fill = avg
    w, h = im.size
    if var >= 45 and min(w, h) / max(w, h) > 0.6:
        s = min(w, h)
        im = im.crop(((w - s) // 2, (h - s) // 2, (w - s) // 2 + s, (h - s) // 2 + s))
        canvas = im
    else:
        s = max(w, h)
        canvas = Image.new("RGB", (s, s), fill)
        canvas.paste(im, ((s - w) // 2, (s - h) // 2))
    canvas = canvas.resize((SIZE, SIZE), Image.LANCZOS)
    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    canvas.save(out_path, "JPEG", quality=80, optimize=True, progressive=True)


def handle(s):
    key = s["key"]; out = os.path.join(OUT, s["dir"], key + ".jpg")
    tried, price, title, cands = [], None, None, []
    if s.get("img"):
        cands.append(("direct", s["img"]))
    if not s.get("skip_page"):
        sh = shopify(s["url"])
        if sh:
            cands.append(("shopify", sh["img"])); price = sh["price"]; title = sh["title"]
            if sh.get("avail") is False: tried.append("SOLDOUT")
        else:
            r, err = from_html(s["url"])
            if r:
                price, title = r["price"], r["title"]
                cands += [("html", i) for i in r["imgs"][:4]]
                if not r["imgs"]: tried.append("html no-img")
            else:
                tried.append(err)
    for kind, iu in cands:
        code, ct, eff, data = curl(iu, IMG_ACCEPT, referer=s["url"])
        if code == 200 and data and len(data) > 1500:
            try:
                process(data, out)
                return dict(key=key, ok=True, src=kind, img=iu, price=price, title=title, note=tried)
            except Exception as e:
                tried.append(f"{kind} proc {e}")
        else:
            tried.append(f"{kind} img {code}")
    if s.get("isbn") or s.get("olq"):
        data, iu = openlib(s.get("isbn"), s.get("olq"))
        if data:
            try:
                process(data, out)
                return dict(key=key, ok=True, src="openlib", img=iu, price=price, title=title, note=tried)
            except Exception as e:
                tried.append(f"ol proc {e}")
        else:
            tried.append("ol none")
    return dict(key=key, ok=False, err=tried, price=price, title=title)


def sheet(items, out):
    cols, th, lab = 10, 120, 14
    rows = (len(items) + cols - 1) // cols
    S = Image.new("RGB", (cols * th, rows * (th + lab)), (40, 40, 40))
    d = ImageDraw.Draw(S)
    for n, s in enumerate(items):
        p = os.path.join(OUT, s["dir"], s["key"] + ".jpg")
        x = (n % cols) * th; y = (n // cols) * (th + lab)
        if os.path.exists(p):
            S.paste(Image.open(p).resize((th, th)), (x, y))
        else:
            d.rectangle([x, y, x + th - 1, y + th - 1], fill=(140, 0, 0))
        d.text((x + 3, y + th + 1), s["key"][:18], fill=(255, 230, 0))
    S.save(out, quality=85)


if __name__ == "__main__":
    todo = [s for s in SPEC if (not ONLY or s["key"] in ONLY)]
    os.makedirs(os.path.join(OUT, "_fetch"), exist_ok=True)
    rpath = os.path.join(OUT, "_fetch", "results.json")
    old = {}
    if os.path.exists(rpath):
        try: old = {r["key"]: r for r in json.load(open(rpath))}
        except Exception: old = {}
    with ThreadPoolExecutor(8) as ex:
        res = list(ex.map(handle, todo))
    for r in res: old[r["key"]] = r
    json.dump(list(old.values()), open(rpath, "w"), indent=1)
    bad = [r for r in res if not r["ok"]]
    print(f"done {len(res)}  ok {len(res) - len(bad)}  failed {len(bad)}")
    for r in bad: print("FAIL", r["key"], r.get("err"))
    for r in res:
        if r["ok"] and r.get("note"): print("NOTE", r["key"], r["note"])
    sheet([s for s in SPEC if s["dir"] == "ideas"], os.path.join(OUT, "_fetch", "sheet_ideas.jpg"))
    sheet([s for s in SPEC if s["dir"] == "bundles"], os.path.join(OUT, "_fetch", "sheet_bundles.jpg"))
