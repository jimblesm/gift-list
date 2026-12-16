"""Cut-outs for the second batch of stocking stuffers (Dec 12): same look as cutout.py
(soft alpha, defringe, 480px WebP + PNG). Items on busy photos use a GrabCut rectangle."""
import cv2, numpy as np, sys
from PIL import Image
RAW = sys.argv[1] if len(sys.argv) > 1 else "raw"
SRC = {"ng1-patch": "ng1-patch_0.webp", "nuun-sport": "nuun-sport_2.png", "tg-keyfob": "tg-keyfob_0.jpg",
       "tonys-milk": "tonys-milk_2.png", "hw-911gt3": "hw-911gt3_0.jpg", "jimmy-nardello": "jimmy-nardello_0.jpg"}
RECT = {"hw-911gt3": (0.262, 0.160, 0.515, 0.640), "jimmy-nardello": (0.268, 0.095, 0.430, 0.800)}  # x, y, w, h fractions

def finish(iid, rgb, alpha, bgc):
    a = np.clip(alpha, 1e-3, 1)[..., None]
    col = np.clip((rgb - (1 - a) * bgc) / a, 0, 255) if bgc is not None else rgb
    col = np.where(alpha[..., None] > 0.98, rgb, col)
    out = np.dstack([col, alpha * 255]).astype(np.uint8)
    h, w = alpha.shape
    ys, xs = np.where(alpha > 0.05); y0, y1, x0, x1 = ys.min(), ys.max(), xs.min(), xs.max()
    pad = int(max(y1 - y0, x1 - x0) * 0.02) + 2
    y0 = max(0, y0 - pad); x0 = max(0, x0 - pad); y1 = min(h - 1, y1 + pad); x1 = min(w - 1, x1 + pad)
    o = Image.fromarray(out[y0:y1 + 1, x0:x1 + 1], "RGBA"); o.thumbnail((480, 480), Image.LANCZOS)
    o.save(f"cut/{iid}.webp", "WEBP", quality=86, method=6); o.save(f"cut/{iid}.png")
    return iid, o.size

def soft(mask):
    m = mask.astype(np.float32); s = cv2.GaussianBlur(m, (0, 0), 1.1)
    alpha = np.clip(np.minimum(s * 1.6, 1.0) * m + s * (1 - m) * 0.9, 0, 1)
    return cv2.GaussianBlur(alpha, (0, 0), 0.6)

NO_FILL = {"tg-keyfob"}  # keep the hole inside the key ring

def keep_main(mask, frac=0.12, fill=True):
    num, lab, stats, _ = cv2.connectedComponentsWithStats(mask, connectivity=8)
    if num > 1:
        areas = stats[1:, cv2.CC_STAT_AREA]; big = areas.max()
        mask = np.isin(lab, [i + 1 for i, a in enumerate(areas) if a >= frac * big]).astype(np.uint8)
    if fill:
        inv = (1 - mask).astype(np.uint8); num, lab = cv2.connectedComponents(inv, connectivity=4)
        edge = set(np.unique(np.concatenate([lab[0], lab[-1], lab[:, 0], lab[:, -1]])))
        mask[~np.isin(lab, list(edge))] = 1
    return mask

def cut(iid, path):
    im = Image.open(path).convert("RGBA"); im.thumbnail((1000, 1000))
    a0 = np.array(im); rgb = a0[..., :3].astype(np.float32); alpha_in = a0[..., 3]; h, w = alpha_in.shape
    if iid in RECT:
        fx, fy, fw, fh = RECT[iid]; rect = (int(w * fx), int(h * fy), int(w * fw), int(h * fh))
        gc = np.zeros((h, w), np.uint8); bgm = np.zeros((1, 65)); fgm = np.zeros((1, 65))
        cv2.grabCut(rgb.astype(np.uint8)[..., ::-1].copy(), gc, rect, bgm, fgm, 8, cv2.GC_INIT_WITH_RECT)
        mask = ((gc == 1) | (gc == 3)).astype(np.uint8)
        mask = cv2.morphologyEx(mask, cv2.MORPH_OPEN, np.ones((5, 5), np.uint8))
        mask = cv2.morphologyEx(mask, cv2.MORPH_CLOSE, np.ones((9, 9), np.uint8))
        return finish(iid, rgb, soft(keep_main(mask, 0.5)), None)
    if alpha_in.min() < 10 and (alpha_in < 10).mean() > 0.05:  # already transparent
        mask = (alpha_in > 8).astype(np.uint8); bgc = np.array([255, 255, 255], np.float32)
    else:
        border = np.concatenate([rgb[:4].reshape(-1, 3), rgb[-4:].reshape(-1, 3), rgb[:, :4].reshape(-1, 3), rgb[:, -4:].reshape(-1, 3)])
        bgc = np.median(border, 0); diff = np.sqrt(((rgb - bgc) ** 2).sum(-1))
        num, lab = cv2.connectedComponents(((diff < 14) * 255).astype(np.uint8), connectivity=4)
        edge_labels = set(np.unique(np.concatenate([lab[0], lab[-1], lab[:, 0], lab[:, -1]]))) - {0}
        gc = np.full((h, w), cv2.GC_PR_FGD, np.uint8); gc[diff < 24] = cv2.GC_PR_BGD
        gc[np.isin(lab, list(edge_labels))] = cv2.GC_BGD; gc[diff > 70] = cv2.GC_FGD
        cv2.grabCut(rgb.astype(np.uint8)[..., ::-1].copy(), gc, None, np.zeros((1, 65)), np.zeros((1, 65)), 4, cv2.GC_INIT_WITH_MASK)
        mask = ((gc == cv2.GC_FGD) | (gc == cv2.GC_PR_FGD)).astype(np.uint8)
    mask = cv2.morphologyEx(mask, cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))
    mask = keep_main(mask, fill=iid not in NO_FILL)
    if alpha_in.min() < 10 and (alpha_in < 10).mean() > 0.05:
        return finish(iid, rgb, np.minimum(soft(mask), alpha_in / 255.0), None)
    return finish(iid, rgb, soft(mask), bgc)

if __name__ == "__main__":
    res = [cut(k, f"{RAW}/{v}") for k, v in SRC.items()]
    print(res)
    S = 220; sh = Image.new("RGB", (len(res) * S, S * 2), (180, 20, 30))
    for k, (iid, _) in enumerate(res):
        for r, col in enumerate([(180, 20, 30), (20, 110, 50)]):
            o = Image.open(f"cut/{iid}.png"); o.thumbnail((S - 10, S - 10)); bg = Image.new("RGB", (S, S), col)
            bg.paste(o, ((S - o.width) // 2, (S - o.height) // 2), o); sh.paste(bg, (k * S, r * S))
    sh.save("cutsheet2.jpg", quality=85)
